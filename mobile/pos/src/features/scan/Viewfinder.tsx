import React, { useEffect, useRef, useState } from "react";
import { AppState, Linking, StyleSheet, View, useWindowDimensions, type StyleProp, type ViewStyle } from "react-native";
import Svg, { Defs, LinearGradient, Polygon, Rect, Stop } from "react-native-svg";
import { Camera, useCameraDevice, useCameraFormat, useCameraPermission, useCodeScanner } from "react-native-vision-camera";
import { colors } from "@ticketbus/tokens";
import { Button, Txt } from "@ticketbus/ui-mobile";
import { askPermission } from "../../lib/askPermission";
import { createAimer, FRAME, type Aim, type AimCode, type Frame } from "../../lib/aim";
import type { Size } from "../../lib/track";

const RADIUS = 52;
/** Phóng camera sau: ở tầm tay cầm 20–30 cm, mã CCCD không phóng thì mỗi ô chỉ còn hơn 1 điểm ảnh. */
const BACK_ZOOM = 2;
/** Chưa thấy mã thì lấy nét lại vào giữa khung sau mỗi khoảng này; máy tự lấy nét hay bắt vào nền phía sau. */
const REFOCUS_MS = 2500;
/** Mã ra khỏi khung hình quá lâu thì ẩn khung bám. */
const LOST_AFTER_MS = 350;

type Report = React.MutableRefObject<(aim: Aim) => void>;

/** Xanh dương: nổi trên nền trắng của mã, không trùng Xanh lá, Đỏ, Vàng của kết quả vé. */
const TRACK = "#0EA5E9";
/** Lời nhắc "chỉ một mã" còn đứng thêm từng này sau lần cuối thấy nhiều mã, để không nhấp nháy. */
const WARN_MS = 1200;

/** Khung bám theo mã được chọn. */
function CodeTracker({ report, view, mirrored }: { report: Report; view: Size; mirrored: boolean }) {
  const [seen, setSeen] = useState<Aim["corners"]>(null);
  useEffect(() => {
    report.current = (aim) => {
      if (aim.corners) setSeen(aim.corners);
      else if (aim.many || aim.off) setSeen(null);
    };
    return () => {
      report.current = () => {};
    };
  }, [report]);
  useEffect(() => {
    if (!seen) return;
    const timer = setTimeout(() => setSeen(null), LOST_AFTER_MS);
    return () => clearTimeout(timer);
  }, [seen]);
  if (!seen) return null;
  // Ảnh xem trước của camera trước bị lật ngang, góc mã thì không
  const path = seen.map((p) => `${mirrored ? view.width - p.x : p.x},${p.y}`).join(" ");
  return (
    <Svg width={view.width} height={view.height} style={StyleSheet.absoluteFill} pointerEvents="none">
      <Polygon points={path} fill="none" stroke={colors.xanhDongCo} strokeWidth={9} strokeLinejoin="round" />
      <Polygon points={path} fill={TRACK} fillOpacity={0.16} stroke={TRACK} strokeWidth={5} strokeLinejoin="round" />
    </Svg>
  );
}

/** Dòng nhắc dưới khung ngắm; `render` thì màn tự vẽ phần nhắc. */
function Caption({ report, hint, render }: { report: Report; hint: boolean; render?: (warn: string | null) => React.ReactNode }) {
  const [warn, setWarn] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => {
    report.current = (aim) => {
      if (!aim.many && !aim.off) return;
      setWarn(aim.many ? "Chỉ đưa một mã vào khung" : "Đưa mã vào giữa khung");
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setWarn(null), WARN_MS);
    };
    return () => {
      report.current = () => {};
      clearTimeout(timer.current);
    };
  }, [report]);
  if (render) return <>{render(warn)}</>;
  const big = !!warn || hint;
  return (
    <View style={styles.caption}>
      <Txt weight={big ? "bold" : "semibold"} size={warn ? 20 : hint ? 24 : 16} color={colors.trangNga} align="center">
        {warn ?? (hint ? "Đưa gần hơn" : "Đưa mã QR hoặc CCCD vào khung")}
      </Txt>
      {warn ? null : (
        <Txt size={16} color={colors.vangDong} align="center">
          {hint ? "Mã còn nhỏ trong khung" : "hoặc chạm thẻ NFC"}
        </Txt>
      )}
    </View>
  );
}

/** Camera quét QR liên tục trong khung ngắm cố định (B1, B2, B7). */
export function Viewfinder({
  active,
  hint = false,
  onCode,
  position = "back",
  frame,
  overlay,
  onFrame,
  style,
  fallback,
}: {
  active: boolean;
  hint?: boolean;
  onCode: (raw: string) => void;
  /** Đầu đọc cửa ra quay màn hình về phía khách nên dùng camera trước. */
  position?: "front" | "back";
  /** Đặt thì không vẽ bốn góc khung ngắm của POS. */
  frame?: Frame;
  overlay?: (warn: string | null) => React.ReactNode;
  onFrame?: (codes: AimCode[], image: Size, view: Size, portrait: boolean) => void;
  style?: StyleProp<ViewStyle>;
  /** Vẽ thay cho thông báo lỗi camera mặc định. */
  fallback?: React.ReactNode;
}) {
  const { hasPermission, requestPermission } = useCameraPermission();
  const preferred = useCameraDevice(position);
  const other = useCameraDevice(position === "back" ? "front" : "back");
  const device = preferred ?? other;
  // Phân tích ở 1080p: QR trên CCCD chỉ khoảng 2 cm. Android cần scripts/patch-vision-camera.mjs mới dùng số này.
  // Ảnh xem trước phải cùng tỷ lệ 16:9 thì khung bám và tâm ngắm mới khớp.
  const format = useCameraFormat(device, [{ videoResolution: { width: 1920, height: 1080 } }, { photoAspectRatio: 16 / 9 }]);
  // Thư viện bỏ qua mức phóng đặt trước khi camera chạy, và camera dừng thì mức phóng về 1
  const [running, setRunning] = useState(false);
  const zoom = device && running && device.position === "back" ? Math.min(device.neutralZoom * BACK_ZOOM, device.maxZoom) : device?.neutralZoom;
  const cameraRef = useRef<Camera>(null);
  const seenAt = useRef(0);
  const [failed, setFailed] = useState(false);
  const [foreground, setForeground] = useState(AppState.currentState !== "background");
  const [size, setSize] = useState({ w: 0, h: 0 });
  const { width, height } = useWindowDimensions();
  const trackRef = useRef<(aim: Aim) => void>(() => {});
  const captionRef = useRef<(aim: Aim) => void>(() => {});
  const aimer = useRef(createAimer(frame)).current;
  const frameRef = useRef(onFrame);
  frameRef.current = onFrame;
  // Camera giữ hàm quét của lần dựng trước, nên đọc kích thước qua ref.
  const viewRef = useRef({ width: 0, height: 0, portrait: true });
  viewRef.current = { width: size.w, height: size.h, portrait: height >= width };
  const scanner = useCodeScanner({
    codeTypes: ["qr"],
    onCodeScanned: (codes, image) => {
      seenAt.current = Date.now();
      const view = viewRef.current;
      frameRef.current?.(codes, image, view, view.portrait);
      const aim = aimer(codes, image, view, view.portrait);
      trackRef.current(aim);
      captionRef.current(aim);
      if (aim.value) onCode(aim.value);
    },
  });

  // Hỏi một lần, lúc khung ngắm được bật lần đầu
  const asked = useRef(false);
  useEffect(() => {
    if (!active || asked.current) return;
    asked.current = true;
    if (!hasPermission) void askPermission(() => requestPermission());
  }, [active, hasPermission, requestPermission]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => setForeground(s === "active"));
    return () => sub.remove();
  }, []);

  const canFocus = running && !!device?.supportsFocus && size.w > 0;
  useEffect(() => {
    if (!canFocus) return;
    const focus = () => {
      if (Date.now() - seenAt.current < REFOCUS_MS) return;
      // Bị lần lấy nét sau chen ngang thì bỏ qua
      cameraRef.current?.focus({ x: size.w / 2, y: size.h / 2 }).catch(() => {});
    };
    focus();
    const timer = setInterval(focus, REFOCUS_MS);
    return () => clearInterval(timer);
  }, [canFocus, size.w, size.h]);

  const ready = hasPermission && device && !failed;
  return (
    <View style={[styles.box, style]} onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
      {ready ? (
        <Camera
          ref={cameraRef}
          style={StyleSheet.absoluteFill}
          device={device}
          format={format}
          zoom={zoom}
          onStarted={() => setRunning(true)}
          onStopped={() => setRunning(false)}
          isActive={active && foreground}
          codeScanner={scanner}
          androidPreviewViewType="texture-view"
          onError={() => setFailed(true)}
        />
      ) : null}
      {ready ? (
        <>
          <CodeTracker report={trackRef} view={{ width: size.w, height: size.h }} mirrored={device.position === "front"} />
          {frame ? null : (
            <View style={styles.frame} pointerEvents="none">
              {[styles.tl, styles.tr, styles.bl, styles.br].map((corner, i) => (
                <View key={i} style={[styles.corner, corner]} />
              ))}
            </View>
          )}
          <Caption report={captionRef} hint={hint} render={overlay} />
        </>
      ) : fallback ? (
        <>{fallback}</>
      ) : (
        <View style={styles.blocked}>
          <Txt weight="bold" size={18} color={colors.trangNga} align="center">
            {!hasPermission ? "Chưa được dùng camera" : "Không mở được camera"}
          </Txt>
          <Txt size={14} color={colors.trangNga} align="center">
            {!hasPermission
              ? "Mở Cài đặt, chọn Quyền, bật Camera cho TicketBus Soát vé rồi quay lại."
              : "Đóng ứng dụng khác đang dùng camera rồi mở lại màn quét."}
          </Txt>
          {!hasPermission ? <Button compact variant="accent" label="Mở cài đặt" onPress={() => void Linking.openSettings()} /> : null}
        </View>
      )}
      {size.w ? (
        <Svg width={size.w} height={size.h} style={StyleSheet.absoluteFill} pointerEvents="none">
          <Defs>
            <LinearGradient id="vien" x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor="#F7D180" />
              <Stop offset="0.5" stopColor="#B88033" />
              <Stop offset="1" stopColor="#F5C975" />
            </LinearGradient>
          </Defs>
          <Rect x={1.5} y={1.5} width={size.w - 3} height={size.h - 3} rx={RADIUS} fill="none" stroke="url(#vien)" strokeWidth={2.5} />
        </Svg>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flex: 1, minHeight: 250, borderRadius: RADIUS, overflow: "hidden", backgroundColor: "#0B1310" },
  frame: { position: "absolute", ...FRAME },
  corner: { position: "absolute", width: 44, height: 44, borderColor: colors.vangDong },
  tl: { top: 0, left: 0, borderTopWidth: 5, borderLeftWidth: 5, borderTopLeftRadius: 16 },
  tr: { top: 0, right: 0, borderTopWidth: 5, borderRightWidth: 5, borderTopRightRadius: 16 },
  bl: { bottom: 0, left: 0, borderBottomWidth: 5, borderLeftWidth: 5, borderBottomLeftRadius: 16 },
  br: { bottom: 0, right: 0, borderBottomWidth: 5, borderRightWidth: 5, borderBottomRightRadius: 16 },
  caption: { position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: 24, paddingVertical: 14, backgroundColor: "rgba(11,19,16,0.82)" },
  blocked: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12, padding: 28 },
});

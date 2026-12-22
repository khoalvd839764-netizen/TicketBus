import React, { useEffect, useRef, useState } from "react";
import { AppState, Linking, StyleSheet, View, useWindowDimensions } from "react-native";
import Svg, { Defs, LinearGradient, Polygon, Rect, Stop } from "react-native-svg";
import { Camera, useCameraDevice, useCameraPermission, useCodeScanner } from "react-native-vision-camera";
import { colors } from "@ticketbus/tokens";
import { Button, Txt } from "@ticketbus/ui-mobile";
import { mapCorners, type Point, type Size } from "../../lib/track";

const RADIUS = 52;
/** Mã ra khỏi khung hình quá lâu thì ẩn khung bám. */
const LOST_AFTER_MS = 350;

type Seen = { corners: Point[]; image: Size };

/** Xanh dương: nổi trên nền trắng của mã, không trùng Xanh lá, Đỏ, Vàng của kết quả vé. */
const TRACK = "#0EA5E9";

/** Khung bám theo mã máy vừa đọc được. */
function CodeTracker({ report, view }: { report: React.MutableRefObject<(s: Seen) => void>; view: Size }) {
  const { width, height } = useWindowDimensions();
  const [seen, setSeen] = useState<Seen | null>(null);
  useEffect(() => {
    report.current = setSeen;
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
  const path = mapCorners(seen.corners, seen.image, view, height >= width)
    .map((p) => `${p.x},${p.y}`)
    .join(" ");
  return (
    <Svg width={view.width} height={view.height} style={StyleSheet.absoluteFill} pointerEvents="none">
      <Polygon points={path} fill="none" stroke={colors.xanhDongCo} strokeWidth={9} strokeLinejoin="round" />
      <Polygon points={path} fill={TRACK} fillOpacity={0.16} stroke={TRACK} strokeWidth={5} strokeLinejoin="round" />
    </Svg>
  );
}

/** Camera quét QR liên tục trong khung ngắm cố định (B1, B2, B7). */
export function Viewfinder({ active, hint, onCode }: { active: boolean; hint: boolean; onCode: (raw: string) => void }) {
  const { hasPermission, requestPermission } = useCameraPermission();
  const device = useCameraDevice("back");
  const [failed, setFailed] = useState(false);
  const [foreground, setForeground] = useState(AppState.currentState !== "background");
  const [size, setSize] = useState({ w: 0, h: 0 });
  const reportSeen = useRef<(s: Seen) => void>(() => {});
  const scanner = useCodeScanner({
    codeTypes: ["qr"],
    onCodeScanned: (codes, image) => {
      const code = codes[0];
      if (code?.corners?.length === 4) reportSeen.current({ corners: code.corners, image });
      const value = code?.value;
      if (value) onCode(value);
    },
  });

  useEffect(() => {
    if (!hasPermission) void requestPermission();
    const sub = AppState.addEventListener("change", (s) => setForeground(s === "active"));
    return () => sub.remove();
  }, []);

  const ready = hasPermission && device && !failed;
  return (
    <View style={styles.box} onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
      {ready ? (
        <Camera
          style={StyleSheet.absoluteFill}
          device={device}
          isActive={active && foreground}
          codeScanner={scanner}
          androidPreviewViewType="texture-view"
          onError={() => setFailed(true)}
        />
      ) : null}
      {ready ? (
        <>
          <CodeTracker report={reportSeen} view={{ width: size.w, height: size.h }} />
          <View style={styles.frame} pointerEvents="none">
            {[styles.tl, styles.tr, styles.bl, styles.br].map((corner, i) => (
              <View key={i} style={[styles.corner, corner]} />
            ))}
          </View>
          <View style={styles.caption}>
            <Txt weight={hint ? "bold" : "semibold"} size={hint ? 24 : 16} color={colors.trangNga} align="center">
              {hint ? "Đưa gần hơn" : "Đưa mã QR hoặc CCCD vào khung"}
            </Txt>
            <Txt size={16} color={colors.vangDong} align="center">
              {hint ? "Mã còn nhỏ trong khung" : "hoặc chạm thẻ NFC"}
            </Txt>
          </View>
        </>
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
  frame: { position: "absolute", top: 32, bottom: 96, left: 48, right: 48 },
  corner: { position: "absolute", width: 44, height: 44, borderColor: colors.vangDong },
  tl: { top: 0, left: 0, borderTopWidth: 5, borderLeftWidth: 5, borderTopLeftRadius: 16 },
  tr: { top: 0, right: 0, borderTopWidth: 5, borderRightWidth: 5, borderTopRightRadius: 16 },
  bl: { bottom: 0, left: 0, borderBottomWidth: 5, borderLeftWidth: 5, borderBottomLeftRadius: 16 },
  br: { bottom: 0, right: 0, borderBottomWidth: 5, borderRightWidth: 5, borderBottomRightRadius: 16 },
  caption: { position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: 24, paddingVertical: 14, backgroundColor: "rgba(11,19,16,0.82)" },
  blocked: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12, padding: 28 },
});

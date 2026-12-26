import React, { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Image, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import * as Brightness from "expo-brightness";
import { useFocusEffect, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import type { PassengerHome } from "@ticketbus/api-client";
import { setScreenSecure, sign } from "@ticketbus/tb-keystore";
import { colors, glass } from "@ticketbus/tokens";
import { Button, QrCode, Txt } from "@ticketbus/ui-mobile";
import { Backdrop, Banner, ErrorView, Header, LoadingView } from "../features/common/ui";
import { formatMoney } from "../features/home/money";
import { generateSignedQr, qrSecondsLeft } from "../logic/qr";
import { formatApiError, usePassengerApi } from "../lib/api";
import { loadRegistration } from "../lib/storage";

const DEFAULT_REFRESH_SEC = 30;

type Device = { status: "checking" } | { status: "ready" } | { status: "error"; message: string; isOffline: boolean };

/** Khung trắng viền đồng quanh mã. */
function QrFrame({ size, children }: { size: number; children: React.ReactNode }) {
  return (
    <View style={[styles.frame, { width: size, height: size }]}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id="vien" x1="0.1" y1="0.1" x2="0.9" y2="0.9">
            <Stop offset="0" stopColor={glass.borderColors[0]} />
            <Stop offset="0.5" stopColor={glass.borderColors[1]} />
            <Stop offset="1" stopColor={glass.borderColors[2]} />
          </LinearGradient>
        </Defs>
        <Rect x={2} y={2} width={size - 4} height={size - 4} rx={48} fill="#FFFFFF" stroke="url(#vien)" strokeWidth={4} />
      </Svg>
      {children}
    </View>
  );
}

/** H2 · Mã QR lên xe, kèm J3 (đang nợ) và J4 (mất mạng). */
export default function QrRoute() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { api, session, registerThisDevice } = usePassengerApi();
  const userId = session?.user_id;
  const [device, setDevice] = useState<Device>({ status: "checking" });
  const [refreshSec, setRefreshSec] = useState(DEFAULT_REFRESH_SEC);
  const [clockOff, setClockOff] = useState(false);
  const [home, setHome] = useState<PassengerHome | null>(null);
  const [offline, setOffline] = useState(false);
  const [madeAt, setMadeAt] = useState(() => Date.now());
  const [now, setNow] = useState(madeAt);
  const [cert, setCert] = useState<string | null>(null);
  const [qrValue, setQrValue] = useState<string | null>(null);
  const registering = useRef(false);

  const loadHome = useCallback(async () => {
    try {
      setHome(await api.getPassengerHome());
      setOffline(false);
    } catch (err) {
      setOffline(formatApiError(err).isOffline);
    }
  }, [api]);

  // Đã đăng ký thì hiện mã ngay (kể cả mất mạng) rồi mới hỏi lại server
  const checkDevice = useCallback(async () => {
    if (!userId || registering.current) return;
    registering.current = true;
    const saved = await loadRegistration(userId);
    if (saved?.certificate) {
      setCert(saved.certificate);
      setRefreshSec(saved.refreshSeconds || DEFAULT_REFRESH_SEC);
      setDevice({ status: "ready" });
    } else {
      setDevice({ status: "checking" });
    }
    try {
      const res = await registerThisDevice(userId);
      if (res.kind === "change_required") {
        router.replace("/change-device?from=qr");
      } else {
        const latest = await loadRegistration(userId);
        if (latest?.certificate) setCert(latest.certificate);
        setRefreshSec(res.refreshSeconds || DEFAULT_REFRESH_SEC);
        setClockOff(res.clockOff);
        setDevice({ status: "ready" });
      }
    } catch (err) {
      if (!saved?.certificate) setDevice({ status: "error", ...formatApiError(err) });
    } finally {
      registering.current = false;
    }
  }, [userId, registerThisDevice, router]);

  const renew = useCallback(() => {
    const t = Date.now();
    setMadeAt(t);
    setNow(t);
    void loadHome();
  }, [loadHome]);

  useFocusEffect(
    useCallback(() => {
      // Lỗi quyền hay máy không cho chỉnh thì bỏ qua
      const brighten = () => void Brightness.setBrightnessAsync(1).catch(() => undefined);
      const restore = () => void Brightness.restoreSystemBrightnessAsync().catch(() => undefined);
      const secureOn = () => void setScreenSecure(true).catch(() => undefined);
      const secureOff = () => void setScreenSecure(false).catch(() => undefined);
      secureOn();
      brighten();
      renew();
      void checkDevice();
      const sub = AppState.addEventListener("change", (state) => {
        if (state === "active") {
          secureOn();
          brighten();
          renew();
          void checkDevice();
        } else {
          restore();
        }
      });
      return () => {
        sub.remove();
        restore();
        secureOff();
      };
    }, [renew, checkDevice]),
  );

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!userId || !cert) return;
    let cancelled = false;
    void generateSignedQr({ sign }, `tb_pax_${userId}`, cert, madeAt)
      .then((val) => {
        if (!cancelled) setQrValue(val);
      })
      .catch(() => {
        if (!cancelled) setDevice({ status: "error", message: "Không ký được mã lên xe bằng kho khóa bảo mật.", isOffline: false });
      });
    return () => {
      cancelled = true;
    };
  }, [userId, cert, madeAt]);

  const left = qrSecondsLeft(madeAt, refreshSec, Math.max(now, madeAt - 1000));
  useEffect(() => {
    if (left === 0) renew();
  }, [left, renew]);

  if (!session) return null;

  const debt = home?.debt;
  const frameSize = Math.min(width - 28, debt || offline ? 300 : 332);
  const close = () => (router.canGoBack() ? router.back() : router.replace("/home"));

  return (
    <View style={styles.screen}>
      <Backdrop drum={false} />
      {device.status === "ready" && !debt && !offline ? (
        // Trống đồng chìm ở đáy, chỉ có ở khung H2
        <Image
          source={require("../../../../packages/ui-mobile/assets/trong-dong.png")}
          style={[styles.drum, { width, height: width, bottom: -width * 0.45 }]}
          accessible={false}
        />
      ) : null}
      <Header title="Mã lên xe" right={{ label: "Đóng", onPress: close }} />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 16 }]}>
        {device.status === "checking" ? (
          <LoadingView message="Đang chuẩn bị mã…" onDark />
        ) : device.status === "error" ? (
          <ErrorView
            message={device.isOffline ? "Lần đầu dùng trên máy này cần có mạng." : device.message}
            isOffline={device.isOffline}
            onRetry={() => void checkDevice()}
            onDark
          />
        ) : (
          <>
            {debt ? <Banner tone="chan" title="Mã này sẽ bị từ chối" message={`Đang nợ ${formatMoney(debt.amount)}.`} /> : null}
            {offline ? <Banner tone="dark" title="Không có mạng" message="Mã vẫn dùng được bình thường." /> : null}
            {clockOff ? <Banner tone="nhac" title="Đồng hồ điện thoại đang lệch" message="Hãy bật giờ tự động, nếu không mã sẽ bị từ chối." /> : null}

            <QrFrame size={frameSize}>
              {qrValue ? (
                <QrCode value={qrValue} size={frameSize - 44} accessibilityLabel="Mã lên xe" />
              ) : (
                <LoadingView message="Đang ký mã…" slowMessage={null} />
              )}
            </QrFrame>

            <View style={styles.timer}>
              <Txt weight="number" size={17} color={colors.vangDong}>
                Đổi mã mới sau {left} giây
              </Txt>
              <View style={styles.track}>
                <View style={[styles.fill, { width: `${(left / refreshSec) * 100}%` }]} />
              </View>
            </View>

            <Txt color={colors.trangNga} align="center" style={styles.guide}>
              {debt ? "Trả nợ xong là dùng lại được ngay" : "Đưa mã vào khung quét trên máy của tiếp viên"}
            </Txt>

            {!debt && !offline && home ? (
              <View>
                <Txt weight="number" size={28} color={colors.trangNga} align="center">
                  Số dư {formatMoney(home.balance)}
                </Txt>
                <Txt size={14} color={colors.trangNga} align="center">
                  Ưu đãi: {home.concession_label ?? "không có"}
                </Txt>
              </View>
            ) : null}

            {debt ? (
              <View style={styles.footer}>
                <Button label="Nạp để trả nợ" variant="accent" onPress={() => router.push("/topup")} />
              </View>
            ) : (
              <View style={styles.footer}>
                <Button label="Xuống xe" variant="onDark" onPress={() => router.push("/exit-confirm")} />
              </View>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.xanhXeBuyt },
  drum: { position: "absolute", opacity: 0.28, borderRadius: 999 },
  content: { flexGrow: 1, paddingHorizontal: 14, gap: 12 },
  frame: { alignSelf: "center", alignItems: "center", justifyContent: "center" },
  timer: { backgroundColor: colors.xanhDongCo, borderRadius: 18, paddingHorizontal: 18, paddingVertical: 10, gap: 6 },
  track: { height: 4, borderRadius: 2, backgroundColor: "rgba(255,253,247,0.25)", overflow: "hidden" },
  fill: { height: 4, borderRadius: 2, backgroundColor: colors.vangDong },
  guide: { paddingHorizontal: 30, marginTop: 6 },
  footer: { flexGrow: 1, justifyContent: "flex-end", paddingTop: 12 },
});

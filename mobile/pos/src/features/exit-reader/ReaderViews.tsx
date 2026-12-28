/** Giao diện P2–P6, Q1–Q5 của đầu đọc cửa ra. Không có màn nào màu Đỏ. */
import React from "react";
import { Image, Linking, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors } from "@ticketbus/tokens";
import { Button, GlassPanel, Icon, Txt, type IconName } from "@ticketbus/ui-mobile";
import { useLayout } from "../common/layout";
import type { AimCode } from "../../lib/aim";
import { exitReaderFormatVnd } from "../../lib/exitReader";
import type { ExitView } from "../../lib/exitReaderFlow";
import type { Size } from "../../lib/track";
import { directionName } from "../../lib/stops";
import { Viewfinder } from "../scan/Viewfinder";

/* eslint-disable-next-line @typescript-eslint/no-require-imports -- Metro nạp ảnh bằng require */
const DRUM = require("../../../../../packages/ui-mobile/assets/trong-dong.png");
/** Vùng nhận mã trong khung của đầu đọc. */
const AIM = { top: 16, bottom: 16, left: 16, right: 16 } as const;

function Screen({ color, children, style }: { color: string; children: React.ReactNode; style?: object }) {
  const insets = useSafeAreaInsets();
  const { wide } = useLayout();
  return (
    <View
      style={[
        styles.screen,
        { backgroundColor: color, paddingTop: Math.max(insets.top, 20), paddingBottom: Math.max(insets.bottom, 20) },
      ]}
    >
      <View style={[styles.flex, wide && styles.wideInner, style]}>{children}</View>
    </View>
  );
}

function Top({ title, offline, onPillPress }: { title: string; offline: boolean; onPillPress?: () => void }) {
  return (
    <View style={styles.topRow}>
      <Txt weight="bold" size={18} color={colors.trangNga} style={styles.flex} numberOfLines={1}>
        {title}
      </Txt>
      <Pressable onPress={onPillPress} style={[styles.pill, offline && styles.pillOffline]}>
        <Txt weight="bold" size={14} color={offline ? colors.muc : colors.trangNga}>
          {offline ? "Offline" : "Online"}
        </Txt>
      </Pressable>
    </View>
  );
}

function Pill({ text }: { text: string | null }) {
  return (
    <View style={styles.promptPill}>
      {text ? null : <Icon name="qr" size={24} color={colors.vangDong} />}
      <Txt weight="bold" size={text ? 18 : 20} color={colors.trangNga} align="center" style={styles.shrink}>
        {text ?? "QR hoặc thẻ"}
      </Txt>
      {text ? null : <Icon name="nfc" size={24} color={colors.vangDong} />}
    </View>
  );
}

export interface WaitingProps {
  title: string;
  offline: boolean;
  onPillPress: () => void;
  /** Có ca hôm nay thì hiện trạm; chưa tải được lịch thì không. */
  hasSchedule: boolean;
  stopName: string | null;
  tooSmall: boolean;
  pendingCount: number;
  cameraActive: boolean;
  onCode: (raw: string) => void;
  onFrame: (codes: AimCode[], image: Size, view: Size, portrait: boolean) => void;
  banners?: React.ReactNode;
  children?: React.ReactNode;
}

/** Chữ ngắn và số tiền dùng font số cỡ lớn; tên trạm dài xuống dòng thì dùng font chữ, dòng không bị giãn. */
const bigText = (text: string, size: number) =>
  text.length <= 8 || /\d/.test(text) ? ({ weight: "number", size } as const) : ({ weight: "bold", size: 34 } as const);

/** P2 (chờ quẹt), P3 (mất mạng), P5 (chưa có lịch), P6 (đưa gần hơn). */
export function Waiting(p: WaitingProps) {
  const subtitle = p.tooSmall
    ? "Mã còn nhỏ trong khung"
    : !p.hasSchedule
      ? "Chưa có lịch hôm nay, tuyến sẽ được xác định sau"
      : !p.stopName
        ? "Chưa định vị được trạm, có thể chưa hoàn được tiền"
        : p.offline
          ? "Tiền hoàn sẽ tính sau"
          : "Đi ngắn được hoàn tiền";
  return (
    <Screen color={colors.xanhXeBuyt}>
      <Top title={p.title} offline={p.offline} onPillPress={p.onPillPress} />
      {p.banners}
      <View style={styles.center}>
        {p.hasSchedule ? (
          <View style={styles.stopBlock}>
            <Txt size={18} color={colors.trangNga}>
              Đang ở
            </Txt>
            <Txt
              {...bigText(p.stopName ?? "Chưa rõ trạm", 64)}
              color={colors.vangDong}
              align="center"
              numberOfLines={2}
              adjustsFontSizeToFit
              maxFontSizeMultiplier={1.2}
            >
              {p.stopName ?? "Chưa rõ trạm"}
            </Txt>
          </View>
        ) : null}
        <View style={styles.frameBox}>
          <Viewfinder
            active={p.cameraActive}
            position="front"
            frame={AIM}
            onCode={p.onCode}
            onFrame={p.onFrame}
            style={styles.camera}
            overlay={(warn) =>
              p.tooSmall ? (
                <View style={styles.overlayCenter} pointerEvents="none">
                  <View style={styles.smallBox}>
                    <Icon name="qr" size={72} color={colors.vangDong} />
                  </View>
                </View>
              ) : (
                <View style={styles.overlayBottom} pointerEvents="none">
                  <Pill text={warn} />
                </View>
              )
            }
            fallback={
              <GlassPanel drum style={styles.fallback}>
                <Pill text={null} />
                <Txt size={14} color={colors.trangNga} align="center">
                  Camera chưa dùng được, chỉ quẹt được thẻ
                </Txt>
                <Button compact variant="accent" label="Mở cài đặt" onPress={() => void Linking.openSettings()} />
              </GlassPanel>
            }
          />
        </View>
        <Txt weight="bold" size={p.tooSmall ? 44 : 31} color={colors.trangNga} align="center">
          {p.tooSmall ? "Đưa gần hơn" : "Quẹt khi xuống xe"}
        </Txt>
        <Txt size={18} color={colors.trangNga} align="center">
          {subtitle}
        </Txt>
      </View>
      <View style={styles.bottom}>
        {p.pendingCount > 0 ? (
          <Txt weight="semibold" size={16} color={colors.trangNga} align="center">
            Chờ gửi: {p.pendingCount} lượt
          </Txt>
        ) : null}
        {p.children}
      </View>
    </Screen>
  );
}

/** P4: tuyến đồng giá hoặc đã tắt đầu đọc. */
export function Resting({ routeRef, direction, flat, offline }: { routeRef: string; direction: "OUT" | "BACK" | null; flat: boolean; offline: boolean }) {
  return (
    <Screen color={colors.xanhDongCo}>
      <Top title={direction ? `${routeRef}, ${directionName(direction)}` : routeRef} offline={offline} />
      <View style={styles.center}>
        <Image source={DRUM} style={styles.drum} accessible={false} />
        <Txt weight="bold" size={32} color={colors.trangNga} align="center">
          Không cần quẹt xuống
        </Txt>
        <Txt size={18} color={colors.trangNga} align="center">
          {flat ? `Tuyến ${routeRef} một giá cho mọi quãng đường` : `Tuyến ${routeRef} không dùng đầu đọc cửa ra`}
        </Txt>
      </View>
    </Screen>
  );
}

interface ResultContent {
  color: string;
  ink: string;
  icon: IconName;
  title: string;
  big: string;
  sub: string;
}

function resultContent(view: ExitView, appExit: boolean): ResultContent {
  const green = { color: colors.hopLe, ink: colors.trangNga, icon: "check" as const, title: "Đã ghi nhận xuống" };
  const gray = { color: colors.matMang, ink: colors.trangNga };
  const useApp = 'bấm "Xuống xe" trên app';
  switch (view.kind) {
    case "REFUND": {
      const big =
        view.amount > 0
          ? `Hoàn ${exitReaderFormatVnd(view.amount)}`
          : view.amount < 0
            ? `Thu thêm ${exitReaderFormatVnd(-view.amount)}`
            : "Đã xác nhận";
      const sub = [view.stopName, view.stops ? `đi ${view.stops} trạm` : null].filter(Boolean).join(", ");
      return { ...green, big, sub };
    }
    case "LATER":
      return { ...green, big: "Hoàn sau", sub: "Tiền hoàn tính khi có mạng lại" };
    case "YELLOW":
      return { color: colors.daQuet, ink: colors.muc, icon: "warn", title: "Đã quẹt xuống", big: view.stopName ?? "Đã ghi", sub: "Không cần quẹt lại" };
    case "NO_BOARDING":
      return { ...gray, icon: "ques", title: "Không tìm thấy lượt lên", big: "Không hoàn", sub: "Mời xuống xe bình thường" };
    case "NOT_NEEDED":
      return { ...gray, icon: "ques", title: "Chuyến này", big: "Không cần quẹt", sub: "Mời xuống xe bình thường" };
    case "NO_STOP":
      return {
        ...gray,
        icon: "ques",
        title: "Chưa rõ trạm xuống",
        big: "Chưa hoàn",
        sub: appExit ? `Để được hoàn, ${useApp}` : "Sai tiền thì gửi khiếu nại trên app",
      };
    case "UNREADABLE":
      return {
        ...gray,
        icon: "redo",
        title: "Chưa đọc được mã",
        big: "Quẹt lại",
        sub: appExit ? `Mở lại mã QR, hoặc ${useApp}` : "Mở lại mã QR rồi đưa vào khung",
      };
  }
}

/** Q1–Q5, phủ lên màn chờ để camera không phải mở lại cho khách sau. */
export function Result({ view, appExit }: { view: ExitView; appExit: boolean }) {
  const r = resultContent(view, appExit);
  return (
    <Screen color={r.color} style={styles.result}>
      <View style={[styles.resultIcon, { borderColor: r.ink, backgroundColor: `${r.ink}29` }]}>
        <Icon name={r.icon} size={110} color={r.ink} />
      </View>
      <Txt weight="bold" size={26} color={r.ink} align="center">
        {r.title}
      </Txt>
      <Txt {...bigText(r.big, 54)} color={r.ink} align="center" numberOfLines={2} adjustsFontSizeToFit maxFontSizeMultiplier={1.2}>
        {r.big}
      </Txt>
      <Txt size={20} color={r.ink} align="center">
        {r.sub}
      </Txt>
    </Screen>
  );
}

/** Đang đăng nhập lần đầu, hoặc máy đã bị thu hồi. */
export function Stopped({ title, message, onRetry }: { title: string; message: string; onRetry: () => void }) {
  return (
    <Screen color={colors.xanhDongCo} style={styles.result}>
      <Txt weight="bold" size={28} color={colors.trangNga} align="center">
        {title}
      </Txt>
      <Txt size={18} color={colors.trangNga} align="center">
        {message}
      </Txt>
      <Button variant="accent" label="Thử lại" onPress={onRetry} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: 22 },
  wideInner: { width: "100%", maxWidth: 720, alignSelf: "center" },
  flex: { flex: 1 },
  shrink: { flexShrink: 1 },
  topRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  pill: { paddingHorizontal: 14, paddingVertical: 5, borderRadius: 999, backgroundColor: colors.hopLe },
  pillOffline: { backgroundColor: colors.trangNga },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 10 },
  stopBlock: { alignItems: "center", alignSelf: "stretch" },
  frameBox: { alignSelf: "stretch", marginHorizontal: -8, height: 316, flexShrink: 1, marginBottom: 14 },
  camera: { minHeight: 0 },
  overlayBottom: { position: "absolute", left: 16, right: 16, bottom: 16, alignItems: "center" },
  overlayCenter: { ...StyleSheet.absoluteFillObject, alignItems: "center", justifyContent: "center" },
  promptPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    maxWidth: "100%",
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderRadius: 24,
    backgroundColor: `${colors.xanhDongCo}E0`,
  },
  smallBox: {
    width: 130,
    height: 130,
    borderRadius: 20,
    borderWidth: 3,
    borderColor: colors.trangNga,
    backgroundColor: `${colors.xanhDongCo}99`,
    alignItems: "center",
    justifyContent: "center",
  },
  fallback: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
  drum: { width: 240, height: 240, borderRadius: 120, marginBottom: 14 },
  bottom: { gap: 10, minHeight: 24 },
  result: { alignItems: "center", justifyContent: "center", gap: 14 },
  resultIcon: {
    width: 236,
    height: 236,
    borderRadius: 64,
    borderWidth: 4,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 20,
  },
});

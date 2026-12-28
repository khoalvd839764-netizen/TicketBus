import React, { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Redirect, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, GlassPanel, Icon, StatusBadge, Txt } from "@ticketbus/ui-mobile";
import { DevTools } from "../features/common/DevTools";
import { useLayout } from "../features/common/layout";
import { Sheet, Shell, TextLink, useBack, useLock } from "../features/common/ui";
import { Receipt } from "../features/sell/Receipt";
import { formatPosError, usePosApi } from "../lib/api";
import { formatTime, formatVnd } from "../lib/format";
import { cashPrice } from "../lib/reference";
import { cashSuggestions, changeFor, sellRemaining, soldCount, type SalePlan } from "../lib/sale";
import { directionName } from "../lib/stops";

/** Giới hạn bấm trên giao diện, không phải quy tắc nghiệp vụ. */
const MAX_QTY = 20;

function Step({ icon, label, disabled, onPress }: { icon: "plus" | "minus"; label: string; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable
      style={[styles.step, disabled && styles.stepOff]}
      disabled={disabled}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Icon name={icon} size={24} color={disabled ? colors.chuPhu : colors.trangNga} />
    </Pressable>
  );
}

/** D1–D6: bán vé lẻ tiền mặt. */
export default function SellRoute() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { tablet } = useLayout();
  const { session, shift, log, ref, loadRef, device, devFlags, setDevFlags, submit, newReceipt, saveSale } = usePosApi();
  const [qty, setQty] = useState(1);
  const [given, setGiven] = useState<number | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [receiptIndex, setReceiptIndex] = useState<number | null>(null);
  const [skipPaper, setSkipPaper] = useState(false);
  const [busy, run] = useLock();

  const trip = log?.trip;
  const plan = log?.sale ?? null;
  const sold = plan ? soldCount(plan) : 0;
  const finished = !!plan && sold === plan.qty;

  const close = () => {
    if (busy) return;
    if (finished) void saveSale(null);
    router.back();
  };
  useBack(() => {
    if (receiptIndex !== null) setReceiptIndex(null);
    else if (confirming) setConfirming(false);
    else close();
    return true;
  });

  if (!session) return null;
  if (!shift || !trip) return <Redirect href="/" />;
  const route = shift.assignment.route.ref;
  const price = plan?.price ?? (ref.data && trip ? cashPrice(ref.data, trip.direction) : undefined);

  if (price === undefined) {
    return (
      <Shell title="Bán vé lẻ" right={<TextLink label="Đóng" onPress={close} />}>
        <Sheet>
          <Alert tone="chan" title="Chưa tải được giá vé" message={`${ref.error ?? "Đang tải dữ liệu tuyến."} Chưa bán vé lẻ được.`} />
          <Button label="Thử lại" loading={ref.status === "loading"} onPress={() => void loadRef(shift.assignment)} />
        </Sheet>
      </Shell>
    );
  }

  const count = plan?.qty ?? qty;
  const paid = plan ? plan.given : given;
  const total = count * price;
  const cash = changeFor(total, paid);
  const stopName = ref.data?.stops[trip.direction][trip.stopIndex]?.name;

  const sell = () =>
    run(async () => {
      setConfirming(false);
      setMessage(null);
      const next: SalePlan = plan ? { ...plan, items: [...plan.items] } : { tripId: trip.id, qty, price, given, items: [] };
      const save = (p: SalePlan) => saveSale({ ...p, items: p.items.map((i) => ({ ...i })) });
      try {
        const res = await sellRemaining(next, {
          newItem: newReceipt,
          record: async (item) => {
            const o = await submit({ method: "CASH", receipt_no: item.receipt, cash_amount: next.price }, { eventId: item.eventId });
            return o.color === "GREEN" ? "recorded" : "rejected";
          },
          save,
        });
        if (res.rejected) setMessage(`Máy chủ không nhận vé. Đã ghi ${soldCount(res.plan)}/${res.plan.qty} vé, vé còn lại chưa bán.`);
      } catch (err) {
        setMessage(`Đã ghi ${soldCount(next)}/${next.qty} vé. ${formatPosError(err)} Bấm lại để ghi phần còn thiếu.`);
      }
    });

  const press = () => (!plan && qty > 1 ? setConfirming(true) : void sell());

  if (plan && receiptIndex !== null && plan.items[receiptIndex]) {
    const item = plan.items[receiptIndex];
    return (
      <Receipt
        company={device?.company_name ?? ""}
        price={plan.price}
        receipt={item.receipt}
        at={item.at}
        rows={[
          ["Tuyến", `${route}, ${directionName(trip.direction)}`],
          ["Xe", shift.assignment.vehicle_plate],
          ["Lên tại", stopName ?? "Chưa rõ"],
        ]}
        onClose={() => setReceiptIndex(null)}
      />
    );
  }

  if (finished && devFlags.paperOut && !skipPaper) {
    const last = plan.items[plan.items.length - 1];
    return (
      <View style={styles.flex}>
        <Shell
          title="Máy in hết giấy"
          aside={
            <View style={styles.paperNote}>
              <Icon name="print" size={26} color={colors.vangDong} />
              <Txt size={15} color={colors.trangNga} style={styles.flex}>
                Vé đã được ghi. Thay cuộn giấy rồi in lại, hoặc cho khách chụp số vé.
              </Txt>
            </View>
          }
          footerOnSheet
          footer={
            <View style={styles.row}>
              <Button variant="outline" label="Bỏ qua" onPress={() => setSkipPaper(true)} style={styles.narrow} />
              <Button label="In lại vé chưa in" onPress={() => setDevFlags((f) => ({ ...f, paperOut: false }))} style={styles.wide} />
            </View>
          }
        >
          <Sheet style={styles.paperSheet}>
            {plan.items.slice(0, -1).map((i) => (
              <ReceiptRow key={i.eventId} receipt={i.receipt} note={`${formatVnd(plan.price)}, ${formatTime(i.at)}`} tag="Đã in" />
            ))}
            <View style={styles.unprinted}>
              <View style={styles.row}>
                <Txt size={15} color={colors.chuPhu} style={styles.flex}>
                  {formatVnd(plan.price)}, {formatTime(last.at)}
                </Txt>
                <StatusBadge tone="cho" label="Chưa in" />
              </View>
              <Txt weight="number" size={54} maxFontSizeMultiplier={1.15}>
                {last.receipt}
              </Txt>
            </View>
          </Sheet>
        </Shell>
      </View>
    );
  }

  if (finished) {
    return (
      <View style={styles.flex}>
        <Shell
          aside={
            <GlassPanel drum style={styles.done}>
              <View style={styles.doneMark}>
                <Icon name="check" size={40} color={colors.trangNga} />
              </View>
              <Txt weight="bold" size={28} color={colors.trangNga} align="center">
                Đã bán {plan.qty} vé
              </Txt>
              <Txt size={16} color={colors.vangDong} align="center">
                Đã thu {formatVnd(total)}
                {cash.change ? `, thối ${formatVnd(cash.change)}` : ""}
              </Txt>
            </GlassPanel>
          }
          footerOnSheet
          footer={
            <View style={styles.row}>
              <Button variant="outline" label="Xem biên lai" onPress={() => setReceiptIndex(0)} style={styles.flex} />
              <Button label="Quét tiếp" onPress={close} style={styles.flex} />
            </View>
          }
        >
          <Sheet style={styles.doneSheet}>
            {plan.items.map((i, n) => (
              <ReceiptRow key={i.eventId} receipt={i.receipt} tag="Đã ghi" onPress={() => setReceiptIndex(n)} />
            ))}
            <Txt size={15} color={colors.chuPhu}>
              Chạm số vé để mở biên lai cho khách xem hoặc chụp.
            </Txt>
          </Sheet>
        </Shell>
        <DevTools scope="sell" />
      </View>
    );
  }

  const locked = !!plan;
  // Đang ghi thì chưa coi là đợt bán dở.
  const resume = locked && !busy;
  return (
    <View style={styles.flex}>
      <Shell
        title="Bán vé lẻ"
        right={<TextLink label="Đóng" onPress={close} />}
        aside={
          <View>
            <Txt size={14} color={colors.trangNga} style={styles.sub}>
              Tuyến {route}, {directionName(trip.direction)}. Giá {formatVnd(price)} một vé
            </Txt>
            <GlassPanel style={styles.total}>
              <Txt size={15} color={colors.trangNga} align="center">
                Phải thu
              </Txt>
              <Txt weight="number" size={58} color={colors.vangDong} align="center" maxFontSizeMultiplier={1.15}>
                {formatVnd(total)}
              </Txt>
            </GlassPanel>
          </View>
        }
        footerOnSheet
        footer={
          <Button
            label={resume && plan ? `Ghi tiếp ${plan.qty - sold} vé còn thiếu` : `Đã thu ${formatVnd(total)}`}
            disabled={!cash.ok}
            loading={busy}
            onPress={press}
          />
        }
      >
        <Sheet style={styles.form}>
          {resume && plan ? <Alert title={`Đã ghi ${sold}/${plan.qty} vé`} message="Chỉ ghi tiếp số vé còn thiếu, không thu lại vé đã ghi." /> : null}
          {message ? <Alert tone="chan" title="Chưa bán xong" message={message} /> : null}
          <View style={styles.stepper}>
            <Step icon="minus" label="Bớt một vé" disabled={locked || qty <= 1} onPress={() => setQty(qty - 1)} />
            <View style={styles.qty}>
              <Txt weight="number" size={44}>
                {count}
              </Txt>
              <Txt size={17} color={colors.chuPhu}>
                vé
              </Txt>
            </View>
            <Step icon="plus" label="Thêm một vé" disabled={locked || qty >= MAX_QTY} onPress={() => setQty(qty + 1)} />
          </View>
          <Txt size={14} color={colors.chuPhu}>
            Khách đưa (để tính tiền thối)
          </Txt>
          <View style={styles.notes}>
            {cashSuggestions(total).map((n) => (
              <Pressable
                key={n}
                style={[styles.note, paid === n && styles.noteOn]}
                disabled={locked}
                onPress={() => setGiven(given === n ? null : n)}
                accessibilityRole="button"
                accessibilityState={{ selected: paid === n }}
              >
                <Txt weight="semibold" size={17} color={paid === n ? colors.trangNga : colors.xanhXeBuyt}>
                  {formatVnd(n)}
                </Txt>
              </Pressable>
            ))}
          </View>
          {paid === null ? (
            <Txt size={14} color={colors.chuPhu}>
              Khách đưa đủ thì bỏ qua bước này.
            </Txt>
          ) : (
            <View style={[styles.change, !cash.ok && styles.changeBad]}>
              <Txt weight="semibold" size={16} style={styles.flex}>
                {cash.ok ? "Thối lại" : "Khách đưa còn thiếu"}
              </Txt>
              <Txt weight="number" size={30} color={cash.ok ? colors.muc : colors.tuChoi}>
                {formatVnd(cash.ok ? cash.change : cash.missing)}
              </Txt>
            </View>
          )}
        </Sheet>
      </Shell>
      {confirming ? (
        <View style={[StyleSheet.absoluteFill, tablet && styles.tabletOverlay]}>
          <Pressable style={styles.dim} onPress={() => setConfirming(false)} accessibilityRole="button" accessibilityLabel="Đóng" />
          <View style={[styles.confirm, tablet && styles.confirmTablet, { paddingBottom: tablet ? 24 : insets.bottom + 16 }]}>
            <Txt weight="bold" size={24}>
              Bán {qty} vé, thu {formatVnd(total)}?
            </Txt>
            <Txt color={colors.chuPhu}>
              Tuyến {route}, {directionName(trip.direction)}. Ghi rồi thì không hủy được trên máy này.
            </Txt>
            <Button label={`Đã thu ${formatVnd(total)}`} onPress={() => void sell()} style={styles.first} />
            <Button variant="soft" label="Sửa số vé" onPress={() => setConfirming(false)} />
          </View>
        </View>
      ) : null}
      {confirming ? null : <DevTools scope="sell" />}
    </View>
  );
}

function ReceiptRow({ receipt, note, tag, onPress }: { receipt: string; note?: string; tag: string; onPress?: () => void }) {
  return (
    <Pressable style={styles.receipt} onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? "button" : undefined}>
      <Icon name="ticket" size={22} color={colors.xanhXeBuyt} />
      <View style={styles.flex}>
        <Txt weight="number" size={20}>
          {receipt}
        </Txt>
        {note ? (
          <Txt size={14} color={colors.chuPhu}>
            {note}
          </Txt>
        ) : null}
      </View>
      <StatusBadge tone="tot" label={tag} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  grow: { flexGrow: 1 },
  row: { flexDirection: "row", gap: 10, alignItems: "center" },
  narrow: { flex: 1 },
  wide: { flex: 1.8 },
  sub: { paddingHorizontal: 22, paddingBottom: 14 },
  total: { marginHorizontal: 14, marginBottom: 14, paddingVertical: 16, paddingHorizontal: 16 },
  form: { gap: 10 },
  stepper: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 4 },
  step: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.xanhXeBuyt, alignItems: "center", justifyContent: "center" },
  stepOff: { backgroundColor: colors.duongKe },
  qty: { flexDirection: "row", alignItems: "center", gap: 8 },
  notes: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 12 },
  note: { width: "48%", minHeight: 46, borderRadius: 18, borderWidth: 1.5, borderColor: colors.xanhXeBuyt, alignItems: "center", justifyContent: "center" },
  noteOn: { backgroundColor: colors.xanhXeBuyt },
  change: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: "#FDEEC8", borderRadius: 18, paddingHorizontal: 18, paddingVertical: 14 },
  changeBad: { backgroundColor: "#FBE0DF" },
  footer: { backgroundColor: colors.trangNga, paddingHorizontal: 22, paddingTop: 10 },
  tabletOverlay: { alignItems: "center", justifyContent: "center", padding: 24 },
  dim: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(6,40,28,0.6)" },
  confirm: {
    marginTop: "auto",
    backgroundColor: colors.trangNga,
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    paddingHorizontal: 22,
    paddingTop: 22,
    gap: 12,
  },
  confirmTablet: {
    marginTop: 0,
    width: "100%",
    maxWidth: 560,
    borderRadius: 32,
  },
  first: { marginTop: 10 },
  done: { marginHorizontal: 14, marginTop: 8, marginBottom: 14, minHeight: 270, alignItems: "center", justifyContent: "center", gap: 10, paddingVertical: 24 },
  doneMark: { width: 72, height: 72, borderRadius: 36, backgroundColor: colors.hopLe, alignItems: "center", justifyContent: "center" },
  doneSheet: { gap: 14 },
  receipt: { flexDirection: "row", alignItems: "center", gap: 14, backgroundColor: colors.khoiNen, borderRadius: 18, paddingHorizontal: 16, paddingVertical: 12 },
  paperNote: { flexDirection: "row", gap: 16, alignItems: "center", marginHorizontal: 14, marginBottom: 16, padding: 20, borderRadius: 28, backgroundColor: colors.xanhDongCo },
  paperSheet: { gap: 14 },
  unprinted: { borderWidth: 2, borderColor: colors.xanhXeBuyt, borderRadius: 24, padding: 20, gap: 4 },
});

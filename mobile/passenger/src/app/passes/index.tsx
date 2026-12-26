import React, { useCallback, useEffect, useState } from "react";
import { Alert, Pressable, StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import type { PassKind, PassOption, PassengerPass, RouteSummary } from "@ticketbus/api-client";
import { colors, radii } from "@ticketbus/tokens";
import { Button, Icon, Txt } from "@ticketbus/ui-mobile";
import { BottomPanel } from "../../features/common/BottomPanel";
import { RoutePicker } from "../../features/common/RoutePicker";
import { Header, InfoRow, Segmented, SheetScreen } from "../../features/common/ui";
import { formatMoney } from "../../features/home/money";
import { isFinalError } from "../../logic/request";
import { formatApiError, usePassengerApi, useSingleAction } from "../../lib/api";

type Tab = "DAY" | "WEEK" | "MONTH";

const STATUS_LABEL: Record<PassengerPass["status"], string> = {
  NOT_ACTIVATED: "Chưa dùng",
  ACTIVE: "Đang dùng",
  EXPIRED: "Hết hạn",
  CANCELLED: "Đã hủy",
};

const KIND_LABEL: Record<PassKind, string> = {
  DAY: "Vé ngày",
  WEEK: "Vé tuần",
  MONTH_ROUTE: "Vé tháng một tuyến",
  MONTH_ALL: "Vé tháng liên tuyến",
};

const dayOf = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

function passNote(p: PassengerPass): string {
  if (p.status === "NOT_ACTIVATED") return `Chưa dùng, hạn ${dayOf(p.activate_before)}`;
  if (p.status === "ACTIVE" && p.valid_until) return `Đang dùng, đến ${dayOf(p.valid_until)}`;
  return STATUS_LABEL[p.status];
}

/** Dòng vé: tên, chú thích, giá; dòng đang chọn nền tối. */
function PassRow({ title, note, price, on, onPress }: { title: string; note: string; price: number; on: boolean; onPress?: () => void }) {
  return (
    <Pressable
      style={[styles.pass, on && styles.passOn]}
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? "radio" : undefined}
      accessibilityState={onPress ? { checked: on } : undefined}
    >
      <View style={styles.flex}>
        <Txt weight="bold" size={17} color={on ? colors.trangNga : colors.muc}>
          {title}
        </Txt>
        <Txt size={13} color={on ? colors.trangNga : colors.chuPhu}>
          {note}
        </Txt>
      </View>
      <Txt weight="number" size={24} color={on ? colors.vangDong : colors.muc}>
        {formatMoney(price)}
      </Txt>
    </Pressable>
  );
}

function Note({ title, message }: { title: string; message: string }) {
  return (
    <View style={styles.note}>
      <Icon name="cal" size={20} color={colors.xanhXeBuyt} />
      <View style={styles.flex}>
        <Txt weight="semibold" size={14}>
          {title}
        </Txt>
        <Txt size={13} color={colors.chuPhu}>
          {message}
        </Txt>
      </View>
    </View>
  );
}

/** K3 · Mua vé ngày/tuần/tháng, K5 · Vé của tôi, K6 · Xác nhận hủy vé chưa dùng. */
export default function PassesRoute() {
  const router = useRouter();
  const params = useLocalSearchParams<{ view?: string }>();
  const { api, session, passKeys } = usePassengerApi();
  const [view, setView] = useState<"buy" | "mine">(params.view === "mine" ? "mine" : "buy");
  const [tab, setTab] = useState<Tab>("MONTH");
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [options, setOptions] = useState<PassOption[]>([]);
  const [passes, setPasses] = useState<PassengerPass[]>([]);
  const [routes, setRoutes] = useState<RouteSummary[]>([]);
  const [routeId, setRouteId] = useState<string | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [asking, setAsking] = useState<PassengerPass | null>(null);
  const closeAsking = useCallback(() => setAsking(null), []);
  const [cancelling, setCancelling] = useState(false);

  const load = useCallback(async () => {
    if (!session) return;
    api.getPassengerHome().then(
      (h) => setBalance(h.balance),
      () => setBalance(null),
    );
    try {
      const [optRes, passRes, routeRes] = await Promise.all([api.getPassOptions(), api.listPassengerPasses(), api.listPublicRoutes()]);
      setOptions(optRes.items);
      setPasses(passRes.items);
      setRoutes(routeRes.items);
    } catch (e) {
      Alert.alert("Không tải được danh sách vé kỳ", formatApiError(e).message);
    }
  }, [api, session]);

  useEffect(() => {
    void load();
  }, [load]);

  const { run: buy, busy: buying } = useSingleAction(async (opt: PassOption, route: string | null) => {
    // Cùng một lần mua thì cùng khóa, để bấm lại sau lỗi mạng không bị trừ tiền hai lần
    const intent = `${opt.id}|${route ?? ""}`;
    try {
      await api.purchasePass({ kind: opt.kind, fare_group_id: opt.fare_group_id, route_id: route }, passKeys.keyFor(opt.price, intent));
      passKeys.done(opt.price, intent);
      Alert.alert("Mua vé thành công", `${opt.name} sẽ tự kích hoạt ở lượt quét đầu tiên.`);
      setView("mine");
      await load();
    } catch (e) {
      if (isFinalError(e)) passKeys.done(opt.price, intent);
      const info = formatApiError(e);
      Alert.alert(
        "Không mua được vé",
        info.isOffline ? "Không có mạng. Bấm mua lại khi có mạng, bạn sẽ không bị trừ tiền hai lần." : info.message,
      );
    }
  });

  const shown = options.filter((o) => (tab === "MONTH" ? o.kind.startsWith("MONTH") : o.kind === tab));
  const chosen = shown.find((o) => o.id === chosenId) ?? shown[0];
  const route = routes.find((r) => r.id === routeId);
  const needsRoute = !!chosen?.requires_route && !routeId;

  const cancel = async (pass: PassengerPass) => {
    setAsking(null);
    setCancelling(true);
    try {
      await api.cancelPass(pass.id);
      Alert.alert("Đã hủy vé", "Tiền đã được hoàn về ví của bạn.");
      await load();
    } catch (e) {
      Alert.alert("Không hủy được vé", formatApiError(e).message);
    } finally {
      setCancelling(false);
    }
  };

  if (view === "mine") {
    const unused = passes.find((p) => p.status === "NOT_ACTIVATED");
    return (
      <>
        <SheetScreen
          header={<Header title="Vé của tôi" onBack={() => router.back()} />}
          footer={
            <>
              {unused ? (
                <Button
                  variant="danger"
                  label={`Hủy ${KIND_LABEL[unused.kind].toLowerCase()}, hoàn ${formatMoney(unused.price)}`}
                  loading={cancelling}
                  onPress={() => setAsking(unused)}
                />
              ) : null}
              <Button label="Mua vé khác" onPress={() => setView("buy")} />
            </>
          }
        >
          <View style={styles.list}>
            {passes.length === 0 ? <Txt color={colors.chuPhu}>Bạn chưa mua vé kỳ nào.</Txt> : null}
            {passes.map((p) => (
              <PassRow key={p.id} title={KIND_LABEL[p.kind]} note={passNote(p)} price={p.price} on={p.id === unused?.id} />
            ))}
            <Note title="Vé chưa dùng thì hủy được" message="Hoàn đủ tiền vào ví. Đã quẹt lần đầu thì không hoàn." />
          </View>
        </SheetScreen>
        {asking ? (
          <BottomPanel onClose={closeAsking}>
            <Txt weight="bold" size={24}>
              Hủy {KIND_LABEL[asking.kind].toLowerCase()}?
            </Txt>
            <Txt color={colors.chuPhu}>Hoàn {formatMoney(asking.price)} vào ví ngay. Vé này không dùng được nữa.</Txt>
            <Button variant="danger" label="Hủy vé, hoàn vào ví" onPress={() => void cancel(asking)} />
            <Button variant="soft" label="Giữ vé" onPress={() => setAsking(null)} />
          </BottomPanel>
        ) : null}
      </>
    );
  }

  const notEnoughBalance = balance !== null && chosen !== undefined && balance < chosen.price;

  return (
    <SheetScreen
      header={<Header title="Mua vé" onBack={() => router.back()} right={{ label: "Vé của tôi", onPress: () => setView("mine") }} />}
      footer={
        <>
          {balance === null ? null : <InfoRow label="Trừ vào ví, số dư" value={formatMoney(balance)} />}
          {notEnoughBalance ? (
            <Button
              variant="accent"
              label={`Số dư không đủ — Nạp thêm ${formatMoney(chosen!.price - balance!)}`}
              onPress={() => router.push("/topup")}
            />
          ) : (
            <Button
              label={chosen ? (needsRoute ? "Chọn tuyến để mua" : `Mua ${formatMoney(chosen.price)}`) : "Chưa có loại vé này"}
              disabled={!chosen || needsRoute || cancelling}
              loading={buying}
              onPress={() => chosen && void buy(chosen, chosen.requires_route ? routeId : null)}
            />
          )}
        </>
      }
    >
      <View style={styles.list}>
        <Segmented
          options={[
            { value: "DAY", label: "Ngày" },
            { value: "WEEK", label: "Tuần" },
            { value: "MONTH", label: "Tháng" },
          ]}
          value={tab}
          onChange={setTab}
        />
        {shown.map((o) => {
          const place = o.requires_route
            ? route
              ? `Chọn tuyến: ${route.ref}`
              : "Chọn tuyến bên dưới"
            : "Mọi tuyến xe buýt";
          const note =
            o.student_percent && o.original_price
              ? `${place} · HSSV giảm ${o.student_percent}%, giá gốc ${formatMoney(o.original_price)}`
              : place;
          return (
            <PassRow
              key={o.id}
              title={o.name}
              note={note}
              price={o.price}
              on={o.id === chosen?.id}
              onPress={() => setChosenId(o.id)}
            />
          );
        })}
        {chosen?.requires_route ? (
          <RoutePicker
            routes={chosen.fare_group_id ? routes.filter((r) => !r.fare_group_id || r.fare_group_id === chosen.fare_group_id) : routes}
            value={routeId}
            onChange={setRouteId}
          />
        ) : null}
        {chosen ? (
          <Note title="Vé tính từ lần quẹt đầu tiên" message={`Nhớ dùng lần đầu trong ${chosen.activate_days} ngày kể từ khi mua.`} />
        ) : null}
      </View>
    </SheetScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: { gap: 12 },
  pass: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 16,
    borderWidth: 1.5,
    borderColor: colors.duongKe,
    borderRadius: radii.button,
  },
  passOn: { backgroundColor: colors.xanhDongCo, borderColor: colors.xanhDongCo },
  note: {
    flexDirection: "row",
    gap: 14,
    padding: 16,
    borderRadius: radii.button,
    backgroundColor: colors.khoiNen,
  },
});

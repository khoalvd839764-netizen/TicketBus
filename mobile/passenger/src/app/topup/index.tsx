import React, { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import type { Gateway, PassengerCard, PassengerHome, TopupOptions } from "@ticketbus/api-client";
import { colors, radii } from "@ticketbus/tokens";
import { Button, TextInput, Txt } from "@ticketbus/ui-mobile";
import { ErrorView, Header, LoadingView, SheetScreen } from "../../features/common/ui";
import { formatMoney } from "../../features/home/money";
import { gatewayName } from "../../logic/history";
import { formatApiError, usePassengerApi, useSingleAction } from "../../lib/api";

function hintFor(home: PassengerHome | null, card: PassengerCard | null, min: number): string {
  if (card?.debt_balance) return `Tiền nạp sẽ trừ nợ ${formatMoney(card.debt_balance)} trước.`;
  if (home?.debt) return `Tiền nạp sẽ trừ nợ ${formatMoney(home.debt.amount)} trước.`;
  if (home?.low_balance) {
    const enough = Math.max(min, home.low_balance.required - home.balance);
    return `Nạp ${formatMoney(enough)} là đủ mức tối thiểu của tuyến ${home.low_balance.route.ref}.`;
  }
  return `Nạp ít nhất ${formatMoney(min)} một lần.`;
}

/** K1 · Nạp tiền. Có `cardId` là nạp hộ vào ví chủ thẻ mình quản lý. */
export default function TopupRoute() {
  const router = useRouter();
  const { cardId } = useLocalSearchParams<{ cardId?: string }>();
  const { api, session, topupKeys } = usePassengerApi();
  const [options, setOptions] = useState<TopupOptions | null>(null);
  const [home, setHome] = useState<PassengerHome | null>(null);
  const [card, setCard] = useState<PassengerCard | null>(null);
  const [loadError, setLoadError] = useState<{ message: string; isOffline: boolean } | null>(null);
  const [picked, setPicked] = useState<number | "other">("other");
  const [otherText, setOtherText] = useState("");
  const [gateway, setGateway] = useState<Gateway>("MOMO");
  const [error, setError] = useState<string>();
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    setLoadError(null);
    // Số dư của mình chỉ để hiển thị, lỗi thì bỏ dòng đó. Nạp hộ thì không hiện số dư của mình.
    if (!cardId) api.getPassengerHome().then(setHome, () => undefined);
    try {
      if (cardId) {
        // Phải biết đang nạp cho ai thì mới cho bấm nạp
        const found = (await api.listPassengerCards()).managed.find((c) => c.id === cardId);
        if (!found) {
          setLoadError({ message: "Bạn không còn quản lý thẻ này.", isOffline: false });
          return;
        }
        setCard(found);
      }
      const opt = await api.getTopupOptions();
      setOptions(opt);
      setPicked(opt.suggested_amounts[1] ?? opt.suggested_amounts[0] ?? "other");
      if (opt.gateways.length > 0) setGateway(opt.gateways[0]);
    } catch (err) {
      setLoadError(formatApiError(err));
    }
  }, [api, cardId]);

  useEffect(() => {
    void load();
  }, [load]);

  const amount = picked === "other" ? Number(otherText) : picked;

  const { run: submit, busy } = useSingleAction(async () => {
    if (!options) return;
    if (!Number.isSafeInteger(amount) || amount < options.min_amount) {
      setError(`Số tiền nạp ít nhất ${formatMoney(options.min_amount)}.`);
      return;
    }
    setError(undefined);
    try {
      const order = await api.createTopupOrder(
        { amount, gateway, card_id: cardId },
        topupKeys.keyFor(amount, gateway, cardId),
      );
      topupKeys.done(amount, gateway, cardId);
      // Đã rời màn thì không kéo người dùng sang màn chờ
      if (mounted.current) {
        router.replace({ pathname: "/topup/[orderId]", params: cardId ? { orderId: order.id, cardId } : { orderId: order.id } });
      }
    } catch (err) {
      const info = formatApiError(err);
      if (info.code === "IDEMPOTENCY_KEY_REUSED") topupKeys.done(amount, gateway, cardId);
      setError(info.isOffline ? "Không có mạng. Bấm lại khi có mạng, bạn sẽ không bị tạo lệnh hai lần." : info.message);
    }
  });

  if (!session) return null;

  const header = (
    <>
      <Header title="Nạp tiền" onBack={() => router.back()} />
      {card ? (
        <>
          <View style={styles.target}>
            <Txt weight="bold" color={colors.trangNga}>
              Nạp cho {card.owner_name ?? "người thân"} · thẻ số cuối {card.uid.slice(-4)}
            </Txt>
          </View>
          {typeof card.balance === "number" ? (
            <View style={styles.balance}>
              <Txt color={colors.trangNga}>Số dư của thẻ</Txt>
              <Txt weight="number" size={36} color={colors.vangDong}>
                {formatMoney(card.balance)}
              </Txt>
            </View>
          ) : null}
        </>
      ) : home ? (
        <View style={styles.balance}>
          <Txt color={colors.trangNga}>Số dư</Txt>
          <Txt weight="number" size={36} color={colors.vangDong}>
            {formatMoney(home.balance)}
          </Txt>
        </View>
      ) : null}
    </>
  );

  if (!options || (cardId && !card)) {
    return (
      <SheetScreen header={header}>
        {loadError ? (
          <ErrorView message={loadError.message} isOffline={loadError.isOffline} onRetry={() => void load()} />
        ) : (
          <LoadingView message="Đang tải mức nạp…" />
        )}
      </SheetScreen>
    );
  }

  const choose = (value: number | "other") => {
    setPicked(value);
    setError(undefined);
  };

  return (
    <SheetScreen
      header={header}
      footer={
        <Button
          label={Number.isSafeInteger(amount) && amount > 0 ? `Nạp ${formatMoney(amount)}` : "Nạp tiền"}
          onPress={() => void submit()}
          loading={busy}
          disabled={!(amount > 0)}
        />
      }
    >
      <Txt size={15} color={colors.chuPhu}>
        Chọn số tiền
      </Txt>
      <View style={styles.grid}>
        {[...options.suggested_amounts, "other" as const].map((value) => {
          const on = picked === value;
          return (
            <Pressable
              key={value}
              style={[styles.chip, on && styles.chipOn]}
              onPress={() => choose(value)}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
            >
              <Txt weight="bold" size={17} color={on ? colors.trangNga : colors.xanhXeBuyt} align="center">
                {value === "other" ? "Số khác" : formatMoney(value)}
              </Txt>
            </Pressable>
          );
        })}
      </View>
      {picked === "other" ? (
        <View style={styles.other}>
          <TextInput
            label="Số tiền muốn nạp (đồng)"
            value={otherText ? formatMoney(Number(otherText)).slice(0, -1) : ""}
            onChangeText={(v) => {
              setOtherText(v.replace(/\D/g, "").slice(0, 9));
              setError(undefined);
            }}
            keyboardType="number-pad"
          />
        </View>
      ) : null}
      <Txt size={14} color={colors.chuPhu} style={styles.hint}>
        {hintFor(home, card, options.min_amount)}
      </Txt>

      <Txt size={15} color={colors.chuPhu} style={styles.section}>
        Trả bằng
      </Txt>
      {options.gateways.map((g) => {
        const on = gateway === g;
        return (
          <Pressable
            key={g}
            style={[styles.gateway, on && styles.gatewayOn]}
            onPress={() => {
              setGateway(g);
              setError(undefined);
            }}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
          >
            <View style={[styles.radio, on && styles.radioOn]}>{on ? <View style={styles.radioDot} /> : null}</View>
            <Txt weight="semibold">{gatewayName(g)}</Txt>
          </Pressable>
        );
      })}
      {error ? (
        <Txt weight="medium" size={14} color={colors.tuChoi} accessibilityLiveRegion="polite" style={styles.hint}>
          {error}
        </Txt>
      ) : null}
    </SheetScreen>
  );
}

const styles = StyleSheet.create({
  target: { paddingHorizontal: 22, paddingBottom: 8 },
  balance: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 22, paddingBottom: 14 },
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 10, marginTop: 12 },
  chip: {
    width: "48.4%",
    minHeight: 48,
    paddingVertical: 8,
    justifyContent: "center",
    borderRadius: radii.button,
    borderWidth: 1.5,
    borderColor: colors.xanhXeBuyt,
  },
  chipOn: { backgroundColor: colors.xanhXeBuyt },
  other: { marginTop: 12 },
  hint: { marginTop: 12 },
  section: { marginTop: 16 },
  gateway: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    minHeight: 54,
    marginTop: 12,
    paddingHorizontal: 16,
    borderRadius: radii.button,
    borderWidth: 1.5,
    borderColor: colors.duongKe,
  },
  gatewayOn: { borderColor: colors.xanhXeBuyt, borderWidth: 2, backgroundColor: colors.khoiNen },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: colors.chuPhu, alignItems: "center", justifyContent: "center" },
  radioOn: { borderColor: colors.xanhXeBuyt },
  radioDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: colors.xanhXeBuyt },
});

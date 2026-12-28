import React, { useRef, useState } from "react";
import { Alert as Dialog, Pressable, StyleSheet, View } from "react-native";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { colors } from "@ticketbus/tokens";
import { Button, Icon, Txt } from "@ticketbus/ui-mobile";
import { Sheet, Shell, useBack, useLock } from "../features/common/ui";
import { formatPosError, usePosApi } from "../lib/api";
import { formatVnd } from "../lib/format";
import { localOutcome, type Outcome } from "../lib/outcome";
import { sellRemaining, soldCount, type SalePlan } from "../lib/sale";

/** docs/04-functions/age-verification: mặc định tối đa 4 trẻ một lượt phụ huynh. */
const DEFAULT_MAX_CHILDREN = 4;
/** Số trẻ đã thêm theo lượt phụ huynh, để lần thêm sau không vượt giới hạn. Server vẫn là bên chốt. */
const added = new Map<string, number>();

/** E2: thêm trẻ em đi cùng khách vừa quét; mất mạng thì vào hàng đợi HMAC như lượt khác. */
export default function ChildRoute() {
  const router = useRouter();
  const { parent } = useLocalSearchParams<{ parent: string }>();
  const { session, log, ref, submit, show, newReceipt } = usePosApi();
  const [qty, setQty] = useState(1);
  const plan = useRef<SalePlan | null>(null);
  const [busy, run] = useLock();
  useBack(() => {
    if (!busy) router.back();
    return true;
  });

  if (!session) return null;
  if (!parent || !log?.trip) return <Redirect href="/" />;
  const policy = ref.data?.policy;
  const limit = Number(policy?.COMPANION_MAX_CHILDREN) || DEFAULT_MAX_CHILDREN;
  const room = Math.max(0, limit - (added.get(parent) ?? 0));
  const fare = policy?.CHILD_FARE === undefined ? null : Number(policy.CHILD_FARE);
  const started = plan.current ? soldCount(plan.current) : 0;
  const count = plan.current?.qty ?? Math.min(qty, room);

  const add = () =>
    run(async () => {
      plan.current ??= { tripId: log.trip!.id, qty: count, price: fare ?? 0, given: null, items: [] };
      let last: Outcome | null = null;
      try {
        const res = await sellRemaining(plan.current, {
          newItem: newReceipt,
          record: async (item) => {
            last = await submit({ method: "COMPANION", companion_of_id: parent }, { eventId: item.eventId });
            if (last.color !== "GREEN") return "rejected";
            added.set(parent, (added.get(parent) ?? 0) + 1);
            return "recorded";
          },
          save: async () => {},
        });
        const outcome = (last as Outcome | null) ?? localOutcome({ method: "COMPANION", color: "GREEN", code: "OK" });
        show({ outcome, children: res.rejected ? undefined : res.plan.qty }, false);
        router.back();
      } catch (err) {
        Dialog.alert("Chưa thêm đủ", `Đã ghi ${soldCount(plan.current!)}/${plan.current!.qty} trẻ. ${formatPosError(err)}`);
      }
    });

  return (
    <Shell
      title="Trẻ em đi cùng"
      aside={
        <View>
          <Txt size={15} color={colors.trangNga} style={styles.sub}>
            {policy?.INFANT_MAX_AGE && policy.CHILD_MAX_AGE ? `Từ ${policy.INFANT_MAX_AGE} đến dưới ${policy.CHILD_MAX_AGE} tuổi, ` : ""}
            đi cùng khách vừa quét
          </Txt>
          <View style={styles.grid}>
            {Array.from({ length: Math.max(room, plan.current?.qty ?? 0) }, (_, i) => i + 1).map((n) => (
              <Pressable
                key={n}
                style={[styles.number, count === n && styles.numberOn]}
                disabled={!!plan.current}
                onPress={() => setQty(n)}
                accessibilityRole="radio"
                accessibilityState={{ selected: count === n }}
              >
                <Txt weight="number" size={48} color={count === n ? colors.muc : colors.trangNga}>
                  {n}
                </Txt>
              </Pressable>
            ))}
          </View>
        </View>
      }
      footerOnSheet
      footer={
        <View style={styles.actions}>
          <Button variant="outline" label="Hủy" onPress={() => router.back()} style={styles.cancel} />
          <Button label={room || plan.current ? `Thêm ${count - started} trẻ` : "Đã đủ số trẻ"} disabled={!room && !plan.current} loading={busy} onPress={() => void add()} style={styles.add} />
        </View>
      }
    >
      <Sheet>
        <View style={styles.sum}>
          <Txt size={17} style={styles.flex}>
            {count} trẻ{fare === null ? "" : ` x ${formatVnd(fare)}`}
          </Txt>
          <Txt weight="number" size={36}>
            {fare === null ? "Tính sau" : formatVnd(fare * count)}
          </Txt>
        </View>
        <Txt size={15} color={colors.chuPhu}>
          Trừ vào ví của khách vừa quét
        </Txt>
        {policy?.INFANT_MAX_AGE ? (
          <View style={styles.hint}>
            <Icon name="users" size={24} color={colors.xanhXeBuyt} />
            <Txt weight="medium" size={14} style={styles.flex}>
              Dưới {policy.INFANT_MAX_AGE} tuổi miễn vé: dùng Lượt thủ công
            </Txt>
          </View>
        ) : null}
      </Sheet>
    </Shell>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  sub: { paddingHorizontal: 22, paddingBottom: 16 },
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 12, paddingHorizontal: 14, paddingBottom: 16 },
  number: { width: "48.3%", minHeight: 104, borderRadius: 32, backgroundColor: "rgba(6,40,28,0.45)", alignItems: "center", justifyContent: "center" },
  numberOn: { backgroundColor: colors.vangDong },
  sum: { flexDirection: "row", alignItems: "center", gap: 10 },
  hint: { flexDirection: "row", alignItems: "center", gap: 14, backgroundColor: colors.khoiNen, borderRadius: 16, padding: 16 },
  actions: { flexDirection: "row", gap: 10 },
  cancel: { flex: 1 },
  add: { flex: 2 },
});

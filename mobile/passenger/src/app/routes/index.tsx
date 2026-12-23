import React, { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { RouteSummary } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { BOTTOM_BAR_HEIGHT, BOTTOM_BAR_OVERHANG, BottomBar, Button, RouteBadge, TextInput, Txt } from "@ticketbus/ui-mobile";
import { Header, SheetScreen, TabBar } from "../../features/common/ui";
import { formatMoney } from "../../features/home/money";
import { formatApiError, usePassengerApi } from "../../lib/api";
import { withCache } from "../../lib/fileStore";
import { dayTimeLabel } from "../../logic/time";

/** M1, M4 · Tìm tuyến (chạy được cả khi chưa đăng nhập). Chưa có bản đồ. */
export default function RoutesListRoute() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { api, session } = usePassengerApi();
  const [routes, setRoutes] = useState<RouteSummary[]>([]);
  const [query, setQuery] = useState("");
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    withCache("routes", () => api.listPublicRoutes()).then(
      (res) => {
        setRoutes(res.data.items);
        setOffline(res.stale);
        setUpdatedAt(dayTimeLabel(new Date(res.at).toISOString()));
      },
      (e) => setError(formatApiError(e).message),
    );
  }, [api]);

  useEffect(load, [load]);

  const filtered = routes.filter((r) => {
    const q = query.trim().toLowerCase();
    return !q || r.ref.toLowerCase().includes(q) || r.name.toLowerCase().includes(q);
  });

  return (
    <View style={styles.screen}>
      <SheetScreen
        header={<Header title="Tuyến" onBack={() => router.back()} />}
        top={
          <View style={styles.top}>
            <TextInput value={query} onChangeText={setQuery} placeholder="Tìm số tuyến hoặc tên" />
          </View>
        }
      >
        <View style={{ paddingBottom: BOTTOM_BAR_HEIGHT + BOTTOM_BAR_OVERHANG }}>
          <Txt weight="bold" size={17}>Các tuyến</Txt>
          {updatedAt ? (
            <Txt size={12} color={colors.chuPhu}>{offline ? "Đang mất mạng · " : ""}Cập nhật lúc {updatedAt}</Txt>
          ) : null}
          {error ? (
            <>
              <Txt size={13} color={colors.tuChoi}>{error}</Txt>
              <Button label="Thử lại" variant="outline" onPress={load} />
            </>
          ) : null}
          {filtered.map((r) => (
            <Pressable key={r.id} style={styles.item} onPress={() => router.push(`/routes/${r.id}`)} accessibilityRole="button">
              <RouteBadge refCode={r.ref} />
              <View style={styles.flex}>
                <Txt weight="bold" size={15}>{r.name}</Txt>
                <Txt size={13} color={colors.chuPhu}>
                  {r.fare_mode === "STOP_COUNT" ? "Theo số trạm, tối đa " : "Đồng giá "}
                  {formatMoney(r.listed_fare)}
                </Txt>
              </View>
            </Pressable>
          ))}
        </View>
      </SheetScreen>
      {session ? (
        <TabBar active="routes" />
      ) : (
        <View style={styles.bar}>
          <BottomBar
            items={[
              { key: "routes", label: "Tuyến", icon: "pin" },
              { key: "login", label: "Đăng nhập", icon: "user" },
            ]}
            activeKey="routes"
            onSelect={(key) => key === "login" && router.replace("/")}
            bottomInset={insets.bottom}
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  flex: { flex: 1 },
  top: { paddingHorizontal: 14, paddingBottom: 14 },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.duongKe,
  },
  bar: { position: "absolute", left: 0, right: 0, bottom: 0 },
});

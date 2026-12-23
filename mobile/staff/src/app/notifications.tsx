import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import type { PassengerNotification } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { Alert, StatusBadge, Txt } from "@ticketbus/ui-mobile";
import { StaffShell } from "../features/common/StaffShell";
import { useStaffApi } from "../lib/staffApi";
import { formatShortDate, formatStaffError, formatTimeVn } from "../lib/staffLogic";

/** R5/R9: Thông báo nhân viên. */
export default function NotificationsScreen() {
  const { api } = useStaffApi();
  const [items, setItems] = useState<PassengerNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listStaffNotifications();
      setItems(res.items);
    } catch (err) {
      setError(formatStaffError(err));
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  const markRead = async (id: string) => {
    try {
      await api.markStaffNotificationRead(id);
      setItems((cur) => cur.map((x) => (x.id === id ? { ...x, read_at: new Date().toISOString() } : x)));
    } catch {
      // ignore
    }
  };

  return (
    <StaffShell title="Thông báo" showBack>
      <ScrollView contentContainerStyle={styles.body}>
        {error ? <Alert tone="chan" title="Không tải được thông báo" message={error} /> : null}
        {loading ? (
          <ActivityIndicator size="large" color={colors.xanhXeBuyt} />
        ) : items.length === 0 ? (
          <Alert title="Bạn chưa có thông báo nào" />
        ) : (
          items.map((n) => (
            <Pressable key={n.id} style={styles.row} onPress={() => void markRead(n.id)}>
              <View style={{ flex: 1, gap: 3 }}>
                <Txt weight="bold" size={15} color={colors.muc}>
                  {n.title}
                </Txt>
                <Txt size={13} color={colors.chuPhu}>
                  {n.body}
                </Txt>
                <Txt size={12} color={colors.chuPhu}>
                  {formatShortDate(n.created_at)} · {formatTimeVn(n.created_at)}
                </Txt>
              </View>
              {!n.read_at ? <StatusBadge tone="tot" label="Mới" /> : null}
            </Pressable>
          ))
        )}
      </ScrollView>
    </StaffShell>
  );
}

const styles = StyleSheet.create({
  body: { padding: 18, gap: 10, paddingBottom: 24 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.duongKe,
    backgroundColor: colors.trangNga,
  },
});

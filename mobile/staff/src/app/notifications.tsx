import React, { useCallback } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import type { PassengerNotification } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { Alert, Icon, StatusBadge, Txt } from "@ticketbus/ui-mobile";
import { StaffShell } from "../features/common/StaffShell";
import { ListRow, Loading } from "../features/common/parts";
import { useLoad } from "../features/common/useLoad";
import { useStaffApi } from "../lib/staffApi";
import { notificationLook } from "../lib/staffLogic";
import { relativeTime } from "../lib/vnTime";

/** R5/R9: thông báo nhân viên; bấm để đánh dấu đã đọc và mở màn liên quan. */
export default function NotificationsScreen() {
  const router = useRouter();
  const { api } = useStaffApi();
  const load = useCallback(async () => (await api.listStaffNotifications()).items, [api]);
  const { data, setData, error, loading } = useLoad(load);
  const items = data ?? [];

  const open = async (n: PassengerNotification) => {
    if (!n.read_at) {
      try {
        const updated = await api.markStaffNotificationRead(n.id);
        setData(items.map((x) => (x.id === n.id ? updated : x)));
      } catch {
        // chưa đánh dấu được thì vẫn giữ nhãn "Mới", lần sau bấm lại
      }
    }
    const { href } = notificationLook(n.kind, n.title);
    if (href) router.push(href);
  };

  return (
    <StaffShell title="Thông báo" showBack showTabs={false}>
      <ScrollView contentContainerStyle={styles.body}>
        {error ? <Alert tone="chan" title="Không tải được thông báo" message={error} /> : null}
        {loading && !data ? (
          <Loading />
        ) : data && items.length === 0 ? (
          <Alert title="Bạn chưa có thông báo nào" />
        ) : (
          items.map((n) => (
            <ListRow key={n.id} onPress={() => void open(n)}>
              <View style={[styles.iconBox, !n.read_at && styles.iconBoxNew]}>
                <Icon name={notificationLook(n.kind, n.title).icon} size={22} color={n.read_at ? colors.xanhXeBuyt : colors.vangDong} />
              </View>
              <View style={{ flex: 1, gap: 3 }}>
                <Txt weight={n.read_at ? "semibold" : "bold"} size={16} color={colors.muc}>
                  {n.title}
                </Txt>
                <Txt size={14} color={colors.muc}>
                  {n.body}
                </Txt>
                <Txt size={13} color={colors.chuPhu}>
                  {relativeTime(n.created_at)}
                </Txt>
              </View>
              {!n.read_at ? <StatusBadge tone="tot" label="Mới" /> : null}
            </ListRow>
          ))
        )}
      </ScrollView>
    </StaffShell>
  );
}

const styles = StyleSheet.create({
  body: { padding: 18 },
  iconBox: {
    width: 44,
    height: 44,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.khoiNen,
  },
  iconBoxNew: { backgroundColor: colors.xanhDongCo },
});

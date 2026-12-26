import React, { useCallback } from "react";
import { StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import type { PassengerNotification } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { Icon, Txt } from "@ticketbus/ui-mobile";
import { StaffShell } from "../features/common/StaffShell";
import { Card, ListRow, Loading, Message, StaffScroll } from "../features/common/parts";
import { useLoad } from "../features/common/useLoad";
import { useStaffApi } from "../lib/staffApi";
import { notificationLook } from "../lib/staffLogic";
import { relativeTime } from "../lib/vnTime";

/** R5/R9: thông báo nhân viên; bấm để đánh dấu đã đọc và mở màn liên quan. */
export default function NotificationsScreen() {
  const router = useRouter();
  const { api } = useStaffApi();
  const load = useCallback(async () => (await api.listStaffNotifications()).items, [api]);
  const { data, setData, error, loading, reload } = useLoad(load);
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

  const fresh = items.filter((n) => !n.read_at);
  const seen = items.filter((n) => n.read_at);
  const row = (n: PassengerNotification) => (
    <ListRow key={n.id} onPress={() => void open(n)}>
      <View style={[styles.iconBox, !n.read_at && styles.iconBoxNew]}>
        <Icon name={notificationLook(n.kind, n.title).icon} size={22} color={n.read_at ? colors.xanhXeBuyt : colors.vangDong} />
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <Txt weight={n.read_at ? "semibold" : "bold"} size={15}>
          {n.title}
        </Txt>
        <Txt size={14}>{n.body}</Txt>
        <Txt size={13} color={colors.chuPhu}>
          {relativeTime(n.created_at)}
        </Txt>
      </View>
    </ListRow>
  );

  return (
    <StaffShell title="Thông báo" showBack showTabs={false}>
      <StaffScroll>
        {error ? (
          <Message icon="warn" title="Không tải được thông báo" message={error} actionLabel="Thử lại" onAction={() => void reload()} />
        ) : null}
        {loading && !data ? (
          <Loading />
        ) : data && items.length === 0 ? (
          <Message icon="bell" title="Bạn chưa có thông báo nào" message="Ca mới, ca đổi và kết quả đơn nghỉ sẽ hiện ở đây." />
        ) : (
          <>
            {fresh.length > 0 ? <Card title="Mới">{fresh.map(row)}</Card> : null}
            {seen.length > 0 ? <Card title="Đã đọc">{seen.map(row)}</Card> : null}
          </>
        )}
      </StaffScroll>
    </StaffShell>
  );
}

const styles = StyleSheet.create({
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

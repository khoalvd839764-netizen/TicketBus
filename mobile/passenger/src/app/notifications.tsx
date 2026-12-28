import React, { useCallback, useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import type { PassengerNotification } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { Button, Txt, type IconName } from "@ticketbus/ui-mobile";
import { Header, ListRow, MessageView, SheetScreen } from "../features/common/ui";
import { dayTimeLabel } from "../logic/time";
import { formatApiError, usePassengerApi } from "../lib/api";

/** Tiêu đề và nội dung do server viết; app chỉ chọn biểu tượng theo loại. */
const KIND_ICON: Record<string, IconName> = {
  EXIT_REFUNDED: "money",
  EXIT_REJECTED: "warn",
  EXIT_PENDING_EXPIRED: "clock",
  DEBT_RECORDED: "money",
  CARD_HOLD: "nfc",
  CARD_LOCKED: "nfc",
  CHILD_BOARDED: "kid",
  CHILD_EXPIRE: "kid",
  STUDENT_EXPIRE: "ticket",
  CONCESSION_REVIEW: "ticket",
  EKYC_REVIEW: "user",
  FARE_CHANGE: "money",
  ROUTE_CHANGE: "bus",
  FEEDBACK_REPLY: "bus",
};

/** N6 · Thông báo. */
export default function NotificationsRoute() {
  const router = useRouter();
  const { api, session } = usePassengerApi();
  const [items, setItems] = useState<PassengerNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!session) return;
    setError(null);
    api.listPassengerNotifications().then(
      (r) => {
        setItems(r.items);
        setLoading(false);
      },
      (e) => {
        setError(formatApiError(e).message);
        setLoading(false);
      },
    );
  }, [api, session]);

  useEffect(load, [load]);

  const markRead = async (n: PassengerNotification) => {
    try {
      const updated = await api.markNotificationRead(n.id);
      setItems((prev) => prev.map((x) => (x.id === n.id ? updated : x)));
    } catch {
      // Lần sau bấm lại vẫn đánh dấu được
    }
  };

  return (
    <SheetScreen header={<Header title="Thông báo" onBack={() => router.back()} />}>
      {error ? (
        <>
          <Txt color={colors.tuChoi}>{error}</Txt>
          <Button label="Thử lại" variant="outline" onPress={load} />
        </>
      ) : null}
      {items.length === 0 && !error ? (
        loading ? (
          <Txt color={colors.chuPhu}>Đang tải thông báo…</Txt>
        ) : (
          <MessageView
            icon="bell"
            title="Chưa có thông báo"
            message="Tin về chuyến đi, giá vé và phản hồi khiếu nại sẽ hiện ở đây."
          />
        )
      ) : null}
      {items.map((n) => (
        <ListRow
          key={n.id}
          icon={KIND_ICON[n.kind] ?? "bell"}
          title={n.title}
          note={`${n.body} ${dayTimeLabel(n.created_at)}`}
          right={n.read_at ? null : <View style={styles.dot} accessibilityLabel="Chưa đọc" />}
          onPress={
            n.kind === "EKYC_REVIEW"
              ? () => {
                  if (!n.read_at) void markRead(n);
                  router.push("/ekyc");
                }
              : n.read_at
                ? undefined
                : () => void markRead(n)
          }
        />
      ))}
    </SheetScreen>
  );
}

const styles = StyleSheet.create({
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.vangDong },
});

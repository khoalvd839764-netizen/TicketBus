import React, { useMemo } from "react";
import { ActivityIndicator, Pressable, RefreshControl, SectionList, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { PassengerTrip, WalletTransaction } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { Button, RouteBadge, Txt } from "@ticketbus/ui-mobile";
import { describeTrip, describeTx, type Tone } from "../../logic/history";
import { dayTimeLabel, groupByDay } from "../../logic/time";
import { usePassengerApi } from "../../lib/api";
import { ErrorView, IconBox, LoadingView, MessageView } from "../common/ui";
import { useCursorList, type CursorList } from "../common/useCursorList";

const TONES: Record<Tone, string> = {
  normal: colors.muc,
  good: colors.hopLe,
  bad: colors.tuChoi,
  wait: "#7A4F00",
  muted: colors.chuPhu,
};

function PagedList<T extends { id: string }>({
  list,
  sections,
  empty,
  bottomSpace,
  renderItem,
}: {
  list: CursorList<T>;
  sections?: Array<{ title: string; data: T[] }>;
  empty: React.ReactElement;
  bottomSpace: number;
  renderItem: (item: T) => React.ReactElement;
}) {
  const insets = useSafeAreaInsets();
  if (list.loading && list.items.length === 0) return <LoadingView />;
  if (list.error && list.items.length === 0) {
    return <ErrorView message={list.error.message} isOffline={list.error.isOffline} onRetry={list.retry} />;
  }
  return (
    <SectionList
      sections={sections ?? (list.items.length ? [{ title: "", data: list.items }] : [])}
      keyExtractor={(item) => item.id}
      renderItem={({ item }) => renderItem(item)}
      renderSectionHeader={({ section }) =>
        section.title ? (
          <Txt weight="semibold" size={15} color={colors.chuPhu} style={styles.day}>
            {section.title}
          </Txt>
        ) : null
      }
      stickySectionHeadersEnabled={false}
      contentContainerStyle={[styles.content, { paddingBottom: bottomSpace + insets.bottom + 16 }]}
      ListEmptyComponent={empty}
      ListHeaderComponent={
        list.savedAt ? (
          <Txt size={13} color={colors.chuPhu}>Đang mất mạng · cập nhật lúc {dayTimeLabel(new Date(list.savedAt).toISOString())}</Txt>
        ) : null
      }
      onEndReached={list.loadMore}
      onEndReachedThreshold={0.4}
      refreshControl={<RefreshControl refreshing={list.refreshing} onRefresh={list.refresh} colors={[colors.xanhXeBuyt]} />}
      ListFooterComponent={
        list.loadingMore ? (
          <ActivityIndicator color={colors.xanhXeBuyt} style={styles.more} />
        ) : list.error ? (
          <View style={styles.more}>
            <Txt size={14} color={colors.tuChoi} align="center">
              {list.error.message}
            </Txt>
            <Button label="Thử lại" variant="outline" compact onPress={list.retry} />
          </View>
        ) : null
      }
    />
  );
}

/** K4 · Lịch sử ví. */
export function WalletList({ bottomSpace = 0 }: { bottomSpace?: number }) {
  const router = useRouter();
  const { api, session } = usePassengerApi();
  const list = useCursorList<WalletTransaction>((q) => api.listWalletTransactions(q), session ? `wallet_${session.user_id}` : undefined);
  const sections = useMemo(() => groupByDay(list.items, (t) => t.created_at), [list.items]);
  return (
    <PagedList
      list={list}
      sections={sections}
      bottomSpace={bottomSpace}
      empty={
        <MessageView
          title="Chưa có giao dịch"
          message="Tiền nạp và tiền vé sẽ hiện ở đây."
          actionLabel="Nạp tiền"
          onAction={() => router.push("/topup")}
        />
      }
      renderItem={(tx) => {
        const view = describeTx(tx);
        return (
          <View style={[styles.row, styles.txRow]} accessible>
            <IconBox name={view.icon} />
            <View style={styles.mid}>
              <Txt weight="semibold">{view.title}</Txt>
              <Txt size={13} color={colors.chuPhu}>
                {view.note}
              </Txt>
              {view.balanceAfter ? (
                <Txt size={12} color={colors.chuPhu}>
                  {view.balanceAfter}
                </Txt>
              ) : null}
            </View>
            <Txt weight="number" size={22} color={TONES[view.tone]}>
              {view.amount}
            </Txt>
          </View>
        );
      }}
    />
  );
}

/** L1 · Lịch sử chuyến. */
export function TripList({ bottomSpace = 0 }: { bottomSpace?: number }) {
  const router = useRouter();
  const { api, session } = usePassengerApi();
  const list = useCursorList<PassengerTrip>((q) => api.listPassengerTrips(q), session ? `trips_${session.user_id}` : undefined);
  return (
    <PagedList
      list={list}
      bottomSpace={bottomSpace}
      empty={<MessageView icon="bus" title="Chưa có chuyến đi nào" message="Mở mã QR và quét khi lên xe buýt." />}
      renderItem={(trip) => {
        const view = describeTrip(trip);
        return (
          <Pressable style={[styles.row, styles.tripRow]} onPress={() => router.push(`/trips/${trip.id}`)} accessibilityRole="button">
            <RouteBadge refCode={trip.route.ref} style={styles.badge} />
            <View style={styles.mid}>
              <Txt weight="semibold" size={15}>
                {view.title}
              </Txt>
              <Txt size={13} color={colors.chuPhu}>
                {dayTimeLabel(trip.boarded_at)}
              </Txt>
              {view.note ? (
                <Txt size={13} color={TONES[view.tone]}>
                  {view.note}
                </Txt>
              ) : null}
            </View>
            {view.amount === "Chờ tính" ? (
              <Txt weight="semibold" size={14}>
                {view.amount}
              </Txt>
            ) : (
              <Txt weight="number" size={20}>
                {view.amount}
              </Txt>
            )}
          </Pressable>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 22, flexGrow: 1 },
  day: { paddingTop: 16, paddingBottom: 6 },
  row: { flexDirection: "row", gap: 12, borderBottomWidth: 1, borderBottomColor: colors.duongKe },
  txRow: { alignItems: "center", paddingVertical: 12 },
  tripRow: { alignItems: "flex-start", paddingVertical: 12 },
  mid: { flex: 1 },
  badge: { minWidth: 54, minHeight: 36 },
  more: { paddingVertical: 16, gap: 8 },
});

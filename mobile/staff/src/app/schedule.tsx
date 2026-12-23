import React, { useCallback, useEffect } from "react";
import { AppState, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, Icon, Txt } from "@ticketbus/ui-mobile";
import { headerColor, StaffShell } from "../features/common/StaffShell";
import { ListRow, Loading } from "../features/common/parts";
import { useLoad } from "../features/common/useLoad";
import { useNow } from "../features/common/useNow";
import { ShiftHero } from "../features/schedule/ShiftHero";
import { useStaffApi } from "../lib/staffApi";
import { capitalize, placeLabel, roleLabel, shiftLine, shiftStatusBadge, todayView, toneFor, upcomingDays } from "../lib/staffLogic";
import { dayMonth, longDay, vnDate, vnTime } from "../lib/vnTime";

/** R2/R6/R7/R10/R12: ca hôm nay, đổi kiểu theo vai trò của ca. */
export default function ScheduleScreen() {
  const router = useRouter();
  const now = useNow();
  const { api, online, session, weeks, shifts, shiftsUpdatedAt, shiftsLoading, shiftsError, refreshShifts } =
    useStaffApi();

  // Ca có thể vừa bị đổi hoặc giao cho người khác: tải lại khi mở màn và khi quay lại app
  useFocusEffect(
    useCallback(() => {
      void refreshShifts();
    }, [refreshShifts]),
  );
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => state === "active" && void refreshShifts());
    return () => sub.remove();
  }, [refreshShifts]);

  const view = todayView(shifts, now);
  const featured = view.primary ?? view.next;
  const roles = session?.roles ?? [];
  const tone = toneFor(roles, featured?.role);

  const loadUnread = useCallback(async () => {
    const res = await api.listStaffNotifications();
    return res.items.filter((n) => !n.read_at).length;
  }, [api]);
  const unread = useLoad(loadUnread);

  const loaded = Object.keys(weeks);
  // Người làm cả hai vai trò thì ghi rõ vai trò của ca đang xem (R10, R12)
  const twoRoles = roles.includes("CREW") && roles.includes("CASHIER");
  const subtitle = view.primary
    ? `${twoRoles ? "Ca này: " : ""}${roleLabel(view.primary.role, view.primary.duty)}`
    : loaded.length > 0
      ? "Hôm nay không có ca"
      : undefined;

  return (
    <StaffShell
      title={longDay(vnDate(now))}
      subtitle={subtitle}
      tone={tone}
      headerRight={(t) => (
        <Pressable
          hitSlop={10}
          style={styles.bell}
          accessibilityRole="button"
          accessibilityLabel={unread.data ? `Thông báo, ${unread.data} mới` : "Thông báo"}
          onPress={() => router.push("/notifications")}
        >
          <Icon name="bell" size={24} color={headerColor(t)} />
          {unread.data ? <View style={styles.dot} /> : null}
        </Pressable>
      )}
    >
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={
          <RefreshControl
            refreshing={shiftsLoading}
            onRefresh={() => {
              void refreshShifts();
              void unread.reload();
            }}
          />
        }
      >
        {!online ? (
          <Alert
            title="Đang mất mạng, xem lịch đã lưu"
            message={
              shiftsUpdatedAt
                ? `Cập nhật lần cuối lúc ${vnTime(shiftsUpdatedAt)} ngày ${dayMonth(shiftsUpdatedAt)}.`
                : "Chưa có dữ liệu lịch lưu trên máy."
            }
          />
        ) : null}
        {shiftsError ? <Alert tone="chan" title="Không cập nhật được lịch" message={shiftsError} /> : null}

        {view.inactiveToday.map((s) => (
          <Alert
            key={s.id}
            tone="chan"
            title={`Ca hôm nay: ${shiftStatusBadge(s, now).label.toLowerCase()}`}
            message={shiftLine(s)}
          />
        ))}

        {loaded.length === 0 ? (
          shiftsLoading ? (
            <Loading />
          ) : (
            <Alert title="Chưa tải được lịch" />
          )
        ) : (
          <>
            {view.today.map((s) => (
              <ShiftHero key={s.id} shift={s} now={now} />
            ))}
            {view.today.length === 0 ? (
              <>
                <Alert
                  title="Hôm nay bạn không có ca"
                  message={view.next ? "Ca kế tiếp ở bên dưới." : "Chưa thấy ca nào trong tuần này và tuần sau."}
                />
                {view.next ? (
                  <>
                    <Txt weight="bold" size={17} color={colors.muc}>
                      Ca kế tiếp
                    </Txt>
                    <ShiftHero shift={view.next} now={now} />
                  </>
                ) : null}
              </>
            ) : null}

            <Txt weight="bold" size={17} color={colors.muc}>
              Sắp tới
            </Txt>
            <View>
              {upcomingDays(shifts, loaded, now).map((day) => (
                <ListRow key={day.date}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Txt weight="semibold" size={16} color={colors.muc}>
                      {longDay(day.date)}
                    </Txt>
                    <Txt size={14} color={colors.chuPhu}>
                      {day.shifts === null
                        ? "Chưa tải được lịch"
                        : day.shifts.length === 0
                          ? "Nghỉ"
                          : day.shifts
                              .map((s) => `${vnTime(s.start_at)} đến ${vnTime(s.end_at)}, ${placeLabel(s)}`)
                              .map(capitalize)
                              .join("\n")}
                    </Txt>
                  </View>
                </ListRow>
              ))}
            </View>
          </>
        )}

        {view.primary?.role === "CREW" ? (
          <Button
            variant="outline"
            label="Xem chuyến trong ca"
            onPress={() => router.push({ pathname: "/trips", params: { assignment: view.primary!.id } })}
          />
        ) : null}
        <Button variant={view.primary?.role === "CREW" ? "soft" : "outline"} label="Xem lịch cả tuần" onPress={() => router.push("/week")} />
      </ScrollView>
    </StaffShell>
  );
}

const styles = StyleSheet.create({
  body: { padding: 18, gap: 12, paddingBottom: 24 },
  bell: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  dot: { position: "absolute", top: 8, right: 8, width: 10, height: 10, borderRadius: 5, backgroundColor: colors.vangDong },
});

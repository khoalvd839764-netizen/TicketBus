import React, { useCallback, useEffect, useState } from "react";
import { AppState, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { colors } from "@ticketbus/tokens";
import { Alert, Icon, MessageView, StatusBadge, Txt } from "@ticketbus/ui-mobile";
import { headerColor, StaffShell } from "../../features/common/StaffShell";
import { Card, Columns, DateTile, ListRow, Loading, Message, Shortcuts, StaffScroll } from "../../features/common/parts";
import { useLoad } from "../../features/common/useLoad";
import { useNow } from "../../features/common/useNow";
import { ShiftHero } from "../../features/schedule/ShiftHero";
import { useStaffApi } from "../../lib/staffApi";
import { capitalize, placeLabel, roleLabel, shiftLine, shiftStatusBadge, todayView, toneFor, upcomingDays } from "../../lib/staffLogic";
import { dayMonth, longDay, relativeTime, vnDate, vnTime, WEEKDAY_SHORT, weekdayIndex } from "../../lib/vnTime";

/** R2/R6/R7/R10/R12: ca hôm nay, đổi kiểu theo vai trò của ca. */
export default function ScheduleScreen() {
  const router = useRouter();
  const now = useNow();
  const { api, online, session, weeks, shifts, shiftsUpdatedAt, shiftsLoading, shiftsError, refreshShifts } =
    useStaffApi();
  const [refreshing, setRefreshing] = useState(false);

  // Ca có thể vừa bị đổi hoặc giao cho người khác: tải lại ngầm khi mở màn và khi quay lại app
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

  const loadNotes = useCallback(async () => (await api.listStaffNotifications()).items, [api]);
  const notes = useLoad(loadNotes);
  const fresh = (notes.data ?? []).filter((n) => !n.read_at);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([refreshShifts(), notes.reload()]);
    } finally {
      setRefreshing(false);
    }
  }, [notes, refreshShifts]);

  const loaded = Object.keys(weeks);
  // Người làm cả hai vai trò thì ghi rõ vai trò của ca đang xem (R10, R12)
  const twoRoles = roles.includes("CREW") && roles.includes("CASHIER");
  const subtitle = view.primary
    ? `${twoRoles ? "Ca này: " : ""}${roleLabel(view.primary.role, view.primary.duty)}`
    : loaded.length > 0
      ? "Hôm nay không có ca"
      : undefined;
  // Lời chào dùng tên gọi (chữ cuối của họ tên)
  const givenName = session?.full_name?.trim().split(/\s+/).pop();
  const otherToday = view.today.filter((s) => s.id !== view.primary?.id);
  const crewShift = view.primary?.role === "CREW" ? view.primary : null;
  const shortcuts = [
    { label: "Lịch tuần", icon: "cal" as const, onPress: () => router.push("/week") },
    ...(crewShift
      ? [{ label: "Chuyến trong ca", icon: "bus" as const, onPress: () => router.push({ pathname: "/trips", params: { assignment: crewShift.id } }) }]
      : []),
    { label: "Xin nghỉ", icon: "doc" as const, onPress: () => router.replace("/absences") },
    { label: "Báo lỗi", icon: "phone" as const, onPress: () => router.push("/support") },
  ];
  const timeAndPlace = (s: (typeof shifts)[number]) => capitalize(`${vnTime(s.start_at)} đến ${vnTime(s.end_at)}, ${placeLabel(s)}`);

  return (
    <StaffShell
      eyebrow={givenName ? `Chào ${givenName}` : undefined}
      title={longDay(vnDate(now))}
      subtitle={subtitle}
      tone={tone}
      drum={false}
      headerRight={(t) => (
        <Pressable
          style={styles.bell}
          accessibilityRole="button"
          accessibilityLabel={fresh.length ? `Thông báo, ${fresh.length} mới` : "Thông báo"}
          onPress={() => router.push("/notifications")}
        >
          <Icon name="bell" size={24} color={headerColor(t)} />
          {fresh.length ? (
            <View style={styles.count}>
              <Txt weight="bold" size={11} color={colors.muc} leading={1.3} maxFontSizeMultiplier={1.2}>
                {fresh.length > 9 ? "9+" : fresh.length}
              </Txt>
            </View>
          ) : null}
        </Pressable>
      )}
    >
      <StaffScroll
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />}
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
            <Message
              icon={online ? "warn" : "off"}
              title="Chưa tải được lịch"
              actionLabel="Thử lại"
              onAction={() => void refreshShifts()}
            />
          )
        ) : (
          <Columns
            left={
              <>
                {view.primary ? (
                  <ShiftHero shift={view.primary} now={now} />
                ) : (
                  <Card>
                    <MessageView
                      icon="cal"
                      title="Hôm nay bạn không có ca"
                      message={view.next ? "Ca kế tiếp ở bên dưới." : "Chưa thấy ca nào trong tuần này và tuần sau."}
                    />
                  </Card>
                )}
                {!view.primary && view.next ? <ShiftHero shift={view.next} now={now} /> : null}
                <Shortcuts items={shortcuts} tone={tone} />
              </>
            }
            right={
              <>
                {otherToday.length > 0 ? (
                  <Card title="Ca khác hôm nay">
                    {otherToday.map((s) => {
                      const status = shiftStatusBadge(s, now);
                      return (
                        <ListRow
                          key={s.id}
                          onPress={
                            s.role === "CREW"
                              ? () => router.push({ pathname: "/trips", params: { assignment: s.id } })
                              : undefined
                          }
                        >
                          <View style={{ flex: 1, gap: 2 }}>
                            <Txt weight="semibold" size={15}>
                              {timeAndPlace(s)}
                            </Txt>
                            <Txt size={13} color={colors.chuPhu}>
                              {roleLabel(s.role, s.duty)}
                            </Txt>
                          </View>
                          <StatusBadge tone={status.tone} label={status.label} />
                        </ListRow>
                      );
                    })}
                  </Card>
                ) : null}

                {fresh.length > 0 ? (
                  <Card title="Thông báo mới" actionLabel="Xem tất cả" onAction={() => router.push("/notifications")}>
                    {fresh.slice(0, 2).map((n) => (
                      <ListRow key={n.id} onPress={() => router.push("/notifications")}>
                        <View style={{ flex: 1, gap: 2 }}>
                          <Txt weight="semibold" size={15} numberOfLines={2}>
                            {n.title}
                          </Txt>
                          <Txt size={13} color={colors.chuPhu}>
                            {relativeTime(n.created_at)}
                          </Txt>
                        </View>
                        <Icon name="chev" size={18} color={colors.chuPhu} />
                      </ListRow>
                    ))}
                  </Card>
                ) : null}

                <Card title="Sắp tới" actionLabel="Cả tuần" onAction={() => router.push("/week")}>
                  {upcomingDays(shifts, loaded, now).map((day) => (
                    <ListRow key={day.date}>
                      <DateTile
                        top={WEEKDAY_SHORT[weekdayIndex(day.date)]}
                        value={String(Number(day.date.slice(8)))}
                        off={!day.shifts?.length}
                      />
                      <View style={{ flex: 1, gap: 2 }}>
                        {day.shifts === null || day.shifts.length === 0 ? (
                          <Txt weight="semibold" size={15} color={colors.chuPhu}>
                            {day.shifts === null ? "Chưa tải được lịch" : "Nghỉ"}
                          </Txt>
                        ) : (
                          day.shifts.map((s) => (
                            <Txt key={s.id} weight="semibold" size={15}>
                              {timeAndPlace(s)}
                            </Txt>
                          ))
                        )}
                      </View>
                    </ListRow>
                  ))}
                </Card>
              </>
            }
          />
        )}
      </StaffScroll>
    </StaffShell>
  );
}

const styles = StyleSheet.create({
  bell: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  count: {
    position: "absolute",
    top: 4,
    right: 2,
    minWidth: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    backgroundColor: colors.vangDong,
    alignItems: "center",
  },
});

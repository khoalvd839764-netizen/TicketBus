import React, { useEffect, useState } from "react";
import { RefreshControl, StyleSheet, View } from "react-native";
import { colors } from "@ticketbus/tokens";
import { Alert, StatusBadge, Txt } from "@ticketbus/ui-mobile";
import { StaffShell } from "../features/common/StaffShell";
import { Card, DateTile, ListRow, Loading, Message, Pager, StaffScroll } from "../features/common/parts";
import { useNow } from "../features/common/useNow";
import { useStaffApi } from "../lib/staffApi";
import { capitalize, dutyLabel, isWorkingShift, placeLabel, shiftStatusBadge, toneFor } from "../lib/staffLogic";
import { addDays, dayMonth, vnDate, vnTime, WEEKDAY_SHORT, weekStartOf, weekTitle } from "../lib/vnTime";

/** R3/R8/R11: lịch cả tuần, xem được tuần trước và tuần sau. */
export default function WeekScreen() {
  const now = useNow();
  const { online, session, weeks, shiftsLoading, shiftsError, loadWeek } = useStaffApi();
  const today = vnDate(now);
  const [weekStart, setWeekStart] = useState(() => weekStartOf(vnDate()));

  useEffect(() => {
    void loadWeek(weekStart);
  }, [loadWeek, weekStart]);

  const cache = weeks[weekStart];
  const items = cache?.items ?? [];
  const mixed = items.some((s) => s.role === "CASHIER") && items.some((s) => s.role === "CREW");
  // Tuần có cả hai vai trò giữ kiểu tối, phân biệt bằng nhãn (R11)
  const tone = mixed ? "dark" : toneFor(session?.roles ?? [], items[0]?.role);

  return (
    <StaffShell
      title="Lịch tuần"
      subtitle={cache ? `${weekTitle(weekStart)}, ${items.filter(isWorkingShift).length} ca` : weekTitle(weekStart)}
      tone={tone}
      showBack
    >
      <StaffScroll
        refreshControl={<RefreshControl refreshing={shiftsLoading} onRefresh={() => void loadWeek(weekStart)} />}
      >
        <Card>
          <Pager
            label={weekStart === weekStartOf(today) ? "Tuần này" : weekTitle(weekStart)}
            onPrev={() => setWeekStart(addDays(weekStart, -7))}
            onNext={() => setWeekStart(addDays(weekStart, 7))}
          />
        </Card>
        {!online && cache ? (
          <Alert title="Đang mất mạng, xem lịch đã lưu" message={`Cập nhật lúc ${vnTime(cache.updatedAt)} ngày ${dayMonth(cache.updatedAt)}.`} />
        ) : null}
        {shiftsError ? <Alert tone="chan" title="Không cập nhật được lịch" message={shiftsError} /> : null}

        {!cache ? (
          shiftsLoading ? (
            <Loading />
          ) : (
            <Message icon="off" title="Chưa tải được lịch tuần này" message="Kết nối mạng rồi kéo xuống để tải lại." />
          )
        ) : (
          <Card>
            {WEEKDAY_SHORT.map((label, i) => {
              const date = addDays(weekStart, i);
              const isToday = date === today;
              const ofDay = items.filter((s) => s.work_date === date);
              return (
                <ListRow key={date} first={i === 0}>
                  <DateTile top={label} value={String(Number(date.slice(8)))} off={!ofDay.some(isWorkingShift)} />
                  <View style={{ flex: 1, gap: 8 }}>
                    {ofDay.length === 0 ? (
                      <Txt weight="semibold" size={15} color={colors.chuPhu}>
                        {isToday ? "Hôm nay: nghỉ" : "Nghỉ"}
                      </Txt>
                    ) : (
                      ofDay.map((s) => {
                        const status = shiftStatusBadge(s, now);
                        const done = isWorkingShift(s) && status.label === "Đã xong";
                        const detail = [
                          capitalize(placeLabel(s)),
                          mixed && s.role === "CREW" ? dutyLabel(s.duty) : null,
                          done ? "đã xong" : isToday ? "hôm nay" : null,
                        ]
                          .filter(Boolean)
                          .join(", ");
                        return (
                          <View key={s.id} style={styles.shift}>
                            <View style={{ flex: 1, gap: 2 }}>
                              <Txt weight={isToday ? "bold" : "semibold"} size={16}>
                                {vnTime(s.start_at)} đến {vnTime(s.end_at)}
                              </Txt>
                              <Txt size={14} color={isToday ? colors.xanhXeBuyt : colors.chuPhu}>
                                {detail}
                              </Txt>
                            </View>
                            <View style={styles.badges}>
                              {!isWorkingShift(s) || s.status === "DRAFT" ? (
                                <StatusBadge tone={status.tone} label={status.label} />
                              ) : null}
                              {s.is_new ? <StatusBadge tone="cho" label="Mới" /> : null}
                              {mixed ? (
                                <StatusBadge
                                  tone={s.role === "CASHIER" ? "tot" : "trungTinh"}
                                  label={s.role === "CASHIER" ? "Thu ngân" : "Trên xe"}
                                />
                              ) : null}
                            </View>
                          </View>
                        );
                      })
                    )}
                  </View>
                </ListRow>
              );
            })}
          </Card>
        )}
      </StaffScroll>
    </StaffShell>
  );
}

const styles = StyleSheet.create({
  shift: { flexDirection: "row", alignItems: "center", gap: 8 },
  badges: { gap: 4, alignItems: "flex-end" },
});

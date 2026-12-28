import React, { useCallback, useState } from "react";
import { RefreshControl, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { colors } from "@ticketbus/tokens";
import { Alert, StatusBadge, Txt } from "@ticketbus/ui-mobile";
import { StaffShell } from "../features/common/StaffShell";
import { Card, ListRow, Loading, Message, Note, StaffScroll } from "../features/common/parts";
import { useLoad } from "../features/common/useLoad";
import { useStaffApi } from "../lib/staffApi";
import { placeLabel, excludedHandoverRows, tripRows } from "../lib/staffLogic";
import { dayMonth, monthOf, monthTitle, vnDate } from "../lib/vnTime";

/** R4: các chuyến của một ca, so với lịch dự kiến. Không có ca cụ thể thì xem cả tháng. */
export default function TripsScreen() {
  const { assignment } = useLocalSearchParams<{ assignment?: string }>();
  const { api, shifts } = useStaffApi();
  const shift = shifts.find((s) => s.id === assignment);
  const month = monthOf(shift?.work_date ?? vnDate());

  const load = useCallback(async () => {
    const [trips, me] = await Promise.all([api.listStaffTrips(month), api.getStaffMe()]);
    return { trips, openShift: me.open_shift };
  }, [api, month]);
  const { data, error, loading, reload } = useLoad(load);
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await reload();
    } finally {
      setRefreshing(false);
    }
  }, [reload]);

  const rows = data ? tripRows(data.trips.items, data.trips.planned_not_run, assignment) : [];
  const excludedRows = data ? excludedHandoverRows(data.trips.excluded_handover_trips, assignment) : [];
  const pending = data?.trips.sync_pending_assignments.some((id) => !assignment || id === assignment);
  const companions = shift?.companions.map((c) => c.full_name).filter(Boolean).join(", ");

  return (
    <StaffShell
      title={shift ? `Ca ${dayMonth(shift.work_date)}, ${placeLabel(shift)}` : "Các chuyến trong tháng"}
      subtitle={
        shift
          ? [shift.vehicle_plate ? `Xe ${shift.vehicle_plate}` : null, companions ? `cùng ${companions}` : null]
              .filter(Boolean)
              .join(", ")
          : monthTitle(month)
      }
      showBack
      showTabs={false}
    >
      <StaffScroll refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />}>
        {error ? <Message icon="warn" title="Không tải được chuyến" message={error} /> : null}
        {pending ? (
          <Alert title="Đang chờ đồng bộ" message="Máy soát vé chưa gửi hết dữ liệu, có chuyến chưa hiện." />
        ) : null}
        {loading && !data ? (
          <Loading />
        ) : data && rows.length === 0 && excludedRows.length === 0 ? (
          <Message icon="bus" title="Chưa có chuyến nào" message="Chuyến hiện ở đây sau khi máy soát vé gửi dữ liệu." />
        ) : rows.length > 0 || excludedRows.length > 0 ? (
          <>
            {(() => {
              const doneOrRunning = rows.filter((r) => !r.isPlanned);
              const planned = rows.filter((r) => r.isPlanned);
              const renderGroup = (title: string, items: typeof rows) =>
                items.length === 0 ? null : (
                  <Card title={title}>
                    {items.map((t, i) => (
                      <ListRow key={t.key} first={i === 0}>
                        <View style={{ minWidth: 92 }}>
                          <Txt weight="number" size={22} color={t.running ? colors.xanhXeBuyt : colors.muc}>
                            {t.endTime ? `${t.time}–${t.endTime}` : t.time}
                          </Txt>
                        </View>
                        <View style={{ flex: 1, gap: 2 }}>
                          <Txt weight={t.running ? "bold" : "regular"} size={16}>
                            {t.direction === "OUT" ? "Chiều đi" : "Chiều về"}
                            {!assignment && t.routeRef ? ` · Tuyến ${t.routeRef}` : ""}
                          </Txt>
                          {!assignment ? (
                            <Txt size={13} color={colors.chuPhu}>
                              Ngày {dayMonth(t.workDate)}
                              {t.vehiclePlate ? ` · Xe ${t.vehiclePlate}` : ""}
                            </Txt>
                          ) : null}
                          {t.note ? (
                            <Txt size={12} color={colors.chuPhu}>
                              {t.note}
                            </Txt>
                          ) : null}
                        </View>
                        {t.badge ? <StatusBadge tone={t.badge.tone} label={t.badge.label} /> : null}
                      </ListRow>
                    ))}
                  </Card>
                );
              return (
                <>
                  {renderGroup("Chuyến đã / đang chạy", doneOrRunning)}
                  {renderGroup("Chuyến theo kế hoạch", planned)}
                  {renderGroup("Không tính công (đổi người giữa chừng)", excludedRows)}
                </>
              );
            })()}
          </>
        ) : null}
        {data?.openShift ? <Note text="Ca đang chạy nên không xin nghỉ trên app được. Có việc gấp thì gọi điều hành." /> : null}
      </StaffScroll>
    </StaffShell>
  );
}

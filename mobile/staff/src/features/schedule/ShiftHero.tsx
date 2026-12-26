import React from "react";
import { StyleSheet, View } from "react-native";
import type { StaffScheduleItem } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { GlassPanel, RouteBadge, StatusBadge, Txt } from "@ticketbus/ui-mobile";
import { countdownText, dutyLabel, formatHours, placeLabel, capitalize, shiftHours, shiftStatusBadge } from "../../lib/staffLogic";
import { vnDate, vnTime, longDay } from "../../lib/vnTime";

function rowsOf(s: StaffScheduleItem): Array<[string, string]> {
  if (s.role === "CASHIER") {
    return [
      ...(s.counter_device_name ? ([["Máy quầy", s.counter_device_name]] as Array<[string, string]>) : []),
      ...(s.handover_from ? ([["Nhận ca từ", s.handover_from]] as Array<[string, string]>) : []),
      ["Bàn giao cho", s.handover_to ?? "Quản lý đơn vị"],
    ];
  }
  const rows: Array<[string, string]> = [];
  if (s.vehicle_plate) rows.push(["Xe", s.vehicle_plate]);
  rows.push(["Nhiệm vụ", capitalize(dutyLabel(s.duty))]);
  if (s.companions.length > 0) {
    rows.push(["Đi cùng", s.companions.map((c) => `${c.full_name ?? "Chưa rõ"}, ${dutyLabel(c.duty)}`).join("; ")]);
  }
  const holder = s.pos_holder ? "Bạn giữ" : s.pos_holder_name;
  if (holder) rows.push(["Giữ máy POS", holder]);
  return rows;
}

/** Thẻ ca (R2, R6, R7, R10, R12). Ca không phải hôm nay thì ghi rõ ngày. */
export function ShiftHero({ shift, now }: { shift: StaffScheduleItem; now: number }) {
  const isToday = shift.work_date === vnDate(now);
  const start = Date.parse(shift.start_at);
  const end = Date.parse(shift.end_at);
  // Phần ca đã qua, chỉ vẽ khi đang trong ca
  const passed = shift.status !== "DONE" && now >= start && now < end ? (now - start) / (end - start) : null;
  const status = shiftStatusBadge(shift, now);
  const routeRef = shift.role === "CREW" ? shift.route_ref : null;
  const summary = routeRef
    ? shift.planned_trips_count > 0
      ? `${shift.planned_trips_count} chuyến dự kiến`
      : `Tuyến ${routeRef}`
    : capitalize(`${placeLabel(shift)}, ${formatHours(shiftHours(shift))}`);
  return (
    <GlassPanel drum style={styles.hero} radius={48}>
      <View style={styles.head}>
        <Txt weight="semibold" size={14} color={colors.vangDong} style={{ flex: 1 }}>
          {isToday ? countdownText(shift, now) : longDay(shift.work_date)}
        </Txt>
        {passed === null ? <StatusBadge tone={status.tone} label={status.label} /> : null}
      </View>
      <Txt
        weight="number"
        size={44}
        color={colors.trangNga}
        leading={1.15}
        numberOfLines={1}
        adjustsFontSizeToFit
        maxFontSizeMultiplier={1.2}
      >
        {vnTime(shift.start_at)} đến {vnTime(shift.end_at)}
      </Txt>
      {passed === null ? null : (
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${passed * 100}%` }]} />
        </View>
      )}
      <View style={styles.head}>
        {routeRef ? <RouteBadge refCode={routeRef} large style={styles.badge} /> : null}
        <Txt weight="semibold" size={17} color={colors.trangNga} style={{ flex: 1 }}>
          {summary}
        </Txt>
      </View>
      {rowsOf(shift).map(([label, value]) => (
        <View key={label} style={styles.row}>
          <Txt size={15} color={colors.trangNga}>
            {label}
          </Txt>
          <Txt weight="semibold" size={15} color={colors.trangNga} align="right" style={{ flex: 1 }}>
            {value}
          </Txt>
        </View>
      ))}
    </GlassPanel>
  );
}

const styles = StyleSheet.create({
  hero: { padding: 22, gap: 8 },
  head: { flexDirection: "row", alignItems: "center", gap: 12 },
  badge: { borderWidth: 1, borderColor: colors.vangDong },
  track: { height: 6, borderRadius: 3, backgroundColor: "rgba(255,253,247,0.28)" },
  fill: { height: 6, borderRadius: 3, backgroundColor: colors.vangDong },
  row: { flexDirection: "row", gap: 12 },
});

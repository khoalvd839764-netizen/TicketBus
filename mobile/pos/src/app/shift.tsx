import React, { useCallback, useEffect, useState } from "react";
import { Alert as Dialog, Pressable, StyleSheet, View } from "react-native";
import { Redirect, useFocusEffect } from "expo-router";
import type { ShiftAssignment } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, GlassPanel, Icon, SessionCard, Txt } from "@ticketbus/ui-mobile";
import { DevTools } from "../features/common/DevTools";
import { DrumMessage, Sheet, Shell, TextLink, useLock } from "../features/common/ui";
import { errorCode, formatPosError, usePosApi } from "../lib/api";
import { plannedTrips } from "../features/trip/schedule";
import { formatTime } from "../lib/format";
import { getShiftTiming } from "../lib/shiftTiming";

function DataRow({ label, value }: { label: string; value: "Xong" | string }) {
  const done = value === "Xong";
  return (
    <View style={styles.row}>
      <Txt size={15} style={styles.flex}>
        {label}
      </Txt>
      {done ? <Icon name="check" size={18} color={colors.hopLe} /> : null}
      <Txt weight="semibold" size={15} color={done ? colors.hopLe : colors.chuPhu}>
        {value}
      </Txt>
    </View>
  );
}

/** A2 xác nhận ca được phân, A4 chưa được phân ca. */
export default function ShiftRoute() {
  const { api, mode, session, device, shift, log, ref, queue, loadRef, openShift, refreshCurrentShift, signOut } = usePosApi();
  const [items, setItems] = useState<ShiftAssignment[] | null>(null);
  const [chosen, setChosen] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [loading, load] = useLock();
  const [opening, run] = useLock();

  const reload = useCallback(
    () =>
      load(async () => {
        setError(null);
        try {
          await refreshCurrentShift();
          const res = await api.listPosShiftAssignments();
          setItems(res.items);
          // Ca đang diễn ra hoặc ca kế tiếp
          setChosen(Math.max(0, res.items.findIndex((a) => Date.parse(a.end_at) > Date.now())));
        } catch (err) {
          setError(formatPosError(err));
        }
      }),
    [api, load, refreshCurrentShift],
  );
  useFocusEffect(
    useCallback(() => {
      if (session) void reload();
    }, [session?.user_id]),
  );

  const current = items?.[chosen] ?? null;
  useEffect(() => {
    if (current) void loadRef(current);
  }, [current?.id]);

  if (!session) return null;
  if (shift) return <Redirect href={log?.trip ? "/scan" : "/trip-start"} />;

  const waiting = queue.pending + queue.otherPending;
  const confirmSignOut = () => {
    if (!waiting) return void signOut();
    Dialog.alert("Còn lượt chưa gửi", `Còn ${waiting} lượt chưa gửi lên máy chủ. Lượt được giữ trên máy, đăng nhập lại đúng tài khoản đã quét để gửi.`, [
      { text: "Ở lại", style: "cancel" },
      { text: "Đăng xuất", style: "destructive", onPress: () => void signOut() },
    ]);
  };

  if (!current) {
    const empty = items !== null && !error;
    return (
      <View style={styles.flex}>
        <Shell
          title={empty ? "Chưa có ca" : "Ca của bạn hôm nay"}
          aside={
            empty ? (
              <DrumMessage title="Bạn chưa được phân ca hôm nay" message="Liên hệ Quản lý đơn vị để được phân ca, rồi bấm Tải lại." />
            ) : (
              <DrumMessage title={error ? "Không tải được ca" : "Đang tải ca hôm nay"} message={error ?? "Chờ trong giây lát."} />
            )
          }
          footer={
            <>
              <Button variant="onDark" label="Đăng xuất" onPress={confirmSignOut} />
              <Button variant="accent" label="Tải lại" loading={loading} onPress={() => void reload()} />
            </>
          }
        />
        <DevTools scope="shift" />
      </View>
    );
  }

  const data = ref.data?.assignmentId === current.id ? ref.data : null;
  const state = (ok: boolean, missing = "Chưa có") => (ok ? "Xong" : ref.status === "loading" ? "Đang tải" : missing);
  const hasSchedule = !!data && plannedTrips(mode, current, data).length > 0;
  const refReady = !!data && hasSchedule && !!data.policy && !!data.blacklist;
  const timing = getShiftTiming(current.start_at, current.end_at, Date.now(), refReady);
  const count = current.planned_trip_count;
  const doOpen = () =>
    run(async () => {
      setError(null);
      try {
        await openShift(current);
      } catch (err) {
        if (errorCode(err) === "SHIFT_ALREADY_OPEN") await refreshCurrentShift().catch(() => {});
        else Dialog.alert("Chưa mở được ca", formatPosError(err));
      }
    });
  const open = () => {
    if (!timing.reasons.length) return void doOpen();
    Dialog.alert("Xác nhận mở ca", timing.reasons.join("\n"), [
      { text: "Hủy", style: "cancel" },
      { text: "Vẫn mở ca", onPress: () => void doOpen() },
    ]);
  };
  const next = items && items.length > 1 ? items[(chosen + 1) % items.length] : null;

  const panel = (
    <GlassPanel drum style={styles.panel}>
      <Txt size={15} color={colors.trangNga}>
        Tuyến
      </Txt>
      <Txt weight="number" size={76} color={colors.vangDong} maxFontSizeMultiplier={1.1}>
        {current.route.ref}
      </Txt>
      <Txt weight="bold" size={17} color={colors.trangNga}>
        Xe {current.vehicle_plate}
      </Txt>
      <Txt size={15} color={colors.trangNga}>
        {formatTime(current.start_at)} đến {formatTime(current.end_at)}
        {count ? `, ${count} chuyến` : ""}
      </Txt>
      {timing.statusText ? (
        <Txt weight="semibold" size={14} color={colors.vangDong}>
          {timing.statusText}
        </Txt>
      ) : null}
      <Txt size={13} color={colors.trangNga}>
        {current.fare_mode === "STOP_COUNT" ? "Tính giá theo số trạm" : "Đồng giá cả tuyến"}
      </Txt>
      {current.fare_mode === "STOP_COUNT" ? (
        <Txt size={13} color={current.has_exit_reader ? colors.trangNga : colors.vangDong}>
          {current.has_exit_reader ? "Xe có đầu đọc cửa ra" : "Xe chưa có đầu đọc cửa ra, thẻ NFC không được hoàn chênh"}
        </Txt>
      ) : null}
    </GlassPanel>
  );

  return (
    <View style={styles.flex}>
      <Shell title="Ca của bạn hôm nay" aside={panel} footerOnSheet footer={<Button label="Mở ca" loading={opening} onPress={open} />}>
        <Sheet style={styles.sheet}>
          <SessionCard
            userName={session.full_name ?? session.phone_masked}
            unitLine={device ? `Nhân viên xe, ${device.company_name}` : "Nhân viên xe"}
            deviceName={device ? `Máy ${device.name}` : null}
          />
          {next ? (
            <Pressable
              onPress={() => setChosen((chosen + 1) % items!.length)}
              accessibilityRole="button"
              accessibilityLabel={`Xem ca ${formatTime(next.start_at)}, tuyến ${next.route.ref}`}
              style={styles.other}
            >
              <Txt weight="semibold" size={14} color={colors.xanhXeBuyt}>
                Hôm nay còn ca {formatTime(next.start_at)}, tuyến {next.route.ref}. Chạm để xem.
              </Txt>
            </Pressable>
          ) : null}
          <Txt weight="bold" size={16}>
            Dữ liệu để chạy khi mất mạng
          </Txt>
          <View>
            <DataRow label="Trạm và lịch chuyến" value={state(!!data && hasSchedule, data ? "Chưa có lịch" : "Chưa có")} />
            <DataRow label="Giá vé lẻ, mốc tuổi" value={state(!!data?.policy, data ? "Chưa có mốc tuổi" : "Chưa có")} />
            <DataRow label="Danh sách chặn" value={state(!!data?.blacklist)} />
          </View>
          {ref.status === "error" ? (
            <>
              <Alert tone="chan" title="Chưa tải được dữ liệu" message={ref.error ?? undefined} />
              <Button compact variant="outline" label="Thử tải lại" onPress={() => void loadRef(current)} />
            </>
          ) : null}
          {error ? <Alert tone="chan" title="Lỗi" message={error} /> : null}
          <TextLink label="Đăng xuất" color={colors.chuPhu} onPress={confirmSignOut} />
        </Sheet>
      </Shell>
      <DevTools scope="shift" />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  panel: { marginHorizontal: 14, paddingHorizontal: 30, paddingVertical: 24, gap: 3, minHeight: 270, justifyContent: "flex-end" },
  sheet: { marginTop: 14 },
  row: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 45, borderBottomWidth: 1.5, borderBottomColor: colors.duongKe },
  other: {
    minHeight: 48,
    justifyContent: "center",
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: colors.xanhXeBuyt,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
});

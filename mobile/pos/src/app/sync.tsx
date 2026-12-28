import React, { useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, Txt } from "@ticketbus/ui-mobile";
import { BigCount } from "../features/common/BigCount";
import { Shell, useLock } from "../features/common/ui";
import { formatPosError, usePosApi } from "../lib/api";
import { formatTimeOrDate } from "../lib/format";

/** B6: hàng đợi chờ gửi. */
const BLACKLIST_STALE_MS = 24 * 3600_000;

export default function SyncRoute() {
  const router = useRouter();
  const { session, shift, queue, offline, ref, loadRef, flush } = usePosApi();
  const [busy, run] = useLock();
  const most = useRef(0);
  const [sendError, setSendError] = useState<string | null>(null);
  most.current = queue.pending ? Math.max(most.current, queue.pending) : 0;
  if (!session) return null;

  const blAgeMs = ref.data?.loadedAt ? Date.now() - ref.data.loadedAt : null;
  const blStale = blAgeMs !== null && blAgeMs > BLACKLIST_STALE_MS;

  // Gửi lỗi vẫn thử tải danh sách chặn (lỗi tải nằm ở ref.error)
  const syncAll = async () => {
    setSendError(null);
    try {
      const res = await flush();
      if (!res.ok && res.error) setSendError(formatPosError(res.error));
    } catch (err) {
      setSendError(formatPosError(err));
    }
    if (shift) await loadRef(shift.assignment);
  };

  const rows: Array<[string, string]> = [
    ["Gửi gần nhất", queue.lastSentAt ? formatTimeOrDate(queue.lastSentAt) : "Chưa gửi lượt nào"],
    [
      "Danh sách chặn",
      ref.data?.blacklist
        ? `Cập nhật ${formatTimeOrDate(ref.data.loadedAt)}${blStale ? " (Quá 24 giờ — cần cập nhật!)" : ""}`
        : "Chưa có (cần đồng bộ)",
    ],
    ["Trạm, giá vé lẻ", ref.data ? "Tải lúc mở ca" : "Chưa tải được"],
    ["Chờ lâu nhất", queue.oldestAt ? `${Math.floor((Date.now() - queue.oldestAt) / 60_000)} phút` : "Không có"],
  ];
  if (queue.rejected) rows.push(["Máy chủ không nhận", `${queue.rejected} lượt`]);
  if (queue.otherPending) rows.push(["Của tài khoản khác", `${queue.otherPending} lượt`]);

  return (
    <Shell
      title="Đồng bộ"
      onBack={() => router.back()}
      aside={<BigCount count={queue.pending} progress={most.current ? 1 - queue.pending / most.current : 1} />}
      footer={<Button variant="accent" label="Đồng bộ ngay" loading={busy} onPress={() => void run(syncAll)} />}
    >
      {sendError ? <Alert tone="chan" title="Chưa gửi được lượt" message={sendError} /> : null}
      {ref.error ? <Alert tone="chan" title="Chưa tải được danh sách chặn" message={ref.error} /> : null}
      {blStale ? (
        <Txt weight="bold" color={colors.vangDong} align="center" style={styles.note}>
          Cảnh báo: Danh sách chặn cục bộ đã cũ hơn 24 giờ. Hãy bấm "Đồng bộ ngay" khi có mạng.
        </Txt>
      ) : null}
      <Txt color={colors.trangNga} align="center" style={styles.note}>
        {offline ? "Đang mất mạng. Lượt được giữ trên máy." : "Máy tự gửi khi có mạng, không cần chờ kết ca."}
      </Txt>
      <View style={styles.rows}>
        {rows.map(([label, value]) => (
          <View key={label} style={styles.row}>
            <Txt size={15} color={colors.trangNga} style={styles.flex}>
              {label}
            </Txt>
            <Txt weight="bold" size={15} color={colors.trangNga}>
              {value}
            </Txt>
          </View>
        ))}
      </View>
    </Shell>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  note: { paddingHorizontal: 24, paddingVertical: 16 },
  rows: { paddingHorizontal: 24, gap: 14, paddingBottom: 8 },
  row: { flexDirection: "row", gap: 12 },
});

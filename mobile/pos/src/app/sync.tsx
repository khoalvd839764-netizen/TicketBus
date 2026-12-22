import React, { useRef } from "react";
import { StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { colors } from "@ticketbus/tokens";
import { Button, Txt } from "@ticketbus/ui-mobile";
import { BigCount } from "../features/common/BigCount";
import { Shell, useLock } from "../features/common/ui";
import { usePosApi } from "../lib/api";
import { formatTime } from "../lib/format";

/** B6: hàng đợi chờ gửi. */
export default function SyncRoute() {
  const router = useRouter();
  const { session, queue, offline, ref, flush } = usePosApi();
  const [busy, run] = useLock();
  const most = useRef(0);
  most.current = queue.pending ? Math.max(most.current, queue.pending) : 0;
  if (!session) return null;

  const rows: Array<[string, string]> = [
    ["Gửi gần nhất", queue.lastSentAt ? formatTime(queue.lastSentAt) : "Chưa gửi lượt nào"],
    ["Danh sách chặn", ref.data?.blacklist ? `Cập nhật ${formatTime(ref.data.loadedAt)}` : "Chưa có"],
    ["Trạm, giá vé lẻ", ref.data ? "Tải lúc mở ca" : "Chưa tải được"],
    ["Chờ lâu nhất", queue.oldestAt ? `${Math.floor((Date.now() - queue.oldestAt) / 60_000)} phút` : "Không có"],
  ];
  if (queue.rejected) rows.push(["Máy chủ không nhận", `${queue.rejected} lượt`]);
  if (queue.otherPending) rows.push(["Của tài khoản khác", `${queue.otherPending} lượt`]);

  return (
    <Shell
      title="Đồng bộ"
      onBack={() => router.back()}
      footer={<Button variant="accent" label="Gửi lại ngay" loading={busy} onPress={() => void run(flush)} />}
    >
      <BigCount count={queue.pending} progress={most.current ? 1 - queue.pending / most.current : 1} />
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

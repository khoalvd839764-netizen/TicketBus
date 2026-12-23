import { colors } from "@ticketbus/tokens";
import React, { useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { evaluateOfflineExitTap, type OfflineExitEvent } from "../lib/exitReader";

export default function ExitReaderScreen() {
  const [online, setOnline] = useState(true);
  const [vehiclePlate] = useState("51B-150.01");
  const [routeLabel] = useState("Tuyến 150 · Chợ Lớn – Ngã ba Tân Vạn");
  const [stopSeq, setStopSeq] = useState(7);
  const [queue, setQueue] = useState<OfflineExitEvent[]>([]);
  const [statusColor, setStatusColor] = useState<"IDLE" | "GREEN" | "YELLOW" | "GRAY">("IDLE");
  const [message, setMessage] = useState("Đưa thẻ NFC hoặc mã QR vào giữa khung để xác nhận xuống xe");
  const recentExitsRef = useRef<Map<string, number>>(new Map());

  function simulateTap(kind: "NFC" | "QR" | "UNKNOWN") {
    const evt: OfflineExitEvent = {
      event_id: `evt-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
      method: kind === "QR" ? "QR" : "NFC",
      card_uid: kind === "UNKNOWN" ? null : `${kind}-DEMO-01`,
      stop_seq: stopSeq,
      scanned_at: new Date().toISOString(),
    };
    if (kind === "UNKNOWN") {
      setStatusColor("GRAY");
      setMessage("Không tìm thấy lượt lên · không hoàn chênh");
      return;
    }
    if (!online) {
      const res = evaluateOfflineExitTap(evt, recentExitsRef.current, Date.now());
      setStatusColor(res.response.result);
      setMessage(res.response.message);
      if (res.queued) setQueue((q) => [...q, evt]);
      return;
    }
    setStatusColor("GREEN");
    setMessage(`Đã ghi nhận xuống · Trạm ${stopSeq} · Hoàn chênh tính theo lộ trình`);
  }

  const bg =
    statusColor === "GREEN"
      ? colors.hopLe
      : statusColor === "YELLOW"
        ? colors.daQuet
        : statusColor === "GRAY"
          ? colors.matMang
          : colors.xanhDongCo;

  return (
    <View style={[styles.root, { backgroundColor: bg }]}>
      <View style={styles.header}>
        <Text style={styles.title}>Đầu đọc cửa ra · {vehiclePlate}</Text>
        <Text style={styles.sub}>{routeLabel}</Text>
      </View>

      <View style={styles.center}>
        <Text style={styles.prompt}>{message}</Text>
        <Text style={styles.hint}>Trạm hiện tại: {stopSeq} · Hàng đợi offline: {queue.length}</Text>
      </View>

      <View style={styles.controls}>
        <Pressable style={styles.btn} onPress={() => simulateTap("NFC")}>
          <Text style={styles.btnText}>Chạm thẻ NFC</Text>
        </Pressable>
        <Pressable style={styles.btn} onPress={() => simulateTap("QR")}>
          <Text style={styles.btnText}>Quét mã QR</Text>
        </Pressable>
        <Pressable style={styles.btn} onPress={() => simulateTap("UNKNOWN")}>
          <Text style={styles.btnText}>Không có lượt lên</Text>
        </Pressable>
        <Pressable style={styles.btn} onPress={() => setStopSeq((s) => s + 1)}>
          <Text style={styles.btnText}>Trạm kế (+1)</Text>
        </Pressable>
        <Pressable
          style={styles.btn}
          onPress={() => {
            setOnline((v) => {
              const next = !v;
              if (next && queue.length > 0) {
                setMessage(`Đã đồng bộ ${queue.length} lượt xuống lên server.`);
                setQueue([]);
              }
              return next;
            });
          }}
        >
          <Text style={styles.btnText}>{online ? "Mạng: Online" : "Mạng: Offline (bật để sync)"}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, padding: 24, justifyContent: "space-between" },
  header: { gap: 4 },
  title: { fontSize: 22, fontWeight: "700", color: colors.trangNga },
  sub: { fontSize: 14, color: colors.duongKe },
  center: { alignItems: "center", gap: 12 },
  prompt: { fontSize: 24, fontWeight: "700", color: colors.trangNga, textAlign: "center" },
  hint: { fontSize: 15, color: colors.trangNga, opacity: 0.9 },
  controls: { flexDirection: "row", flexWrap: "wrap", gap: 10, justifyContent: "center" },
  btn: {
    backgroundColor: colors.trangNga,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 12,
  },
  btnText: { color: colors.muc, fontSize: 14, fontWeight: "700" },
});

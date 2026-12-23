import { alerts, badges, colors } from "@ticketbus/tokens";
import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import {
  canWithdrawAbsence,
  formatVnd,
  roleLabel,
  type StaffShiftRole,
} from "../lib/staffLogic";

type Tab = "shifts" | "payroll" | "absences" | "support";

export default function StaffHomeScreen() {
  const [role, setRole] = useState<StaffShiftRole>("CREW");
  const [tab, setTab] = useState<Tab>("shifts");
  const [absenceKind, setAbsenceKind] = useState<"ANNUAL" | "SICK" | "PERSONAL">("SICK");
  const [absenceReason, setAbsenceReason] = useState("");
  const [absences, setAbsences] = useState([
    { id: "a1", range: "26/12 – 27/12", kind: "SICK", status: "PENDING", urgent: true },
  ]);
  const [ticketDesc, setTicketDesc] = useState("");
  const [tickets, setTickets] = useState([
    { id: "t1", desc: "Máy in biên lai kẹt giấy", status: "RESOLVED", resolution: "Đã vệ sinh đầu in" },
  ]);
  const [notice, setNotice] = useState<string | null>(null);

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <Text style={styles.brand}>TicketBus Nhân viên</Text>
        <Text style={styles.sub}>Vai trò ca hiện tại: {roleLabel(role, role === "CREW" ? "ATTENDANT" : null)}</Text>
        <View style={styles.roleSwitch}>
          <Pressable
            style={[styles.roleChip, role === "CREW" && styles.roleChipActive]}
            onPress={() => setRole("CREW")}
          >
            <Text style={styles.roleChipText}>Nhân viên xe</Text>
          </Pressable>
          <Pressable
            style={[styles.roleChip, role === "CASHIER" && styles.roleChipActive]}
            onPress={() => setRole("CASHIER")}
          >
            <Text style={styles.roleChipText}>Thu ngân</Text>
          </Pressable>
        </View>
      </View>

      <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
        {notice ? (
          <View style={styles.banner}>
            <Text style={styles.bannerText}>{notice}</Text>
          </View>
        ) : null}

        {tab === "shifts" ? (
          <View style={styles.card}>
            <Text style={styles.h1}>Lịch ca tuần này</Text>
            <View style={styles.item}>
              <Text style={styles.itemTitle}>
                {role === "CREW" ? "Tuyến 150 · Xe 51B-150.01" : "Quầy chính bến Chợ Lớn"}
              </Text>
              <Text style={styles.itemSub}>23/12/2026 · 05:30 – 13:30 · {roleLabel(role, "ATTENDANT")}</Text>
              <Text style={styles.muted}>Không có chức năng soát vé, bán vé hay thu tiền trên app này.</Text>
            </View>
          </View>
        ) : null}

        {tab === "payroll" ? (
          <View style={styles.card}>
            <Text style={styles.h1}>Chuyến & lương tạm tính</Text>
            <View style={styles.warnBox}>
              <Text style={styles.warnText}>Tạm tính, số chính thức theo bảng lương của đơn vị.</Text>
            </View>
            <View style={styles.item}>
              <Text style={styles.itemTitle}>
                {role === "CREW" ? "6 chuyến × 55.000đ" : "8 giờ × 45.000đ"}
              </Text>
              <Text style={styles.money}>
                {formatVnd(role === "CREW" ? 330_000 : 360_000)}
              </Text>
              <Text style={styles.muted}>Đơn giá áp theo ngày hiệu lực của từng ca.</Text>
            </View>
          </View>
        ) : null}

        {tab === "absences" ? (
          <View style={styles.card}>
            <Text style={styles.h1}>Đơn xin nghỉ</Text>
            <View style={styles.row}>
              {(["ANNUAL", "SICK", "PERSONAL"] as const).map((k) => (
                <Pressable
                  key={k}
                  style={[styles.chip, absenceKind === k && styles.chipActive]}
                  onPress={() => setAbsenceKind(k)}
                >
                  <Text style={styles.chipText}>
                    {k === "ANNUAL" ? "Phép" : k === "SICK" ? "Ốm" : "Việc riêng"}
                  </Text>
                </Pressable>
              ))}
            </View>
            <TextInput
              style={styles.input}
              value={absenceReason}
              onChangeText={setAbsenceReason}
              placeholder="Nhập lý do xin nghỉ"
            />
            <Pressable
              style={styles.primaryBtn}
              onPress={() => {
                if (!absenceReason.trim()) {
                  setNotice("Vui lòng nhập lý do xin nghỉ.");
                  return;
                }
                setAbsences((prev) => [
                  {
                    id: `a-${Date.now()}`,
                    range: "28/12",
                    kind: absenceKind,
                    status: "PENDING",
                    urgent: absenceKind === "SICK",
                  },
                  ...prev,
                ]);
                setAbsenceReason("");
                setNotice("Đã gửi đơn xin nghỉ cho Quản lý đơn vị.");
              }}
            >
              <Text style={styles.primaryBtnText}>Gửi đơn xin nghỉ</Text>
            </Pressable>

            {absences.map((a) => (
              <View key={a.id} style={styles.item}>
                <Text style={styles.itemTitle}>
                  {a.range} · {a.status} {a.urgent ? "(Gấp)" : ""}
                </Text>
                {canWithdrawAbsence(a.status) ? (
                  <Pressable
                    style={styles.linkBtn}
                    onPress={() => {
                      setAbsences((prev) =>
                        prev.map((x) => (x.id === a.id ? { ...x, status: "CANCELLED" } : x)),
                      );
                      setNotice("Đã rút đơn xin nghỉ.");
                    }}
                  >
                    <Text style={styles.linkText}>Rút đơn</Text>
                  </Pressable>
                ) : null}
              </View>
            ))}
          </View>
        ) : null}

        {tab === "support" ? (
          <View style={styles.card}>
            <Text style={styles.h1}>Báo lỗi hỗ trợ IT</Text>
            <TextInput
              style={styles.input}
              value={ticketDesc}
              onChangeText={setTicketDesc}
              placeholder="Mô tả lỗi thiết bị hoặc ca làm"
            />
            <Pressable
              style={styles.primaryBtn}
              onPress={() => {
                if (!ticketDesc.trim()) {
                  setNotice("Vui lòng mô tả lỗi.");
                  return;
                }
                setTickets((prev) => [
                  { id: `t-${Date.now()}`, desc: ticketDesc.trim(), status: "OPEN", resolution: "" },
                  ...prev,
                ]);
                setTicketDesc("");
                setNotice("Đã gửi yêu cầu hỗ trợ tới IT đơn vị.");
              }}
            >
              <Text style={styles.primaryBtnText}>Gửi yêu cầu</Text>
            </Pressable>
            {tickets.map((t) => (
              <View key={t.id} style={styles.item}>
                <Text style={styles.itemTitle}>{t.desc}</Text>
                <Text style={styles.itemSub}>
                  {t.status} {t.resolution ? `· ${t.resolution}` : ""}
                </Text>
                {t.status === "RESOLVED" ? (
                  <Pressable
                    style={styles.linkBtn}
                    onPress={() => {
                      setTickets((prev) =>
                        prev.map((x) => (x.id === t.id ? { ...x, status: "OPEN" } : x)),
                      );
                      setNotice("Đã mở lại yêu cầu hỗ trợ (trong hạn 24 giờ).");
                    }}
                  >
                    <Text style={styles.linkText}>Mở lại yêu cầu</Text>
                  </Pressable>
                ) : null}
              </View>
            ))}
          </View>
        ) : null}
      </ScrollView>

      <View style={styles.tabBar}>
        {([
          ["shifts", "Lịch ca"],
          ["payroll", "Lương"],
          ["absences", "Xin nghỉ"],
          ["support", "Hỗ trợ"],
        ] as Array<[Tab, string]>).map(([key, label]) => (
          <Pressable key={key} style={styles.tabItem} onPress={() => { setTab(key); setNotice(null); }}>
            <Text style={[styles.tabText, tab === key && styles.tabTextActive]}>{label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.trangNga },
  header: { backgroundColor: colors.xanhDongCo, paddingTop: 44, paddingBottom: 16, paddingHorizontal: 20, gap: 6 },
  brand: { fontSize: 20, fontWeight: "700", color: colors.trangNga },
  sub: { fontSize: 13, color: colors.duongKe },
  roleSwitch: { flexDirection: "row", gap: 8, marginTop: 6 },
  roleChip: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: 16, borderWidth: 1, borderColor: colors.duongKe },
  roleChipActive: { backgroundColor: colors.xanhXeBuyt, borderColor: colors.vangDong },
  roleChipText: { color: colors.trangNga, fontSize: 12, fontWeight: "600" },
  body: { flex: 1 },
  bodyContent: { padding: 16, gap: 14 },
  card: { backgroundColor: colors.trangNga, borderRadius: 16, padding: 16, gap: 12, borderWidth: 1, borderColor: colors.duongKe },
  h1: { fontSize: 18, fontWeight: "700", color: colors.muc },
  item: { backgroundColor: colors.khoiNen, borderRadius: 12, padding: 12, gap: 4 },
  itemTitle: { fontSize: 15, fontWeight: "700", color: colors.muc },
  itemSub: { fontSize: 13, color: colors.chuPhu },
  muted: { fontSize: 12, color: colors.chuPhu },
  money: { fontSize: 22, fontWeight: "700", color: colors.xanhXeBuyt },
  warnBox: { backgroundColor: alerts.nhac.bg, padding: 10, borderRadius: 10 },
  warnText: { color: alerts.nhac.fg, fontSize: 13, fontWeight: "600" },
  banner: { backgroundColor: badges.tot.bg, padding: 12, borderRadius: 10 },
  bannerText: { color: badges.tot.fg, fontSize: 13, fontWeight: "600" },
  row: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  chip: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 18, backgroundColor: colors.khoiNen },
  chipActive: { backgroundColor: colors.vangDong },
  chipText: { fontSize: 13, color: colors.muc, fontWeight: "600" },
  input: { borderWidth: 1, borderColor: colors.duongKe, borderRadius: 10, padding: 12, fontSize: 14 },
  primaryBtn: { backgroundColor: colors.xanhXeBuyt, paddingVertical: 12, borderRadius: 12, alignItems: "center" },
  primaryBtnText: { color: colors.trangNga, fontWeight: "700", fontSize: 14 },
  linkBtn: { marginTop: 4 },
  linkText: { color: colors.tuChoi, fontWeight: "700", fontSize: 13 },
  tabBar: { flexDirection: "row", borderTopWidth: 1, borderColor: colors.duongKe, backgroundColor: colors.trangNga, paddingBottom: 12 },
  tabItem: { flex: 1, paddingVertical: 12, alignItems: "center" },
  tabText: { fontSize: 13, color: colors.chuPhu, fontWeight: "600" },
  tabTextActive: { color: colors.xanhXeBuyt, fontWeight: "700" },
});

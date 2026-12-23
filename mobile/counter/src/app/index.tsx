import type { CounterLookupReason } from "@ticketbus/api-client";
import { alerts, badges, colors } from "@ticketbus/tokens";
import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import {
  calculateCardReturnPayout,
  formatVnd,
  isMoneyActionEnabled,
  LOOKUP_REASON_LABELS,
} from "../lib/counterLogic";

type Tab = "lookup" | "topup" | "cards" | "return" | "handover" | "shift";

const REASONS: CounterLookupReason[] = [
  "TOPUP",
  "CARD_ISSUE_REPLACE",
  "REPORT_LOST",
  "CARD_RETURN",
  "CONCESSION",
  "COMPLAINT",
];

export default function CounterHomeScreen() {
  const [loggedIn, setLoggedIn] = useState(true);
  const [online, setOnline] = useState(true);
  const [shiftOpen, setShiftOpen] = useState(true);
  const [shiftCash, setShiftCash] = useState(350_000);
  const [openingCashInput, setOpeningCashInput] = useState("100000");
  const [tab, setTab] = useState<Tab>("lookup");
  const [reason, setReason] = useState<CounterLookupReason>("TOPUP");
  const [phoneOrUid, setPhoneOrUid] = useState("NFC-DEMO-01");
  const [customerFound, setCustomerFound] = useState(false);
  const [customerBalance, setCustomerBalance] = useState(280_000);
  const [customerDebt] = useState(0);
  const [topupAmount, setTopupAmount] = useState("50000");
  const [cardDamaged, setCardDamaged] = useState(false);
  const [consent, setConsent] = useState(false);
  const [replaceReason, setReplaceReason] = useState("");
  const [countedCash, setCountedCash] = useState("");
  const [handoverDone, setHandoverDone] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const moneyEnabled = isMoneyActionEnabled(online, shiftOpen);
  const returnPreview = calculateCardReturnPayout({
    depositAmount: 20_000,
    walletBalance: customerBalance,
    debtBalance: customerDebt,
    cardDamaged,
    shiftCash,
    refundLimit: 200_000,
  });

  if (!loggedIn) {
    return (
      <View style={styles.loginShell}>
        <View style={styles.loginCard}>
          <Text style={styles.brand}>TicketBus Quầy vé</Text>
          <Text style={styles.subtitle}>Đăng nhập thu ngân (CASHIER) trên máy quầy đã duyệt</Text>
          <Pressable style={styles.primaryBtn} onPress={() => setLoggedIn(true)}>
            <Text style={styles.primaryBtnText}>Vào ca quầy (U1–U3)</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      {/* Thanh bên trái cố định cho tablet ngang 1024x768 */}
      <View style={styles.sidebar}>
        <Text style={styles.brand}>TicketBus Quầy</Text>
        <Text style={styles.sideSub}>QUAY-A1 · {shiftOpen ? "Ca đang mở" : "Chưa mở ca"}</Text>
        <Text style={styles.cashBox}>Quỹ ca: {formatVnd(shiftCash)}</Text>

        {([
          ["lookup", "Tra cứu & lý do (V4)"],
          ["topup", "Nạp tiền mặt (V2)"],
          ["cards", "Phát / Đổi / Mất (W1–W4)"],
          ["return", "Trả thẻ (W5)"],
          ["handover", "Nhận bàn giao (X1–X3)"],
          ["shift", "Quản lý ca (U3–U6)"],
        ] as Array<[Tab, string]>).map(([key, label]) => (
          <Pressable
            key={key}
            style={[styles.navBtn, tab === key && styles.navBtnActive]}
            onPress={() => {
              setTab(key);
              setMessage(null);
            }}
          >
            <Text style={[styles.navText, tab === key && styles.navTextActive]}>{label}</Text>
          </Pressable>
        ))}

        <View style={styles.sidebarFooter}>
          <Pressable style={styles.toggleBtn} onPress={() => setOnline((v) => !v)}>
            <Text style={styles.toggleBtnText}>{online ? "Mạng: Online" : "Mạng: Offline"}</Text>
          </Pressable>
          <Pressable style={styles.toggleBtn} onPress={() => setLoggedIn(false)}>
            <Text style={styles.toggleBtnText}>Đăng xuất</Text>
          </Pressable>
        </View>
      </View>

      {/* Khu vực nội dung chính */}
      <ScrollView style={styles.main} contentContainerStyle={styles.mainContent}>
        {!online ? (
          <View style={styles.offlineBanner}>
            <Text style={styles.offlineText}>
              Mất kết nối mạng — mọi thao tác liên quan tới tiền đã bị khóa.
            </Text>
          </View>
        ) : null}

        {message ? (
          <View style={styles.infoBanner}>
            <Text style={styles.infoText}>{message}</Text>
          </View>
        ) : null}

        {tab === "lookup" ? (
          <View style={styles.card}>
            <Text style={styles.h1}>Chọn lý do phục vụ trước khi tra cứu</Text>
            <View style={styles.chipRow}>
              {REASONS.map((r) => (
                <Pressable
                  key={r}
                  style={[styles.chip, reason === r && styles.chipActive]}
                  onPress={() => setReason(r)}
                >
                  <Text style={[styles.chipText, reason === r && styles.chipTextActive]}>
                    {LOOKUP_REASON_LABELS[r]}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Text style={styles.label}>Mã thẻ NFC / Số điện thoại / Mã khiếu nại</Text>
            <TextInput
              style={styles.input}
              value={phoneOrUid}
              onChangeText={setPhoneOrUid}
              placeholder="Chạm thẻ NFC hoặc nhập số điện thoại"
            />
            <View style={styles.row}>
              <Pressable
                style={styles.secondaryBtn}
                onPress={() => {
                  setPhoneOrUid("NFC-DEMO-01");
                  setMessage("Đã giả lập chạm thẻ NFC: NFC-DEMO-01");
                }}
              >
                <Text style={styles.secondaryBtnText}>Giả lập chạm NFC</Text>
              </Pressable>
              <Pressable
                style={styles.primaryBtn}
                onPress={() => {
                  setCustomerFound(true);
                  setMessage(`Đã ghi nhật ký tra cứu với lý do: ${LOOKUP_REASON_LABELS[reason]}`);
                }}
              >
                <Text style={styles.primaryBtnText}>Tra cứu khách</Text>
              </Pressable>
            </View>
            {customerFound ? (
              <View style={styles.resultBox}>
                <Text style={styles.resultTitle}>Khách: T. Bảo · Số dư: {formatVnd(customerBalance)}</Text>
                <Text style={styles.body}>Nợ: {formatVnd(customerDebt)} · Thẻ: ACTIVE (cọc 20.000đ)</Text>
                {reason === "COMPLAINT" ? (
                  <Text style={styles.body}>
                    20 lượt gần nhất: Tuyến 150 · 15.000đ (MAX_BAND) — có thể gửi khiếu nại hộ.
                  </Text>
                ) : (
                  <Text style={styles.muted}>Lịch sử chuyến chỉ hiển thị khi lý do là Khiếu nại.</Text>
                )}
              </View>
            ) : null}
          </View>
        ) : null}

        {tab === "topup" ? (
          <View style={styles.card}>
            <Text style={styles.h1}>Nạp tiền mặt tại quầy</Text>
            <Text style={styles.body}>Số dư hiện tại: {formatVnd(customerBalance)} · Tối thiểu nạp: 10.000đ</Text>
            <View style={styles.chipRow}>
              {[15_000, 50_000, 100_000, 200_000].map((amt) => (
                <Pressable key={amt} style={styles.chip} onPress={() => setTopupAmount(String(amt))}>
                  <Text style={styles.chipText}>{formatVnd(amt)}</Text>
                </Pressable>
              ))}
            </View>
            <TextInput
              style={styles.input}
              keyboardType="numeric"
              value={topupAmount}
              onChangeText={setTopupAmount}
            />
            <Pressable
              disabled={!moneyEnabled}
              style={[styles.primaryBtn, !moneyEnabled && styles.btnDisabled]}
              onPress={() => {
                const amt = Number(topupAmount || 0);
                if (amt < 10_000) {
                  setMessage("Số tiền nạp tối thiểu là 10.000đ.");
                  return;
                }
                setCustomerBalance((b) => b + amt);
                setShiftCash((c) => c + amt);
                setMessage(`Đã nạp ${formatVnd(amt)} (gắn Idempotency-Key & shift_id).`);
              }}
            >
              <Text style={styles.primaryBtnText}>Xác nhận thu tiền mặt</Text>
            </Pressable>
          </View>
        ) : null}

        {tab === "cards" ? (
          <View style={styles.card}>
            <Text style={styles.h1}>Phát thẻ / Báo mất / Đổi thẻ lỗi</Text>
            <Text style={styles.label}>Ghi chú đổi thẻ lỗi (bắt buộc nếu miễn cọc)</Text>
            <TextInput
              style={styles.input}
              value={replaceReason}
              onChangeText={setReplaceReason}
              placeholder="Ví dụ: chip không đọc được, không nứt gãy"
            />
            <View style={styles.row}>
              <Pressable
                disabled={!moneyEnabled}
                style={[styles.primaryBtn, !moneyEnabled && styles.btnDisabled]}
                onPress={() => {
                  setShiftCash((c) => c + 20_000);
                  setMessage("Đã phát thẻ mới, thu cọc 20.000đ (CARD_DEPOSIT).");
                }}
              >
                <Text style={styles.primaryBtnText}>Phát thẻ mới (20k)</Text>
              </Pressable>
              <Pressable
                disabled={!moneyEnabled}
                style={[styles.secondaryBtn, !moneyEnabled && styles.btnDisabled]}
                onPress={() => {
                  if (!replaceReason.trim()) {
                    setMessage("Bắt buộc nhập ghi chú lỗi thẻ.");
                    return;
                  }
                  setMessage("Đã đổi thẻ lỗi miễn phí (0 bút toán tiền, thẻ cũ vào blacklist REPLACED, có audit log).");
                }}
              >
                <Text style={styles.secondaryBtnText}>Đổi thẻ lỗi (0đ)</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {tab === "return" ? (
          <View style={styles.card}>
            <Text style={styles.h1}>Trả thẻ & hoàn tiền (W5)</Text>
            <Text style={styles.body}>
              Số dư ví: {formatVnd(customerBalance)} · Cọc: {cardDamaged ? "0đ (thẻ hỏng)" : "20.000đ"} · Hạn mức chi: 200.000đ
            </Text>
            <Pressable style={styles.chip} onPress={() => setCardDamaged((v) => !v)}>
              <Text style={styles.chipText}>{cardDamaged ? "☑ Thẻ hỏng do khách (không hoàn cọc)" : "☐ Thẻ còn nguyên vẹn"}</Text>
            </Pressable>
            <View style={styles.resultBox}>
              <Text style={styles.resultTitle}>Chi tiền mặt: {formatVnd(returnPreview.totalPaidOut)}</Text>
              <Text style={styles.body}>
                Hoàn cọc: {formatVnd(returnPreview.depositRefunded)} · Hoàn số dư: {formatVnd(returnPreview.balanceRefunded)}
              </Text>
              <Text style={styles.body}>
                Phần giữ nguyên trong ví: {formatVnd(returnPreview.keptInWallet)}
              </Text>
              {!returnPreview.allowed ? (
                <Text style={styles.offlineText}>{returnPreview.blockedReason}</Text>
              ) : null}
            </View>
            <Pressable style={styles.chip} onPress={() => setConsent((v) => !v)}>
              <Text style={styles.chipText}>
                {consent ? "☑ Khách hàng đã đồng ý số chi và phần giữ trong ví" : "☐ Khách hàng đồng ý phương án hoàn tiền"}
              </Text>
            </Pressable>
            <Pressable
              disabled={!moneyEnabled || !returnPreview.allowed || !consent}
              style={[styles.primaryBtn, (!moneyEnabled || !returnPreview.allowed || !consent) && styles.btnDisabled]}
              onPress={() => {
                setShiftCash((c) => Math.max(0, c - returnPreview.totalPaidOut));
                setCustomerBalance(returnPreview.keptInWallet);
                setConsent(false);
                setMessage(`Đã trả thẻ: chi ${formatVnd(returnPreview.totalPaidOut)}, còn ${formatVnd(returnPreview.keptInWallet)} trong ví.`);
              }}
            >
              <Text style={styles.primaryBtnText}>Xác nhận trả thẻ</Text>
            </Pressable>
          </View>
        ) : null}

        {tab === "handover" ? (
          <View style={styles.card}>
            <Text style={styles.h1}>Nhận bàn giao tiền ca (X1–X3)</Text>
            <Text style={styles.muted}>
              Hệ thống ẩn số tiền phải nộp và số vé lẻ cho tới khi bạn nhập số thực đếm.
            </Text>
            <View style={styles.resultBox}>
              <Text style={styles.resultTitle}>Ca CA-DEMO01 · Tuyến 150 · Xe 51B-150.01</Text>
              <Text style={styles.body}>Người nộp: Nguyễn Minh Quân</Text>
            </View>
            <Text style={styles.label}>Số tiền mặt thực đếm (đồng)</Text>
            <TextInput
              style={styles.input}
              keyboardType="numeric"
              value={countedCash}
              onChangeText={setCountedCash}
              placeholder="Nhập số tiền đếm được"
            />
            <Pressable
              disabled={!moneyEnabled}
              style={[styles.primaryBtn, !moneyEnabled && styles.btnDisabled]}
              onPress={() => {
                const n = Number(countedCash || 0);
                setShiftCash((c) => c + n);
                setHandoverDone(
                  n === 70_000
                    ? "Khớp tiền (RECONCILED). Đã cộng vào quỹ ca quầy."
                    : `Lệch ${formatVnd(n - 70_000)} (DISCREPANCY). Quản lý đơn vị sẽ xử lý.`,
                );
              }}
            >
              <Text style={styles.primaryBtnText}>Xác nhận số tiền đã đếm</Text>
            </Pressable>
            {handoverDone ? <Text style={styles.resultTitle}>{handoverDone}</Text> : null}
          </View>
        ) : null}

        {tab === "shift" ? (
          <View style={styles.card}>
            <Text style={styles.h1}>Quản lý ca quầy (U3–U6)</Text>
            {shiftOpen ? (
              <Pressable
                style={styles.secondaryBtn}
                onPress={() => {
                  setShiftOpen(false);
                  setMessage("Đã kết ca. Phiếu bàn giao KHÔNG in số tiền phải nộp.");
                }}
              >
                <Text style={styles.secondaryBtnText}>Kết ca & in phiếu bàn giao</Text>
              </Pressable>
            ) : (
              <View>
                <Text style={styles.label}>Tiền lẻ đầu ca</Text>
                <TextInput
                  style={styles.input}
                  keyboardType="numeric"
                  value={openingCashInput}
                  onChangeText={setOpeningCashInput}
                />
                <Pressable
                  disabled={!online}
                  style={[styles.primaryBtn, !online && styles.btnDisabled]}
                  onPress={() => {
                    const n = Number(openingCashInput || 0);
                    setShiftCash(n);
                    setShiftOpen(true);
                    setMessage(`Đã mở ca quầy với tiền đầu ca ${formatVnd(n)}.`);
                  }}
                >
                  <Text style={styles.primaryBtnText}>Mở ca quầy mới</Text>
                </Pressable>
              </View>
            )}
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, flexDirection: "row", backgroundColor: colors.trangNga },
  loginShell: { flex: 1, backgroundColor: colors.xanhDongCo, alignItems: "center", justifyContent: "center" },
  loginCard: { width: 420, backgroundColor: colors.trangNga, borderRadius: 20, padding: 28, gap: 16 },
  sidebar: { width: 250, backgroundColor: colors.xanhDongCo, padding: 20, gap: 10 },
  brand: { fontSize: 22, fontWeight: "700", color: colors.trangNga },
  sideSub: { fontSize: 13, color: colors.duongKe },
  subtitle: { fontSize: 14, color: colors.chuPhu },
  cashBox: { fontSize: 16, fontWeight: "700", color: colors.vangDong, marginBottom: 8 },
  navBtn: { paddingVertical: 12, paddingHorizontal: 14, borderRadius: 12 },
  navBtnActive: { backgroundColor: colors.xanhXeBuyt },
  navText: { fontSize: 14, color: colors.trangNga, fontWeight: "600" },
  navTextActive: { color: colors.trangNga },
  sidebarFooter: { marginTop: "auto", gap: 8 },
  toggleBtn: { paddingVertical: 10, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: colors.duongKe },
  toggleBtnText: { color: colors.trangNga, fontSize: 13, textAlign: "center" },
  main: { flex: 1 },
  mainContent: { padding: 28, gap: 16 },
  card: { backgroundColor: colors.trangNga, borderRadius: 16, padding: 24, gap: 14, borderWidth: 1, borderColor: colors.duongKe },
  h1: { fontSize: 22, fontWeight: "700", color: colors.muc },
  label: { fontSize: 14, fontWeight: "600", color: colors.muc },
  body: { fontSize: 15, color: colors.muc },
  muted: { fontSize: 13, color: colors.chuPhu },
  input: { borderWidth: 1, borderColor: colors.duongKe, borderRadius: 10, padding: 12, fontSize: 16, backgroundColor: colors.trangNga },
  row: { flexDirection: "row", gap: 12, flexWrap: "wrap" },
  chipRow: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  chip: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 20, borderWidth: 1, borderColor: colors.duongKe, backgroundColor: colors.khoiNen },
  chipActive: { backgroundColor: colors.xanhXeBuyt, borderColor: colors.xanhXeBuyt },
  chipText: { fontSize: 14, color: colors.muc },
  chipTextActive: { color: colors.trangNga, fontWeight: "700" },
  primaryBtn: { backgroundColor: colors.xanhXeBuyt, paddingVertical: 14, paddingHorizontal: 22, borderRadius: 12, alignItems: "center" },
  primaryBtnText: { color: colors.trangNga, fontSize: 15, fontWeight: "700" },
  secondaryBtn: { backgroundColor: colors.trangNga, paddingVertical: 14, paddingHorizontal: 22, borderRadius: 12, borderWidth: 1, borderColor: colors.xanhXeBuyt, alignItems: "center" },
  secondaryBtnText: { color: colors.xanhXeBuyt, fontSize: 15, fontWeight: "700" },
  btnDisabled: { opacity: 0.4 },
  resultBox: { backgroundColor: colors.khoiNen, borderRadius: 12, padding: 16, gap: 6 },
  resultTitle: { fontSize: 16, fontWeight: "700", color: colors.muc },
  offlineBanner: { backgroundColor: alerts.chan.bg, padding: 14, borderRadius: 12 },
  offlineText: { color: alerts.chan.fg, fontWeight: "700", fontSize: 14 },
  infoBanner: { backgroundColor: badges.tot.bg, padding: 14, borderRadius: 12 },
  infoText: { color: badges.tot.fg, fontWeight: "600", fontSize: 14 },
});

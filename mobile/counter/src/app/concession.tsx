import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Redirect, useRouter } from "expo-router";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, GlassPanel, Icon, TextInput, Txt } from "@ticketbus/ui-mobile";
import { CounterShell } from "../features/common/CounterShell";
import { useCounterApi } from "../lib/counterApi";
import { formatCounterError, maskPhone } from "../lib/counterLogic";

/** X1 (Hồ sơ HSSV) & X2 (Ưu đãi người cao tuổi). */
export default function ConcessionScreen() {
  const router = useRouter();
  const { api, online, shift, activeCustomer } = useCounterApi();

  const [tab, setTab] = useState<"student" | "elderly">("student");
  const [school, setSchool] = useState("");
  const [schoolYear, setSchoolYear] = useState("2026-2027");
  const [docBase64, setDocBase64] = useState("");
  const [cccdRaw, setCccdRaw] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);

  if (!shift) return <Redirect href="/open-shift" />;
  if (!activeCustomer) {
    return (
      <CounterShell
        title="Hồ sơ ưu đãi"
        subtitle="Vui lòng tra cứu khách hàng trước khi nộp hồ sơ ưu đãi"
        footer={<Button label="Chọn khách hàng" onPress={() => router.replace("/home")} />}
      >
        <Alert title="Chưa chọn khách hàng" message="Quay lại mục Khách hàng, chọn lý do Hồ sơ ưu đãi để tra cứu." />
      </CounterShell>
    );
  }

  const submitStudent = async () => {
    if (!school.trim() || !schoolYear.trim()) {
      setError("Nhập tên trường và năm học (vd 2026-2027).");
      return;
    }
    if (!docBase64.trim()) {
      setError("Chưa có ảnh giấy tờ HSSV (base64 JPEG/PNG).");
      return;
    }
    setBusy(true);
    setError(null);
    setDoneMsg(null);
    try {
      const res = await api.submitCounterConcession({
        user_id: activeCustomer.user_id,
        school: school.trim(),
        school_year: schoolYear.trim(),
        document_base64: docBase64.trim(),
      });
      setDoneMsg(`Đã gửi hồ sơ HSSV (mã ${res.id.slice(0, 8)}) lên Trung tâm duyệt.`);
    } catch (err) {
      setError(formatCounterError(err));
    } finally {
      setBusy(false);
    }
  };

  const submitElderly = async () => {
    if (!cccdRaw.trim()) {
      setError("Nhập hoặc quét chuỗi QR trên CCCD gốc của khách.");
      return;
    }
    setBusy(true);
    setError(null);
    setDoneMsg(null);
    try {
      const res = await api.verifyCounterElderlyCccd({
        user_id: activeCustomer.user_id,
        cccd_qr_raw: cccdRaw.trim(),
      });
      setDoneMsg(`Đã gắn ưu đãi người cao tuổi (${res.age} tuổi).`);
    } catch (err) {
      setError(formatCounterError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <CounterShell
      title={tab === "student" ? "Hồ sơ HSSV" : "Ưu đãi cao tuổi"}
      subtitle={`Khách ${activeCustomer.short_name}, ${maskPhone(activeCustomer.phone)}`}
      footer={
        <>
          <View style={{ flex: 1 }}>
            <Button variant="outline" label="Đổi khách" onPress={() => router.replace("/home")} />
          </View>
          <View style={{ flex: 1.6 }}>
            <Button
              label={tab === "student" ? "Gửi Trung tâm duyệt" : "Gắn ưu đãi vào tài khoản"}
              loading={busy}
              disabled={!online || busy}
              onPress={() => void (tab === "student" ? submitStudent() : submitElderly())}
            />
          </View>
        </>
      }
    >
      <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 16 }}>
        <View style={styles.tabs}>
          <Pressable
            style={[styles.tab, tab === "student" && styles.tabActive]}
            onPress={() => {
              setTab("student");
              setError(null);
              setDoneMsg(null);
            }}
          >
            <Txt weight="semibold" size={14} color={tab === "student" ? colors.trangNga : colors.muc}>
              Học sinh, sinh viên
            </Txt>
          </Pressable>
          <Pressable
            style={[styles.tab, tab === "elderly" && styles.tabActive]}
            onPress={() => {
              setTab("elderly");
              setError(null);
              setDoneMsg(null);
            }}
          >
            <Txt weight="semibold" size={14} color={tab === "elderly" ? colors.trangNga : colors.muc}>
              Người cao tuổi
            </Txt>
          </Pressable>
        </View>

        {error ? <Alert tone="chan" title="Không thực hiện được" message={error} /> : null}
        {doneMsg ? <Alert tone="nhac" title="Thành công" message={doneMsg} /> : null}

        {tab === "student" ? (
          <View style={{ gap: 12 }}>
            <TextInput label="Tên trường" value={school} onChangeText={setSchool} />
            <TextInput label="Năm học (YYYY-YYYY)" value={schoolYear} onChangeText={setSchoolYear} />
            <TextInput
              label="Dữ liệu ảnh giấy tờ HSSV (base64 JPEG/PNG)"
              value={docBase64}
              onChangeText={setDocBase64}
              multiline
            />
            <Txt size={13} color={colors.chuPhu}>
              Kiểm tra ảnh rõ tên, trường và năm học trước khi gửi.
            </Txt>
          </View>
        ) : (
          <View style={{ gap: 12 }}>
            <GlassPanel style={styles.qrBox}>
              <Icon name="qr" size={44} color={colors.vangDong} />
              <Txt weight="bold" size={20} color={colors.trangNga}>
                Quét QR trên CCCD gốc
              </Txt>
              <Txt size={13} color={colors.trangNga} style={{ opacity: 0.85 }}>
                App không lưu ảnh hay số CCCD gốc; server chỉ lưu mã băm và năm sinh.
              </Txt>
            </GlassPanel>
            <TextInput
              label="Chuỗi QR CCCD"
              value={cccdRaw}
              onChangeText={setCccdRaw}
              autoCapitalize="none"
            />
          </View>
        )}
      </ScrollView>
    </CounterShell>
  );
}

const styles = StyleSheet.create({
  tabs: { flexDirection: "row", gap: 10 },
  tab: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.duongKe,
    alignItems: "center",
    backgroundColor: colors.trangNga,
  },
  tabActive: {
    backgroundColor: colors.xanhDongCo,
    borderColor: colors.xanhDongCo,
  },
  qrBox: { alignItems: "center", justifyContent: "center", padding: 26, gap: 10 },
});

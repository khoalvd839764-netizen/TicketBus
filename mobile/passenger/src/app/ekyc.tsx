import React, { useState } from "react";
import { Alert, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { colors, radii } from "@ticketbus/tokens";
import { Button, GlassPanel, Icon, TextInput, Txt } from "@ticketbus/ui-mobile";
import { Header, SheetScreen } from "../features/common/ui";
import { ekycError } from "../logic/forms";
import { formatApiError, usePassengerApi } from "../lib/api";

const STEPS = ["Chụp mặt trước", "Chụp mặt sau", "Chụp khuôn mặt"];
const FRAME_TEXT = ["Đưa mặt trước CCCD vào khung", "Đưa mặt sau CCCD vào khung", "Đưa khuôn mặt vào khung tròn"];

/** G3, G5, G6 · Xác thực danh tính eKYC giả lập (không lưu ảnh CCCD và khuôn mặt). */
export default function EkycRoute() {
  const router = useRouter();
  const { api } = usePassengerApi();
  const [step, setStep] = useState(0);
  const [cccd, setCccd] = useState("");
  const [birthYear, setBirthYear] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    try {
      const res = await api.verifyEkyc({ cccd_number: cccd.trim(), birth_year: Number(birthYear.trim()) });
      Alert.alert(
        "Xác thực thành công",
        res.concession_label ? `Tài khoản đã được áp ưu đãi: ${res.concession_label}.` : "Tài khoản đã xác thực danh tính.",
      );
      router.back();
    } catch (e) {
      Alert.alert("Không xác thực được", formatApiError(e).message);
    } finally {
      setBusy(false);
    }
  };

  const shoot = () => {
    if (step === 0) {
      const error = ekycError(cccd, birthYear, Date.now());
      if (error) return Alert.alert("Kiểm tra lại", error);
    }
    if (step < 2) setStep(step + 1);
    else void submit();
  };

  return (
    <SheetScreen
      header={<Header title="Xác thực danh tính" onBack={() => (step ? setStep(step - 1) : router.back())} />}
      top={
        <View style={styles.top}>
          <Txt size={14} color={colors.trangNga}>
            Để gắn ưu đãi người cao tuổi. Không bắt buộc.
          </Txt>
          <GlassPanel radius={48} style={styles.glass}>
            <View style={step === 2 ? styles.face : styles.card}>
              <Icon name="user" size={48} color={colors.trangNga} />
            </View>
            <Txt weight="semibold" size={15} color={colors.trangNga} align="center">
              {FRAME_TEXT[step]}
            </Txt>
          </GlassPanel>
        </View>
      }
      footer={
        <>
          <Button label="Chụp" loading={busy} onPress={shoot} />
          {step === 0 ? <Button label="Để sau" variant="soft" onPress={() => router.back()} /> : null}
        </>
      }
    >
      <View style={styles.steps}>
        {STEPS.map((label, i) => (
          <View key={label} style={styles.step}>
            <View style={[styles.number, i <= step && styles.numberOn]}>
              <Txt weight="bold" size={15} color={i <= step ? colors.trangNga : colors.chuPhu}>
                {i + 1}
              </Txt>
            </View>
            <Txt weight="semibold" color={i <= step ? colors.muc : colors.chuPhu}>
              {label}
            </Txt>
          </View>
        ))}
        {step === 0 ? (
          <>
            <Txt size={13} color={colors.chuPhu}>Bản mô phỏng: nhập thông tin thay cho đọc ảnh. Ảnh không được lưu.</Txt>
            <TextInput label="Số CCCD (12 chữ số)" value={cccd} onChangeText={setCccd} keyboardType="number-pad" maxLength={12} />
            <TextInput label="Năm sinh" value={birthYear} onChangeText={setBirthYear} keyboardType="number-pad" maxLength={4} />
          </>
        ) : null}
      </View>
    </SheetScreen>
  );
}

const styles = StyleSheet.create({
  top: { paddingHorizontal: 14, paddingBottom: 14, gap: 12 },
  glass: { alignItems: "center", gap: 16, paddingVertical: 32 },
  card: {
    width: "90%",
    aspectRatio: 1.58,
    borderWidth: 2,
    borderColor: colors.vangDong,
    borderRadius: radii.input,
    alignItems: "center",
    justifyContent: "center",
  },
  face: {
    width: 180,
    height: 180,
    borderRadius: 90,
    borderWidth: 2,
    borderColor: colors.vangDong,
    alignItems: "center",
    justifyContent: "center",
  },
  steps: { gap: 12 },
  step: { flexDirection: "row", alignItems: "center", gap: 14 },
  number: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.khoiNen, alignItems: "center", justifyContent: "center" },
  numberOn: { backgroundColor: colors.xanhXeBuyt },
});

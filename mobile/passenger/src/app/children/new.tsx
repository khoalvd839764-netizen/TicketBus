import React, { useState } from "react";
import { Alert, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { colors, radii } from "@ticketbus/tokens";
import { Button, Icon, TextInput, Txt } from "@ticketbus/ui-mobile";
import { Header, SheetScreen } from "../../features/common/ui";
import { formatApiError, usePassengerApi } from "../../lib/api";
import { ageOn, isoBirthDate } from "../../logic/forms";

/** N4 · Thêm con để tạo mã QR in đi một mình. */
export default function NewChildRoute() {
  const router = useRouter();
  const { api } = usePassengerApi();
  const [name, setName] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [busy, setBusy] = useState(false);
  const iso = isoBirthDate(birthDate);

  const submit = async () => {
    if (!name.trim() || !iso) {
      Alert.alert("Thiếu thông tin", "Nhập tên gọi và ngày sinh dạng ngày/tháng/năm.");
      return;
    }
    setBusy(true);
    try {
      await api.createChildPass({ display_name: name.trim(), birth_date: iso });
      Alert.alert("Đã tạo mã QR cho con", "Mã QR không chứa tên hay ngày sinh của trẻ.");
      router.back();
    } catch (e) {
      Alert.alert("Không tạo được mã", formatApiError(e).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <SheetScreen
      header={<Header title="Thêm con" onBack={() => router.back()} />}
      footer={<Button label="Tạo mã cho con" loading={busy} onPress={() => void submit()} />}
    >
      <View style={styles.form}>
        <TextInput label="Tên gọi" value={name} onChangeText={setName} />
        <TextInput label="Ngày sinh" value={birthDate} onChangeText={setBirthDate} placeholder="ngày/tháng/năm" />
        <View style={styles.info}>
          <Icon name="users" size={26} color={colors.vangDong} />
          <View style={styles.flex}>
            <Txt weight="bold" size={16} color={colors.vangDong}>
              {iso ? `${ageOn(iso, Date.now())} tuổi` : "Trẻ từ 6 đến dưới 16 tuổi"}
            </Txt>
            <Txt size={14} color={colors.trangNga}>
              Tiền trừ vào ví của bạn. Ví hết tiền thì con vẫn được lên xe, bạn trả sau. Mã hết hạn khi con đủ 16 tuổi.
            </Txt>
          </View>
        </View>
      </View>
    </SheetScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  form: { gap: 14 },
  info: { flexDirection: "row", gap: 14, padding: 18, borderRadius: radii.button, backgroundColor: colors.xanhDongCo },
});

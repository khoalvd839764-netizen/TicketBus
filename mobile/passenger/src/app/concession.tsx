import React, { useCallback, useEffect, useState } from "react";
import { Alert, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import type { ConcessionApplication } from "@ticketbus/api-client";
import { colors, radii } from "@ticketbus/tokens";
import { Button, TextInput, Txt } from "@ticketbus/ui-mobile";
import { DocumentCamera, discardPhoto, photoBase64, type DocumentPhoto } from "../features/common/DocumentCamera";
import { Header, InfoRow, SheetScreen } from "../features/common/ui";
import { schoolYearFor } from "../logic/forms";
import { formatApiError, usePassengerApi, useSingleAction } from "../lib/api";

const STATUS_LABEL: Record<ConcessionApplication["status"], string> = {
  SUBMITTED: "Chờ duyệt",
  APPROVED: "Đã duyệt",
  REJECTED: "Bị từ chối",
};

/** N5 · Ưu đãi học sinh, sinh viên (có nút mở xác thực danh tính G3–G6). */
export default function ConcessionRoute() {
  const router = useRouter();
  const { api, session } = usePassengerApi();
  const [apps, setApps] = useState<ConcessionApplication[]>([]);
  const [school, setSchool] = useState("");
  const [schoolYear, setSchoolYear] = useState(() => schoolYearFor(Date.now()));
  const [photo, setPhoto] = useState<DocumentPhoto | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!session) return;
    setLoadError(null);
    try {
      const res = await api.listConcessionApplications();
      setApps(res.items);
    } catch (e) {
      setLoadError(formatApiError(e).message);
    }
  }, [api, session]);

  useEffect(() => {
    void load();
  }, [load]);

  const { run: submit, busy } = useSingleAction(async () => {
    if (!photo) return;
    if (!school.trim() || !schoolYear.trim()) {
      Alert.alert("Thiếu thông tin", "Vui lòng nhập trường và năm học.");
      return;
    }
    try {
      await api.submitConcessionApplication({
        school: school.trim(),
        school_year: schoolYear.trim(),
        document_base64: await photoBase64(photo),
        filename: "student-card.jpg",
      });
      setSchool("");
      discardPhoto(photo);
      setPhoto(null);
      Alert.alert("Đã nộp hồ sơ", "Quản lý Trung tâm sẽ xem và duyệt hồ sơ của bạn.");
      await load();
    } catch (e) {
      Alert.alert("Không nộp được hồ sơ", formatApiError(e).message);
    }
  });

  return (
    <SheetScreen
      header={<Header title="Ưu đãi HSSV" onBack={() => router.back()} />}
      top={
        <View style={styles.top}>
          <Txt weight="bold" size={17} color={colors.vangDong}>
            Giảm giá vé lượt cho học sinh, sinh viên
          </Txt>
        </View>
      }
      footer={<Button label="Gửi hồ sơ" loading={busy} disabled={!photo} onPress={() => void submit()} />}
    >
      <View style={styles.content}>
        <TextInput label="Trường" value={school} onChangeText={setSchool} />
        <TextInput label="Năm học" value={schoolYear} onChangeText={setSchoolYear} />
        <Txt weight="medium" size={14} color={colors.chuPhu}>
          Ảnh thẻ sinh viên hoặc giấy xác nhận
        </Txt>
        <View style={styles.photo}>
          <DocumentCamera photo={photo} onChange={setPhoto} />
        </View>
        <Txt size={14} color={colors.chuPhu}>
          Có kết quả app sẽ báo. Trong lúc chờ vẫn đi với giá thường.
        </Txt>
        {loadError ? (
          <>
            <Txt size={13} color={colors.tuChoi}>{loadError}</Txt>
            <Button label="Thử lại" variant="outline" onPress={() => void load()} />
          </>
        ) : null}
        {apps.map((a) => (
          <InfoRow key={a.id} label={`${a.school}, ${a.school_year}`} value={STATUS_LABEL[a.status] ?? a.status} />
        ))}
        {apps.map((a) => (a.reject_reason ? <Txt key={a.id} size={13} color={colors.tuChoi}>Lý do từ chối: {a.reject_reason}</Txt> : null))}
        <Button label="Người cao tuổi: xác thực danh tính" variant="soft" onPress={() => router.push("/ekyc")} />
      </View>
    </SheetScreen>
  );
}

const styles = StyleSheet.create({
  top: { paddingHorizontal: 22, paddingBottom: 14 },
  content: { gap: 10 },
  photo: {
    padding: 16,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: colors.xanhXeBuyt,
    borderRadius: radii.button,
    backgroundColor: colors.khoiNen,
  },
});

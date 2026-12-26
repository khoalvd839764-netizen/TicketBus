import React, { useEffect, useRef, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { Redirect, useRouter } from "expo-router";
import type { CounterElderlyVerifyResponse, ParsedCccd } from "@ticketbus/api-client";
import { badges, colors } from "@ticketbus/tokens";
import { Alert, Button, TextInput, Txt } from "@ticketbus/ui-mobile";
import { CccdScanner } from "../features/common/CccdScanner";
import { CounterShell } from "../features/common/CounterShell";
import { discardPhoto, DocumentCamera, photoBase64, type DocumentPhoto } from "../features/common/DocumentCamera";
import { Chip } from "../features/common/parts";
import { useCounterApi } from "../lib/counterApi";
import { formatCounterError, maskPhone, schoolYearOptions } from "../lib/counterLogic";

/** X1 (hồ sơ HSSV) và X2 (ưu đãi người cao tuổi). */
export default function ConcessionScreen() {
  const router = useRouter();
  const { api, online, shift, activeCustomer, setSelectedReason, resetCustomerFlow } = useCounterApi();

  const [tab, setTab] = useState<"student" | "elderly">("student");
  const [school, setSchool] = useState("");
  const years = useState(() => schoolYearOptions())[0];
  const [schoolYear, setSchoolYear] = useState(years[0] as string);
  const [photo, setPhoto] = useState<DocumentPhoto | null>(null);
  const [cccdPhoto, setCccdPhoto] = useState<DocumentPhoto | null>(null);
  /** Chuỗi QR CCCD chỉ nằm trong bộ nhớ tới khi gắn xong hoặc rời màn. */
  const cccdRaw = useRef<string | null>(null);
  const [parsedCccd, setParsedCccd] = useState<ParsedCccd | null>(null);
  const [age, setAge] = useState<CounterElderlyVerifyResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const userId = activeCustomer && !activeCustomer.limited_view ? activeCustomer.user_id : null;

  // Đổi ảnh hoặc rời màn: xóa ảnh tạm trên máy
  useEffect(() => () => void (photo && discardPhoto(photo)), [photo]);
  useEffect(() => () => void (cccdPhoto && discardPhoto(cccdPhoto)), [cccdPhoto]);
  useEffect(() => {
    cccdRaw.current = null;
    setParsedCccd(null);
    setAge(null);
    setPhoto(null);
    setCccdPhoto(null);
    setDone(null);
    setError(null);
  }, [userId]);

  if (!shift) return <Redirect href="/open-shift" />;
  if (!activeCustomer || !userId) {
    return (
      <CounterShell
        title="Hồ sơ ưu đãi"
        footer={
          <View style={{ flex: 1 }}>
            <Button
              label="Tìm khách"
              disabled={!online}
              onPress={() => {
                resetCustomerFlow();
                setSelectedReason("CONCESSION");
                router.push("/lookup");
              }}
            />
          </View>
        }
      >
        <Alert title="Chưa chọn khách" message="Tìm khách bằng thẻ hoặc số điện thoại kèm OTP trước khi nộp hồ sơ." />
      </CounterShell>
    );
  }

  const run = async (job: () => Promise<string | null>) => {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      setDone(await job());
    } catch (err) {
      setError(formatCounterError(err));
    } finally {
      setBusy(false);
    }
  };

  const submitStudent = () =>
    run(async () => {
      if (!photo) return null;
      const res = await api.submitCounterConcession({
        user_id: userId,
        school: school.trim(),
        school_year: schoolYear,
        document_base64: await photoBase64(photo),
        ...(cccdPhoto ? { cccd_document_base64: await photoBase64(cccdPhoto) } : {}),
      });
      setPhoto(null); // effect ở trên xóa tệp
      setCccdPhoto(null);
      return `Đã gửi hồ sơ HSSV (mã ${res.id.slice(0, 8)}) lên Trung tâm duyệt.`;
    });

  const preview = (raw: string) => {
    cccdRaw.current = raw;
    setAge(null);
    void run(async () => {
      setAge(await api.verifyCounterElderlyCccd({ user_id: userId, cccd_qr_raw: raw, preview: true }));
      return null;
    });
  };

  const attach = () =>
    run(async () => {
      if (!cccdRaw.current) return null;
      const res = await api.verifyCounterElderlyCccd({ user_id: userId, cccd_qr_raw: cccdRaw.current });
      cccdRaw.current = null;
      return `Đã gắn ưu đãi người cao tuổi vào tài khoản (${res.age} tuổi).`;
    });

  return (
    <CounterShell
      title={tab === "student" ? "Hồ sơ HSSV" : "Ưu đãi cao tuổi"}
      subtitle={`Khách ${maskPhone(activeCustomer.phone)}`}
      footer={
        <>
          <View style={{ flex: 1 }}>
            <Button variant="outline" label="Đổi khách" disabled={busy} onPress={() => router.replace("/home")} />
          </View>
          <View style={{ flex: 3 }}>
            {tab === "student" ? (
              <Button
                label="Gửi Trung tâm duyệt"
                loading={busy}
                disabled={!online || busy || !photo || school.trim().length < 2}
                onPress={() => void submitStudent()}
              />
            ) : (
              <Button
                label="Gắn ưu đãi vào tài khoản"
                loading={busy}
                disabled={!online || busy || !age || Boolean(done)}
                onPress={() => void attach()}
              />
            )}
          </View>
        </>
      }
    >
      <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 16 }} keyboardShouldPersistTaps="handled">
        <View style={styles.chips}>
          <Chip label="Học sinh, sinh viên" active={tab === "student"} onPress={() => setTab("student")} />
          <Chip label="Người cao tuổi" active={tab === "elderly"} onPress={() => setTab("elderly")} />
        </View>
        {error ? <Alert tone="chan" title="Không thực hiện được" message={error} /> : null}
        {done ? <Alert title="Thành công" message={done} /> : null}

        {tab === "student" ? (
          <>
            <View style={styles.columns}>
              <View style={{ flex: 1 }}>
                <TextInput label="Trường" placeholder="Tên trường" value={school} onChangeText={setSchool} />
              </View>
              <View style={{ flex: 1, gap: 6 }}>
                <Txt weight="medium" size={14} color={colors.chuPhu}>
                  Năm học
                </Txt>
                <View style={styles.chips}>
                  {years.map((y) => (
                    <Chip key={y} label={y.replace("-", " - ")} active={schoolYear === y} onPress={() => setSchoolYear(y)} />
                  ))}
                </View>
              </View>
            </View>
            <View style={styles.columns}>
              <View style={{ flex: 1, gap: 6 }}>
                <Txt weight="medium" size={14} color={colors.chuPhu}>
                  Thẻ sinh viên hoặc giấy xác nhận *
                </Txt>
                <DocumentCamera photo={photo} onChange={setPhoto} />
              </View>
              <View style={{ flex: 1, gap: 6 }}>
                <Txt weight="medium" size={14} color={colors.chuPhu}>
                  Ảnh CCCD đối chiếu (tách biệt)
                </Txt>
                <DocumentCamera photo={cccdPhoto} onChange={setCccdPhoto} />
              </View>
            </View>
            <Txt size={13} color={colors.chuPhu}>
              Kiểm tra ảnh thẻ SV và ảnh CCCD rõ tên, trường và năm học trước khi gửi.
            </Txt>
          </>
        ) : (
          <View style={styles.columns}>
            <View style={{ flex: 1 }}>
              <CccdScanner disabled={busy || !online} onRaw={preview} onParsed={setParsedCccd} />
            </View>
            <View style={[styles.ageBox, age && styles.ageBoxOk]}>
              {parsedCccd ? (
                <View style={{ gap: 4, marginBottom: 8 }}>
                  <Txt weight="bold" size={16} color={colors.muc}>
                    {parsedCccd.fullName || "—"}
                  </Txt>
                  <Txt size={13} color={colors.chuPhu}>
                    Ngày sinh: {parsedCccd.birthDateDisplay} · CCCD: ••••{parsedCccd.cccdNumber.slice(-4)}
                  </Txt>
                  {parsedCccd.hometown ? (
                    <Txt size={13} color={colors.chuPhu}>
                      Quê quán: {parsedCccd.hometown}
                    </Txt>
                  ) : null}
                </View>
              ) : null}
              {age ? (
                <>
                  <Txt weight="number" size={48} color={badges.tot.fg}>
                    {age.age} tuổi
                  </Txt>
                  <Txt size={15} color={colors.muc}>
                    Sinh năm {age.birth_year}
                  </Txt>
                  <Txt weight="bold" size={17} color={colors.muc}>
                    Đủ điều kiện miễn vé
                  </Txt>
                  <Txt size={14} color={colors.muc}>
                    Áp cho QR trên app và mọi thẻ của tài khoản
                  </Txt>
                </>
              ) : (
                <Txt size={15} color={colors.chuPhu}>
                  Xem CCCD gốc, rồi quét mã QR. App không lưu ảnh hay số CCCD.
                </Txt>
              )}
            </View>
          </View>
        )}
      </ScrollView>
    </CounterShell>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  columns: { flexDirection: "row", gap: 16 },
  ageBox: { flex: 1, justifyContent: "center", gap: 12, padding: 24, borderRadius: 26, backgroundColor: colors.khoiNen },
  ageBoxOk: { backgroundColor: badges.tot.bg },
});

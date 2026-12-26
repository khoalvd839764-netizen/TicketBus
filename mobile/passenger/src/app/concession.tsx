import React, { useCallback, useState } from "react";
import { Alert, Animated, ScrollView, StyleSheet, View } from "react-native";
import { SystemBars } from "react-native-edge-to-edge";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import type { ConcessionApplication, PassengerProfile } from "@ticketbus/api-client";
import { colors, radii } from "@ticketbus/tokens";
import { Button, TextInput, Txt } from "@ticketbus/ui-mobile";
import { DocumentCamera, discardPhoto, photoBase64, type DocumentPhoto } from "../features/common/DocumentCamera";
import { Backdrop, Header, LoadingView, useKeyboardHeight } from "../features/common/ui";
import { Glass, GlassTabs, useSlideIn } from "../features/priority/glass";
import { concessionBenefit, concessionExpiryNotice, concessionName, dateLabel, daysLeft, type ConcessionKind } from "../logic/account";
import { schoolYearFor } from "../logic/forms";
import { formatApiError, usePassengerApi, useSingleAction } from "../lib/api";

const STATUS_LABEL: Record<ConcessionApplication["status"], string> = {
  SUBMITTED: "Chờ duyệt",
  APPROVED: "Đã duyệt",
  REJECTED: "Bị từ chối",
};

/** Dòng "nhãn, giá trị" chữ sáng trên kính. */
function GlassRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Txt size={14} color={colors.trangNga} style={styles.dim}>
        {label}
      </Txt>
      <Txt weight="semibold" size={15} color={colors.trangNga} align="right" style={styles.value}>
        {value}
      </Txt>
    </View>
  );
}

/** Thẻ ưu đãi đã xác nhận: ngày kích hoạt, hạn, mức giảm. */
function Granted({ me, concession }: { me: PassengerProfile; concession: NonNullable<PassengerProfile["concession"]> }) {
  const { kind, since, until, school, school_year } = concession;
  const expiry = concessionExpiryNotice(until, Date.now());
  return (
    <Glass style={styles.card}>
      <Txt weight="bold" size={17} color={colors.vangDong}>
        Đã xác nhận: {concessionName(kind).toLowerCase()}
      </Txt>
      <GlassRow label="Ngày kích hoạt" value={since ? dateLabel(since) : "Chưa ghi nhận"} />
      <GlassRow label="Hiệu lực đến" value={until ? `${dateLabel(until)}, còn ${daysLeft(until, Date.now())} ngày` : "Không thời hạn"} />
      <GlassRow label="Mức ưu đãi" value={concessionBenefit(kind, me.concession_rules)} />
      {school ? <GlassRow label="Trường" value={school} /> : null}
      {school_year ? <GlassRow label="Năm học" value={school_year} /> : null}
      {expiry ? (
        <Txt weight="semibold" size={14} color={colors.vangDong}>
          {expiry}
        </Txt>
      ) : null}
    </Glass>
  );
}

/** N5 · Đối tượng ưu tiên: học sinh, sinh viên và người cao tuổi. */
export default function ConcessionRoute() {
  const router = useRouter();
  const params = useLocalSearchParams<{ tab?: string }>();
  const { api, session } = usePassengerApi();
  const [me, setMe] = useState<PassengerProfile | null>(null);
  const [apps, setApps] = useState<ConcessionApplication[]>([]);
  const [chosen, setChosen] = useState<ConcessionKind | null>(params.tab === "ELDERLY" ? "ELDERLY" : null);
  const [renewing, setRenewing] = useState(false);
  const [school, setSchool] = useState("");
  const [schoolYear, setSchoolYear] = useState(() => schoolYearFor(Date.now()));
  const [photo, setPhoto] = useState<DocumentPhoto | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  const slide = useSlideIn();

  const load = useCallback(async () => {
    if (!session) return;
    setLoadError(null);
    try {
      const [profile, res] = await Promise.all([api.getPassengerMe(), api.listConcessionApplications()]);
      setMe(profile);
      setApps(res.items);
    } catch (e) {
      setLoadError(formatApiError(e).message);
    }
  }, [api, session]);

  // Quay lại từ màn xác thực danh tính thì tải lại
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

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
      setRenewing(false);
      Alert.alert("Đã nộp hồ sơ", "Quản lý Trung tâm sẽ xem và duyệt hồ sơ của bạn.");
      await load();
    } catch (e) {
      Alert.alert("Không nộp được hồ sơ", formatApiError(e).message);
    }
  });

  const granted = me?.concession ?? null;
  const tab: ConcessionKind = chosen ?? granted?.kind ?? "STUDENT";
  const pending = apps.some((a) => a.status === "SUBMITTED");
  // Đang hưởng ưu đãi người cao tuổi thì duyệt hồ sơ HSSV cũng không đổi gì
  const showForm = !!me && tab === "STUDENT" && !pending && (!granted || (granted.kind === "STUDENT" && renewing));

  const selectTab = (next: ConcessionKind) => {
    if (next === tab) return;
    slide.play(next === "ELDERLY" ? 1 : -1);
    setChosen(next);
  };

  return (
    <View style={[styles.screen, { paddingBottom: keyboard }]}>
      <Backdrop />
      <SystemBars style="light" />
      <Header title="Đối tượng ưu tiên" onBack={() => router.back()} />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <GlassTabs
          options={[
            { value: "STUDENT", label: "Học sinh, sinh viên" },
            { value: "ELDERLY", label: "Người cao tuổi" },
          ]}
          value={tab}
          onChange={selectTab}
        />

        <Animated.View style={[styles.page, slide.style]}>
          <Txt weight="bold" size={24} color={colors.vangDong} leading={1.3}>
            {me ? concessionBenefit(tab, me.concession_rules) : "Ưu đãi giá vé theo đối tượng"}
          </Txt>

          {loadError ? (
            <Glass style={styles.card}>
              <Txt size={14} color={colors.trangNga}>
                {loadError}
              </Txt>
              <Button label="Thử lại" variant="onDark" onPress={() => void load()} />
            </Glass>
          ) : null}
          {!me && !loadError ? <LoadingView onDark /> : null}

          {me && granted?.kind === tab ? <Granted me={me} concession={granted} /> : null}
          {me && granted && granted.kind !== tab ? (
            <Glass style={styles.card}>
              <Txt size={15} color={colors.trangNga}>
                Tài khoản đang hưởng ưu đãi {concessionName(granted.kind).toLowerCase()}, mỗi tài khoản chỉ áp một ưu đãi.
              </Txt>
            </Glass>
          ) : null}

          {me && tab === "STUDENT" && apps.length > 0 ? (
            <Glass style={styles.card}>
              {apps.map((a) => (
                <View key={a.id}>
                  <GlassRow label={`${a.school}, ${a.school_year}`} value={STATUS_LABEL[a.status] ?? a.status} />
                  {a.reject_reason ? (
                    <Txt size={13} color={colors.vangDong}>
                      Lý do từ chối: {a.reject_reason}
                    </Txt>
                  ) : null}
                </View>
              ))}
              {pending ? (
                <Txt size={14} color={colors.trangNga}>
                  Hồ sơ đang chờ Quản lý Trung tâm duyệt, có kết quả app sẽ báo.{granted ? "" : " Trong lúc chờ vẫn đi với giá thường."}
                </Txt>
              ) : null}
            </Glass>
          ) : null}

          {me && tab === "STUDENT" && granted?.kind === "STUDENT" && !renewing && !pending ? (
            <Button label="Nộp hồ sơ năm học mới" variant="onDark" onPress={() => setRenewing(true)} />
          ) : null}

          {showForm ? (
            <Glass solid style={styles.card}>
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
              <Button label="Gửi hồ sơ" loading={busy} disabled={!photo} onPress={() => void submit()} />
            </Glass>
          ) : null}

          {me && tab === "ELDERLY" && !granted ? (
            me.ekyc_status === "PENDING_REVIEW" ? (
              <Glass style={styles.card}>
                <Txt size={15} color={colors.trangNga}>
                  Hồ sơ danh tính đang chờ Trung tâm duyệt. Ưu đãi chỉ áp dụng sau khi được duyệt.
                </Txt>
              </Glass>
            ) : me.ekyc_verified && me.birth_year ? (
              <Glass style={styles.card}>
                <Txt size={15} color={colors.trangNga}>
                  Danh tính đã xác thực, năm sinh {me.birth_year}. Ưu đãi áp dụng từ {me.concession_rules.elderly_min_age} tuổi.
                </Txt>
              </Glass>
            ) : (
              <>
                <Glass style={styles.card}>
                  <Txt weight="bold" size={17} color={colors.vangDong}>
                    Dành cho người từ {me.concession_rules.elderly_min_age} tuổi
                  </Txt>
                  {[
                    "1. Xác thực danh tính bằng CCCD.",
                    "2. Trung tâm đối chiếu ảnh CCCD và duyệt hồ sơ.",
                    "3. Duyệt xong, ưu đãi áp cho mã QR và thẻ NFC của tài khoản.",
                  ].map((line) => (
                    <Txt key={line} size={15} color={colors.trangNga}>
                      {line}
                    </Txt>
                  ))}
                </Glass>
                <Button label="Xác thực danh tính" variant="accent" onPress={() => router.push("/ekyc")} />
              </>
            )
          ) : null}
        </Animated.View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.xanhDongCo },
  content: { paddingHorizontal: 18, gap: 16 },
  page: { gap: 12 },
  card: { padding: 16, gap: 8 },
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 12, minHeight: 40 },
  dim: { opacity: 0.82 },
  value: { flexGrow: 1 },
  photo: {
    padding: 16,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: colors.xanhXeBuyt,
    borderRadius: radii.button,
    backgroundColor: colors.khoiNen,
  },
});

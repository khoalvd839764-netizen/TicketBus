import React, { useCallback, useEffect, useRef, useState } from "react";
import { Alert, BackHandler, Image, Linking, StyleSheet, View } from "react-native";
import * as FileSystem from "expo-file-system";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import {
  Camera,
  useCameraDevice,
  useCameraFormat,
  useCameraPermission,
  useCodeScanner,
} from "react-native-vision-camera";
import { colors, radii } from "@ticketbus/tokens";
import { parseCccdQr, type PassengerProfile } from "@ticketbus/api-client";
import { Button, GlassPanel, Icon, TextInput, Txt } from "@ticketbus/ui-mobile";
import { discardPhoto } from "../features/common/DocumentCamera";
import { Header, InfoRow, SheetScreen } from "../features/common/ui";
import { ekycIntro } from "../logic/account";
import { ekycError, isoBirthDate } from "../logic/forms";
import { formatApiError, usePassengerApi } from "../lib/api";

type CameraMode = null | "qr" | "front" | "back";

/**
 * G3, G5, G6 · Xác thực người dùng bằng CCCD (BUG-067 + định danh tạo tên, tuổi, ngày sinh, quê quán).
 * - Quét QR CCCD tự điền Họ tên, Ngày sinh, Năm sinh, Quê quán, Số CCCD (không cần gõ tay).
 * - Chụp ảnh mặt trước & mặt sau CCCD gửi về server để đối chiếu.
 * - Làm lúc tạo tài khoản (?onboarding=1), hoặc bất kỳ lúc nào ở Tài khoản: bổ sung, sửa, xác minh lại khi bị thu hồi.
 */
export default function EkycRoute() {
  const router = useRouter();
  const { onboarding } = useLocalSearchParams<{ onboarding?: string }>();
  const isOnboarding = onboarding === "1";
  const { api } = usePassengerApi();
  const { hasPermission, requestPermission } = useCameraPermission();
  const device = useCameraDevice("back");
  const format = useCameraFormat(device, [
    { videoResolution: { width: 1920, height: 1080 } },
    { photoAspectRatio: 16 / 9 },
  ]);
  const cameraRef = useRef<Camera | null>(null);
  const qrDone = useRef(false);

  const [cameraMode, setCameraMode] = useState<CameraMode>(null);
  const [qrScanned, setQrScanned] = useState(false);
  const [cccd, setCccd] = useState("");
  const [fullName, setFullName] = useState("");
  const [birthDate, setBirthDate] = useState(""); // dd/MM/yyyy
  const [birthYear, setBirthYear] = useState("");
  const [hometown, setHometown] = useState("");
  const [frontPhoto, setFrontPhoto] = useState<{ uri: string; base64: string } | null>(null);
  const [backPhoto, setBackPhoto] = useState<{ uri: string; base64: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const [profile, setProfile] = useState<PassengerProfile | null>(null);
  const [editing, setEditing] = useState(false);
  /** Chưa biết trạng thái thì chưa hiện biểu mẫu; tải lỗi vẫn cho gửi. */
  const [loaded, setLoaded] = useState(isOnboarding);

  useFocusEffect(useCallback(() => () => setCameraMode(null), []));
  // Nút Back đóng camera, không bỏ cả biểu mẫu đang điền
  useEffect(() => {
    if (!cameraMode) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      setCameraMode(null);
      return true;
    });
    return () => sub.remove();
  }, [cameraMode]);
  useEffect(() => {
    api.getPassengerMe().then(
      (me) => {
        setProfile(me);
        // Điền sẵn cho khỏi gõ lại; quét QR thì ghi đè
        setFullName((v) => v || (me.full_name ?? ""));
        setBirthYear((v) => v || (me.birth_year ? String(me.birth_year) : ""));
      },
      () => undefined,
    ).finally(() => setLoaded(true));
  }, [api]);
  // Ảnh giấy tờ nhạy cảm: xóa tệp tạm khi chụp lại, gửi xong hoặc rời màn
  useEffect(() => () => void (frontPhoto && discardPhoto(frontPhoto)), [frontPhoto]);
  useEffect(() => () => void (backPhoto && discardPhoto(backPhoto)), [backPhoto]);

  /** Sửa tay số CCCD hoặc ngày, năm sinh thì dữ liệu không còn là dữ liệu QR. */
  const typed = (set: (v: string) => void) => (v: string) => {
    setQrScanned(false);
    set(v);
  };

  const scanner = useCodeScanner({
    codeTypes: ["qr"],
    onCodeScanned: (codes) => {
      if (cameraMode !== "qr" || qrDone.current) return;
      for (const c of codes) {
        if (!c.value) continue;
        const parsed = parseCccdQr(c.value);
        if (parsed) {
          qrDone.current = true;
          setQrScanned(true);
          setCameraMode(null);
          setCccd(parsed.cccdNumber);
          if (parsed.fullName) setFullName(parsed.fullName);
          setBirthDate(parsed.birthDateDisplay);
          setBirthYear(String(parsed.birthYear));
          if (parsed.hometown) setHometown(parsed.hometown);
          Alert.alert(
            "Đã đọc thông tin từ QR CCCD",
            `Họ tên: ${parsed.fullName || "—"}\nNgày sinh: ${parsed.birthDateDisplay}\nQuê quán: ${parsed.hometown || "—"}\n\nVui lòng chụp thêm ảnh mặt trước CCCD để gửi đối chiếu.`,
          );
          return;
        }
      }
    },
  });

  const openCamera = async (mode: Exclude<CameraMode, null>) => {
    if (!device) {
      Alert.alert("Không có camera", "Thiết bị hiện tại không hỗ trợ camera. Bạn có thể nhập thông tin thủ công.");
      return;
    }
    if (!hasPermission && !(await requestPermission())) {
      Alert.alert("Chưa cấp quyền camera", "Cần quyền camera để quét QR hoặc chụp ảnh CCCD.", [
        { text: "Để sau", style: "cancel" },
        { text: "Mở cài đặt", onPress: () => void Linking.openSettings() },
      ]);
      return;
    }
    qrDone.current = false;
    setCameraMode(mode);
  };

  const capturePhoto = async () => {
    if (!cameraRef.current || (cameraMode !== "front" && cameraMode !== "back")) return;
    try {
      const shot = await cameraRef.current.takePhoto({ flash: "off" });
      const uri = shot.path.startsWith("file://") ? shot.path : `file://${shot.path}`;
      const b64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
      const dataUrl = `data:image/jpeg;base64,${b64}`;
      if (cameraMode === "front") setFrontPhoto({ uri, base64: dataUrl });
      else setBackPhoto({ uri, base64: dataUrl });
      setCameraMode(null);
    } catch {
      Alert.alert("Không chụp được ảnh", "Vui lòng giữ chắc máy và thử lại.");
    }
  };

  const goAfter = () => {
    if (isOnboarding) router.dismissTo("/home");
    else router.back();
  };

  const submit = async () => {
    const iso = birthDate.trim() ? isoBirthDate(birthDate.trim()) : null;
    const effYear = iso ? iso.slice(0, 4) : birthYear.trim();
    const err = ekycError(cccd, effYear, Date.now());
    if (err) {
      Alert.alert("Kiểm tra thông tin CCCD", err);
      return;
    }
    if (!fullName.trim()) {
      Alert.alert("Thiếu họ tên", "Vui lòng quét QR CCCD hoặc nhập họ tên đúng theo CCCD.");
      return;
    }
    if (device && !frontPhoto) {
      Alert.alert(
        "Cần ảnh CCCD chứng minh",
        "Vui lòng chụp ảnh mặt trước CCCD để gửi về hệ thống đối chiếu.",
      );
      return;
    }
    setBusy(true);
    try {
      const res = await api.verifyEkyc({
        cccd_number: cccd.trim(),
        birth_year: Number(effYear),
        birth_date: iso,
        full_name: fullName.trim(),
        hometown: hometown.trim() || null,
        qr_verified: qrScanned,
        cccd_front_base64: frontPhoto?.base64 ?? null,
        cccd_back_base64: backPhoto?.base64 ?? null,
      });
      setFrontPhoto(null);
      setBackPhoto(null);
      const msg =
        res.ekyc_status === "PENDING_REVIEW"
          ? "Hồ sơ đang chờ Trung tâm duyệt. Ưu đãi (nếu có) chỉ áp dụng sau khi được duyệt, xem trạng thái ở mục Tài khoản."
          : res.concession_label
            ? `Đã xác minh nhanh và áp ưu đãi: ${res.concession_label}.`
            : "Đã xác minh nhanh từ QR CCCD (Họ tên, Ngày sinh, Quê quán). Ảnh CCCD được lưu để Trung tâm hậu kiểm.";
      Alert.alert(res.ekyc_status === "PENDING_REVIEW" ? "Đã gửi hồ sơ chờ duyệt" : "Xác thực CCCD thành công", msg);
      goAfter();
    } catch (e) {
      Alert.alert("Không xác thực được", formatApiError(e).message);
    } finally {
      setBusy(false);
    }
  };

  if (cameraMode && device) {
    return (
      <SheetScreen
        header={
          <Header
            title={
              cameraMode === "qr"
                ? "Quét mã QR trên CCCD"
                : cameraMode === "front"
                  ? "Chụp mặt trước CCCD"
                  : "Chụp mặt sau CCCD"
            }
            onBack={() => setCameraMode(null)}
          />
        }
        footer={
          cameraMode === "qr" ? (
            <Button variant="soft" label="Đóng camera" onPress={() => setCameraMode(null)} />
          ) : (
            <Button label="Chụp ảnh CCCD" onPress={() => void capturePhoto()} />
          )
        }
      >
        <View style={styles.camWrap}>
          <Camera
            ref={cameraRef}
            style={styles.camView}
            device={device}
            format={format}
            isActive
            photo={cameraMode !== "qr"}
            codeScanner={cameraMode === "qr" ? scanner : undefined}
            androidPreviewViewType="texture-view"
          />
          <Txt size={13} color={colors.chuPhu} align="center">
            {cameraMode === "qr"
              ? "Đưa mã QR ở góc trên bên phải mặt trước CCCD vào khung để tự điền thông tin."
              : "Đặt thẻ CCCD ngay ngắn, đủ sáng và rõ chữ trước khi bấm chụp."}
          </Txt>
        </View>
      </SheetScreen>
    );
  }

  const intro = ekycIntro(profile ?? { ekyc_verified: false });
  const showForm = loaded && (intro.open || editing);

  return (
    <SheetScreen
      header={
        <Header
          title="Xác minh danh tính"
          onBack={isOnboarding ? undefined : () => router.back()}
          right={isOnboarding ? { label: "Bổ sung sau", onPress: () => router.dismissTo("/home") } : undefined}
        />
      }
      top={
        <View style={styles.top}>
          <Txt weight="bold" size={18} color={colors.vangDong}>
            {loaded ? intro.title : "Đang tải…"}
          </Txt>
          <Txt size={14} color={colors.trangNga}>
            {loaded ? intro.message : " "}
          </Txt>
          {showForm ? (
            <Txt size={13} color={colors.trangNga}>
              Hồ sơ người cao tuổi phải chờ Trung tâm duyệt rồi mới được ưu đãi.
            </Txt>
          ) : null}
        </View>
      }
      footer={
        !loaded ? null : !showForm ? (
          <Button label="Sửa hoặc gửi lại hồ sơ" onPress={() => setEditing(true)} />
        ) : (
        <>
          <Button label="Xác nhận & gửi ảnh CCCD" loading={busy} onPress={() => void submit()} />
          <Button label="Để sau" variant="soft" onPress={goAfter} />
        </>
        )
      }
    >
      {showForm ? (
      <View style={styles.steps}>
        <GlassPanel radius={28} style={styles.scanCard}>
          <Icon name="qr" size={34} color={colors.vangDong} />
          <Txt weight="bold" size={16} color={colors.trangNga} align="center">
            Tự điền nhanh từ mã QR CCCD
          </Txt>
          <Button
            variant="accent"
            label="Quét QR trên CCCD (tự điền)"
            onPress={() => void openCamera("qr")}
          />
        </GlassPanel>

        <Txt weight="semibold" size={15}>
          1. Ảnh CCCD chứng minh (gửi server đối chiếu)
        </Txt>
        <View style={styles.photoRow}>
          <View style={styles.photoSlot}>
            {frontPhoto ? (
              <Image source={{ uri: frontPhoto.uri }} style={styles.thumb} />
            ) : (
              <View style={styles.placeholder}>
                <Icon name="cam" size={24} color={colors.chuPhu} />
                <Txt size={12} color={colors.chuPhu}>Mặt trước *</Txt>
              </View>
            )}
            <Button
              compact
              variant="soft"
              label={frontPhoto ? "Chụp lại mặt trước" : "Chụp mặt trước"}
              onPress={() => void openCamera("front")}
            />
          </View>
          <View style={styles.photoSlot}>
            {backPhoto ? (
              <Image source={{ uri: backPhoto.uri }} style={styles.thumb} />
            ) : (
              <View style={styles.placeholder}>
                <Icon name="cam" size={24} color={colors.chuPhu} />
                <Txt size={12} color={colors.chuPhu}>Mặt sau</Txt>
              </View>
            )}
            <Button
              compact
              variant="soft"
              label={backPhoto ? "Chụp lại mặt sau" : "Chụp mặt sau"}
              onPress={() => void openCamera("back")}
            />
          </View>
        </View>

        <Txt weight="semibold" size={15}>
          2. Thông tin công dân (tự điền từ QR hoặc nhập tay)
        </Txt>
        <TextInput label="Số CCCD (12 chữ số) *" value={cccd} onChangeText={typed(setCccd)} keyboardType="number-pad" maxLength={12} />
        <TextInput label="Họ và tên *" value={fullName} onChangeText={typed(setFullName)} placeholder="Nguyễn Văn A" />
        <TextInput
          label="Ngày sinh (dd/MM/yyyy)"
          value={birthDate}
          onChangeText={(v) => {
            setQrScanned(false);
            setBirthDate(v);
            const iso = isoBirthDate(v);
            if (iso) setBirthYear(iso.slice(0, 4));
          }}
          placeholder="15/08/1995"
        />
        <TextInput
          label="Năm sinh *"
          value={birthYear}
          onChangeText={typed(setBirthYear)}
          keyboardType="number-pad"
          maxLength={4}
        />
        <TextInput
          label="Quê quán / Nơi thường trú"
          value={hometown}
          onChangeText={typed(setHometown)}
          placeholder="Phường Bến Nghé, Quận 1, TP.HCM"
        />
      </View>
      ) : profile ? (
        <View>
          <InfoRow label="Họ tên" value={profile.full_name || "Chưa có"} />
          <InfoRow label="Năm sinh" value={profile.birth_year ? String(profile.birth_year) : "Chưa có"} />
        </View>
      ) : null}
    </SheetScreen>
  );
}

const styles = StyleSheet.create({
  top: { paddingHorizontal: 18, paddingBottom: 14, gap: 4 },
  steps: { gap: 12 },
  scanCard: { padding: 18, alignItems: "center", gap: 10 },
  photoRow: { flexDirection: "row", gap: 10 },
  photoSlot: { flex: 1, gap: 8 },
  thumb: { width: "100%", height: 100, borderRadius: radii.input, backgroundColor: colors.khoiNen },
  placeholder: {
    width: "100%",
    height: 100,
    borderRadius: radii.input,
    borderWidth: 1.5,
    borderColor: colors.duongKe,
    backgroundColor: colors.khoiNen,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  camWrap: { gap: 12 },
  camView: { width: "100%", height: 360, borderRadius: radii.input, overflow: "hidden", backgroundColor: colors.xanhDongCo },
});

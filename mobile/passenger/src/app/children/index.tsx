import React, { useCallback, useRef, useState } from "react";
import { Alert, Linking, StyleSheet, View, useWindowDimensions } from "react-native";
import * as MediaLibrary from "expo-media-library";
import ViewShot from "react-native-view-shot";
import { useFocusEffect, useRouter } from "expo-router";
import type { ChildPass } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { Button, QrCode, Txt } from "@ticketbus/ui-mobile";
import { Header, InfoRow, Segmented, SheetScreen } from "../../features/common/ui";
import { formatApiError, usePassengerApi } from "../../lib/api";
import { ageOn } from "../../logic/forms";
import { askIfNeeded } from "../../logic/permission";

const STATUS_LABEL: Record<ChildPass["status"], string> = {
  ACTIVE: "Đang dùng",
  LOCKED: "Đã khóa",
  EXPIRED: "Hết hạn",
};

/** N3 · Mã QR in cho con. */
export default function ChildrenRoute() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { api, session } = usePassengerApi();
  const [items, setItems] = useState<ChildPass[]>([]);
  const [chosenId, setChosenId] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const shotRef = useRef<ViewShot>(null);

  const saveQrImage = async () => {
    setBusy(true);
    try {
      const perm = await askIfNeeded(() => MediaLibrary.getPermissionsAsync(), () => MediaLibrary.requestPermissionsAsync());
      if (!perm.granted) {
        Alert.alert("Chưa có quyền", "Cần quyền lưu ảnh vào thư viện để xuất mã QR in.", [
          { text: "Để sau", style: "cancel" },
          { text: "Mở cài đặt", onPress: () => void Linking.openSettings() },
        ]);
        return;
      }
      const uri = await shotRef.current?.capture?.();
      if (!uri) {
        Alert.alert("Lỗi", "Không chụp được ảnh mã QR.");
        return;
      }
      await MediaLibrary.saveToLibraryAsync(uri);
      Alert.alert("Đã lưu ảnh", "Ảnh mã QR (chỉ gồm mã QR và chữ VÉ TRẺ EM, không có ngày sinh) đã lưu vào thư viện ảnh.");
    } catch (e) {
      Alert.alert("Lỗi", e instanceof Error ? e.message : "Không thể lưu ảnh mã QR.");
    } finally {
      setBusy(false);
    }
  };

  const load = useCallback(async () => {
    if (!session) return;
    setLoadError(null);
    try {
      const res = await api.listChildPasses();
      setItems(res.items);
    } catch (e) {
      setLoadError(formatApiError(e).message);
    } finally {
      setLoading(false);
    }
  }, [api, session]);

  // Quay lại từ màn thêm con thì tải lại
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const act = async (job: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await job();
      Alert.alert(done);
      await load();
    } catch (e) {
      Alert.alert("Lỗi", formatApiError(e).message);
    } finally {
      setBusy(false);
    }
  };

  const confirmLock = (c: ChildPass) =>
    Alert.alert("Khóa mã QR", `Mã của ${c.display_name} sẽ không dùng được nữa cho tới khi đổi mã mới.`, [
      { text: "Giữ lại", style: "cancel" },
      { text: "Khóa mã", style: "destructive", onPress: () => void act(() => api.lockChildPass(c.id), "Đã khóa mã") },
    ]);

  const confirmRotate = (c: ChildPass) =>
    Alert.alert("Đổi mã QR mới", `Mã đang in cho ${c.display_name} sẽ bị chặn, phải in lại mã mới.`, [
      { text: "Giữ lại", style: "cancel" },
      { text: "Đổi mã", style: "destructive", onPress: () => void act(() => api.rotateChildPass(c.id), "Đã đổi mã mới") },
    ]);

  const child = items.find((c) => c.id === chosenId) ?? items[0];
  const size = Math.min(width - 56, 300);
  const add = () => router.push("/children/new");

  return (
    <SheetScreen
      header={
        <Header
          title={child ? `Vé của ${child.display_name}` : "Vé cho con"}
          onBack={() => router.back()}
          right={{ label: "+ Thêm con", onPress: add }}
        />
      }
      top={
        child ? (
          <View style={styles.top}>
            <Txt size={14} color={colors.trangNga}>
              {ageOn(child.birth_date, Date.now())} tuổi, mỗi lượt trừ ví của bạn
            </Txt>
            <ViewShot ref={shotRef} options={{ format: "png", quality: 1 }}>
              <View style={[styles.frame, { width: size }]}>
                {child.status === "ACTIVE" ? (
                  <QrCode value={child.qr_payload} size={size - 80} accessibilityLabel={`Mã QR của ${child.display_name}`} />
                ) : (
                  <Txt weight="bold" size={18} color={colors.tuChoi}>
                    {STATUS_LABEL[child.status]}
                  </Txt>
                )}
                <Txt weight="bold" size={18} color={colors.xanhXeBuyt}>
                  VÉ TRẺ EM
                </Txt>
              </View>
            </ViewShot>
          </View>
        ) : null
      }
    >
      <View style={styles.list}>
        {loadError ? (
          <>
            <Txt size={14} color={colors.tuChoi}>{loadError}</Txt>
            <Button label="Thử lại" variant="outline" onPress={() => void load()} />
          </>
        ) : null}
        {loading ? <Txt size={14} color={colors.chuPhu}>Đang tải…</Txt> : null}
        {!child && !loading && !loadError ? (
          <>
            <Txt size={14} color={colors.chuPhu}>Chưa có mã QR trẻ em nào.</Txt>
            <Button label="Thêm con" onPress={add} />
          </>
        ) : null}
        {items.length > 1 ? (
          <Segmented options={items.map((c) => ({ value: c.id, label: c.display_name }))} value={child.id} onChange={setChosenId} />
        ) : null}
        {child ? (
          <>
            <InfoRow
              label="Hôm nay"
              value={`${child.today_count ?? 0}/${child.daily_limit} lượt`}
            />
            {child.last_scan_at ? (
              <InfoRow
                label="Lần gần nhất"
                value={new Date(child.last_scan_at).toLocaleString("vi-VN", {
                  hour: "2-digit",
                  minute: "2-digit",
                  day: "2-digit",
                  month: "2-digit",
                })}
              />
            ) : (
              <InfoRow label="Lần gần nhất" value="Chưa có lượt nào" />
            )}
            <InfoRow label="Mã hết hạn" value={child.valid_until.split("-").reverse().join("/")} />
            {child.remind_renew ? (
              <Txt size={13} color={colors.tuChoi}>Sắp đủ 16 tuổi, chuẩn bị tạo tài khoản riêng.</Txt>
            ) : null}
            <Button
              label="Lưu ảnh để in"
              onPress={() => void saveQrImage()}
              disabled={busy || child.status !== "ACTIVE"}
            />
            <View style={styles.actions}>
              {child.status !== "EXPIRED" ? (
                <Button label="Đổi mã" variant="outline" onPress={() => confirmRotate(child)} disabled={busy} style={styles.flex} />
              ) : null}
              {child.status === "ACTIVE" ? (
                <Button label="Khóa mã" variant="danger" onPress={() => confirmLock(child)} disabled={busy} style={styles.flex} />
              ) : null}
            </View>
          </>
        ) : null}
      </View>
    </SheetScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: { gap: 12 },
  top: { paddingHorizontal: 22, paddingBottom: 16, gap: 12 },
  frame: {
    alignSelf: "center",
    alignItems: "center",
    gap: 12,
    paddingVertical: 28,
    borderRadius: 48,
    borderWidth: 4,
    borderColor: colors.vangDong,
    backgroundColor: "#FFFFFF",
  },
  actions: { flexDirection: "row", gap: 10 },
});

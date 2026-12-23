import React, { useRef, useState } from "react";
import { Alert, Image, Linking, StyleSheet, View } from "react-native";
import * as FileSystem from "expo-file-system";
import { Camera, useCameraDevice, useCameraPermission } from "react-native-vision-camera";
import { colors, radii } from "@ticketbus/tokens";
import { Button, Txt } from "@ticketbus/ui-mobile";

export interface DocumentPhoto {
  uri: string;
}

export const photoBase64 = (photo: DocumentPhoto) =>
  FileSystem.readAsStringAsync(photo.uri, { encoding: FileSystem.EncodingType.Base64 });

/** Ảnh giấy tờ không để lại trên máy. */
export const discardPhoto = (photo: DocumentPhoto) => void FileSystem.deleteAsync(photo.uri, { idempotent: true }).catch(() => undefined);

/** Chụp ảnh giấy tờ, xem lại, chụp lại. Ảnh JPEG cỡ khung xem, đủ đọc mà vẫn nhẹ. */
export function DocumentCamera({ photo, onChange }: { photo: DocumentPhoto | null; onChange: (p: DocumentPhoto | null) => void }) {
  const camera = useRef<Camera>(null);
  const device = useCameraDevice("back");
  const { hasPermission, requestPermission } = useCameraPermission();
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);

  const start = async () => {
    if (!hasPermission && !(await requestPermission())) {
      Alert.alert("Chưa được dùng camera", "Bật quyền Camera cho ứng dụng trong Cài đặt rồi thử lại.", [
        { text: "Đóng", style: "cancel" },
        { text: "Mở cài đặt", onPress: () => void Linking.openSettings() },
      ]);
      return;
    }
    if (photo) discardPhoto(photo);
    onChange(null);
    setReady(false);
    setOpen(true);
  };

  const shoot = async () => {
    setBusy(true);
    try {
      const shot = await camera.current?.takeSnapshot({ quality: 75 });
      if (!shot) return;
      onChange({ uri: shot.path.startsWith("file://") ? shot.path : `file://${shot.path}` });
      setOpen(false);
    } catch {
      Alert.alert("Lỗi", "Không chụp được ảnh. Thử lại.");
    } finally {
      setBusy(false);
    }
  };

  if (open && device) {
    return (
      <View style={styles.wrap}>
        <Camera
          ref={camera}
          style={styles.view}
          device={device}
          isActive
          androidPreviewViewType="texture-view"
          onInitialized={() => setReady(true)}
          onError={() => {
            setOpen(false);
            Alert.alert("Lỗi", "Không mở được camera.");
          }}
        />
        <Button label={busy ? "Đang chụp…" : "Chụp"} onPress={() => void shoot()} disabled={!ready || busy} />
        <Button label="Đóng camera" variant="outline" onPress={() => setOpen(false)} />
      </View>
    );
  }

  return (
    <View style={styles.wrap}>
      {photo ? (
        <Image source={{ uri: photo.uri }} style={styles.view} resizeMode="contain" accessibilityLabel="Ảnh giấy tờ đã chụp" />
      ) : (
        <Txt size={13} color={colors.chuPhu}>Chụp rõ thẻ học sinh, sinh viên hoặc giấy xác nhận.</Txt>
      )}
      {!device ? <Txt size={13} color={colors.tuChoi}>Máy này không có camera dùng được.</Txt> : null}
      <Button label={photo ? "Chụp lại" : "Chụp ảnh giấy tờ"} variant="outline" onPress={() => void start()} disabled={!device} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  view: { width: "100%", aspectRatio: 3 / 4, borderRadius: radii.input, overflow: "hidden", backgroundColor: "#0B1310" },
});

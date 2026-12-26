import React, { useCallback, useRef, useState } from "react";
import { Image, Linking, Pressable, StyleSheet, View } from "react-native";
import * as FileSystem from "expo-file-system";
import { useFocusEffect } from "expo-router";
import { Camera, useCameraDevice, useCameraPermission } from "react-native-vision-camera";
import { colors, radii } from "@ticketbus/tokens";
import { Button, Icon, Txt } from "@ticketbus/ui-mobile";

export interface DocumentPhoto {
  uri: string;
}

export const photoBase64 = (photo: DocumentPhoto) =>
  FileSystem.readAsStringAsync(photo.uri, { encoding: FileSystem.EncodingType.Base64 });

/** Ảnh giấy tờ không để lại trên máy. */
export const discardPhoto = (photo: DocumentPhoto) =>
  void FileSystem.deleteAsync(photo.uri, { idempotent: true }).catch(() => undefined);

/** Chụp hộ giấy tờ (X1), xem lại, chụp lại; cùng cách chụp với App Hành khách. */
export function DocumentCamera({
  photo,
  onChange,
}: {
  photo: DocumentPhoto | null;
  onChange: (p: DocumentPhoto | null) => void;
}) {
  const camera = useRef<Camera>(null);
  const device = useCameraDevice("back");
  const { hasPermission, requestPermission } = useCameraPermission();
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(useCallback(() => () => setOpen(false), []));

  const start = async () => {
    setError(null);
    if (!hasPermission && !(await requestPermission())) {
      setError("Chưa được dùng camera. Bật quyền Camera trong Cài đặt rồi thử lại.");
      void Linking.openSettings();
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
      setError("Không chụp được ảnh. Thử lại.");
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
            setError("Không mở được camera.");
          }}
        />
        <Button label={busy ? "Đang chụp…" : "Chụp"} disabled={!ready || busy} onPress={() => void shoot()} />
        <Button label="Đóng camera" variant="outline" onPress={() => setOpen(false)} />
      </View>
    );
  }

  return (
    <View style={styles.wrap}>
      {photo ? (
        <>
          <Image
            source={{ uri: photo.uri }}
            style={styles.view}
            resizeMode="contain"
            accessibilityLabel="Ảnh giấy tờ đã chụp"
          />
          <Button label="Chụp lại" variant="outline" onPress={() => void start()} />
        </>
      ) : (
        <Pressable style={styles.empty} disabled={!device} accessibilityRole="button" onPress={() => void start()}>
          <Icon name="cam" size={36} color={colors.xanhXeBuyt} />
          <Txt weight="semibold" size={16} color={colors.xanhXeBuyt}>
            {device ? "Bấm để chụp giấy tờ" : "Máy này không có camera dùng được"}
          </Txt>
        </Pressable>
      )}
      {error ? (
        <Txt size={13} color={colors.tuChoi}>
          {error}
        </Txt>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  view: { width: "100%", height: 300, borderRadius: radii.input, overflow: "hidden", backgroundColor: colors.xanhDongCo },
  empty: {
    height: 240,
    borderRadius: radii.input,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: colors.xanhXeBuyt,
    backgroundColor: colors.khoiNen,
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
});

import React, { useCallback, useRef, useState } from "react";
import { Linking, StyleSheet, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { Camera, useCameraDevice, useCameraFormat, useCameraPermission, useCodeScanner } from "react-native-vision-camera";
import { parseCccdQr, type ParsedCccd } from "@ticketbus/api-client";
import { colors, radii } from "@ticketbus/tokens";
import { Button, GlassPanel, Icon, Txt } from "@ticketbus/ui-mobile";

/**
 * Quét QR trên CCCD gốc (X2 / BUG-085).
 * Tự bóc tách Họ tên, Ngày sinh, Quê quán, Số CCCD (trên RAM) để điền nhanh biểu mẫu tại quầy;
 * không lưu số CCCD thô xuống đĩa.
 */
export function CccdScanner({
  disabled,
  onRaw,
  onParsed,
}: {
  disabled?: boolean;
  onRaw: (raw: string) => void;
  onParsed?: (info: ParsedCccd) => void;
}) {
  const { hasPermission, requestPermission } = useCameraPermission();
  const device = useCameraDevice("back");
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const done = useRef(false);

  useFocusEffect(useCallback(() => () => setOpen(false), []));

  const [running, setRunning] = useState(false);
  // QR trên CCCD chỉ khoảng 2 cm nên cần 1080p (scripts/patch-vision-camera.mjs)
  const format = useCameraFormat(device, [{ videoResolution: { width: 1920, height: 1080 } }, { photoAspectRatio: 16 / 9 }]);
  const scanner = useCodeScanner({
    codeTypes: ["qr"],
    onCodeScanned: (codes) => {
      // QR CCCD có dạng "số|số cũ|họ tên|ngày sinh|..."; mã khác thì bỏ qua
      const raw = codes.find((c) => (c.value ?? "").split("|").length >= 4)?.value;
      if (!raw || done.current) return;
      done.current = true;
      setOpen(false);
      const parsed = parseCccdQr(raw);
      if (parsed && onParsed) onParsed(parsed);
      onRaw(raw);
    },
  });

  const start = async () => {
    if (!hasPermission && !(await requestPermission())) {
      void Linking.openSettings();
      return;
    }
    done.current = false;
    setFailed(false);
    setOpen(true);
  };

  if (open && device) {
    return (
      <View style={styles.wrap}>
        <Camera
          style={styles.view}
          device={device}
          format={format}
          // Mức phóng đặt trước khi camera chạy bị thư viện bỏ qua
          zoom={running ? Math.min(device.neutralZoom * 2, device.maxZoom) : device.neutralZoom}
          onStarted={() => setRunning(true)}
          onStopped={() => setRunning(false)}
          isActive
          codeScanner={scanner}
          androidPreviewViewType="texture-view"
          onError={() => {
            setOpen(false);
            setFailed(true);
          }}
        />
        <Button variant="outline" label="Đóng camera" onPress={() => setOpen(false)} />
      </View>
    );
  }

  return (
    <GlassPanel style={styles.panel}>
      <Icon name="qr" size={64} color={colors.trangNga} />
      <Txt weight="bold" size={20} color={colors.trangNga} align="center">
        Quét QR trên CCCD gốc
      </Txt>
      {!device || failed ? (
        <Txt size={14} color={colors.vangDong} align="center">
          Không mở được camera trên máy này.
        </Txt>
      ) : null}
      <Button variant="accent" label="Mở camera quét" disabled={disabled || !device} onPress={() => void start()} />
    </GlassPanel>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  view: { width: "100%", height: 320, borderRadius: radii.input, overflow: "hidden", backgroundColor: colors.xanhDongCo },
  panel: { minHeight: 340, alignItems: "center", justifyContent: "center", gap: 14, padding: 22 },
});

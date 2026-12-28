import React, { useCallback, useRef, useState } from "react";
import { Linking, StyleSheet, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { Camera, useCameraDevice, useCameraFormat, useCameraPermission, useCodeScanner } from "react-native-vision-camera";
import { colors, radii } from "@ticketbus/tokens";
import { Button, Txt } from "@ticketbus/ui-mobile";

/**
 * Quét mã QR động của khách tại quầy.
 * Không lưu hay ghi log chuỗi QR; đóng camera ngay khi nhận được một mã.
 */
export function QrScanner({
  disabled,
  onQr,
}: {
  disabled?: boolean;
  onQr: (raw: string) => void;
}) {
  const { hasPermission, requestPermission } = useCameraPermission();
  const device = useCameraDevice("back");
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [running, setRunning] = useState(false);
  const done = useRef(false);

  useFocusEffect(useCallback(() => () => setOpen(false), []));

  const format = useCameraFormat(device, [{ videoResolution: { width: 1920, height: 1080 } }, { photoAspectRatio: 16 / 9 }]);
  const scanner = useCodeScanner({
    codeTypes: ["qr"],
    onCodeScanned: (codes) => {
      const raw = codes.find((c) => Boolean(c.value && c.value.trim()))?.value;
      if (!raw || done.current) return;
      done.current = true;
      setOpen(false);
      onQr(raw);
    },
  });

  const start = async () => {
    if (disabled) return;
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
          zoom={running ? Math.min(device.neutralZoom * 1.5, device.maxZoom) : device.neutralZoom}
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
    <View style={styles.idle}>
      {!device || failed ? (
        <Txt size={13} color={colors.chuPhu} align="center">
          Không mở được camera trên máy này.
        </Txt>
      ) : null}
      <Button
        variant="outline"
        label="Quét QR động của khách"
        disabled={disabled || !device}
        onPress={() => void start()}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  view: { width: "100%", height: 280, borderRadius: radii.input, overflow: "hidden", backgroundColor: colors.xanhDongCo },
  idle: { gap: 6 },
});

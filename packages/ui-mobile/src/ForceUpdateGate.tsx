import React, { useCallback, useEffect, useState } from "react";
import { AppState, Linking, StyleSheet, View } from "react-native";
import { colors } from "@ticketbus/tokens";
import { Button } from "./Button";
import { Icon } from "./Icon";
import { Txt } from "./typography";

export interface AppVersionResponse {
  app: string;
  latest_version: string;
  min_supported_version: string;
  force_update: boolean;
  download_url: string;
  release_notes?: string;
}

/** So sánh SemVer dạng x.y.z; trả về < 0 nếu a < b, 0 nếu bằng, > 0 nếu a > b. */
export function compareSemver(a: string, b: string): number {
  const pa = a.split(".").map((n) => parseInt(n, 10) || 0);
  const pb = b.split(".").map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * Kiểm tra phiên bản bắt buộc (Force Update) dùng chung cho cả 4 app Android.
 * - Mất mạng / lỗi máy chủ thì bỏ qua (không khóa người dùng offline).
 * - Khi `defer=true` (vd POS đang mở ca hoặc còn hàng đợi offline chưa gửi), tạm hoãn khóa để không mất lượt.
 */
export function ForceUpdateGate({
  app,
  currentVersion,
  baseUrl,
  defer = false,
}: {
  app: "passenger" | "pos" | "counter" | "staff";
  currentVersion: string;
  baseUrl: string;
  defer?: boolean;
}) {
  const [required, setRequired] = useState<AppVersionResponse | null>(null);
  const [checking, setChecking] = useState(false);

  const check = useCallback(async () => {
    if (!baseUrl) return;
    setChecking(true);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
      const res = await fetch(
        `${baseUrl.replace(/\/+$/, "")}/api/v1/app-version?app_name=${encodeURIComponent(app)}`,
        { signal: controller.signal },
      );
      if (!res.ok) return;
      const info = (await res.json()) as AppVersionResponse;
      const belowMin = compareSemver(currentVersion, info.min_supported_version) < 0;
      const forcedLatest = info.force_update && compareSemver(currentVersion, info.latest_version) < 0;
      if (belowMin || forcedLatest) setRequired(info);
      else setRequired(null);
    } catch {
      // Mất mạng hoặc server chưa phản hồi: không khóa ứng dụng
    } finally {
      clearTimeout(timer);
      setChecking(false);
    }
  }, [app, baseUrl, currentVersion]);

  useEffect(() => {
    void check();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void check();
    });
    return () => sub.remove();
  }, [check]);

  if (!required || defer) return null;

  const fullDownloadUrl = required.download_url.startsWith("http")
    ? required.download_url
    : `${baseUrl.replace(/\/+$/, "")}${required.download_url}`;

  return (
    <View style={styles.backdrop} accessibilityViewIsModal>
      <View style={styles.card}>
        <Icon name="warn" size={44} color={colors.vangDong} />
        <Txt weight="bold" size={22} color={colors.trangNga} align="center">
          Cần cập nhật phiên bản mới
        </Txt>
        <Txt size={15} color={colors.trangNga} align="center">
          Phiên bản hiện tại ({currentVersion}) đã ngừng hỗ trợ. Phiên bản mới nhất: {required.latest_version}.
        </Txt>
        {required.release_notes ? (
          <Txt size={14} color={colors.vangDong} align="center">
            {required.release_notes}
          </Txt>
        ) : null}
        <View style={styles.actions}>
          <Button
            variant="accent"
            label="Tải bản cập nhật (APK)"
            onPress={() => void Linking.openURL(fullDownloadUrl)}
          />
          <Button
            variant="onDark"
            label="Kiểm tra lại"
            loading={checking}
            onPress={() => void check()}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: colors.xanhDongCo,
    justifyContent: "center",
    padding: 24,
    zIndex: 9999,
  },
  card: {
    gap: 14,
    alignItems: "center",
    padding: 24,
    borderRadius: 24,
    backgroundColor: colors.xanhXeBuyt,
  },
  actions: {
    alignSelf: "stretch",
    gap: 10,
    marginTop: 8,
  },
});

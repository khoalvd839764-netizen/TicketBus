import React, { useState } from "react";
import { Linking, Pressable, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { useKeepAwake } from "expo-keep-awake";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, Txt } from "@ticketbus/ui-mobile";
import { useBack } from "../features/common/ui";
import { ExitReaderSetup } from "../features/exit-reader/ExitReaderSetup";
import { Resting, Result, Stopped, Waiting } from "../features/exit-reader/ReaderViews";
import { useExitReader } from "../features/exit-reader/useExitReader";
import { directionName } from "../lib/stops";

/** Đầu đọc cửa ra (P1–P6, Q1–Q5). Không bao giờ hiện Đỏ chặn khách xuống. */
export default function ExitReaderScreen() {
  // Đầu đọc gắn trên xe, không ai chạm để mở sáng lại
  useKeepAwake();
  const router = useRouter();
  const reader = useExitReader();
  const [showRejected, setShowRejected] = useState(false);
  const { phase, current } = reader;

  // Máy đã là đầu đọc thì không lùi về đăng nhập soát vé
  useBack(() => {
    if (phase !== "setup") return true;
    router.replace("/");
    return true;
  });

  if (phase === "loading") {
    return (
      <View style={styles.blank}>
        {reader.error ? (
          <Txt color={colors.trangNga} align="center">
            {reader.error}
          </Txt>
        ) : null}
      </View>
    );
  }
  if (phase === "setup") {
    return reader.canBind ? <ExitReaderSetup onBind={reader.bind} onCancel={() => router.replace("/")} /> : <View style={styles.blank} />;
  }
  if (phase === "suspended") {
    return (
      <Stopped
        title="Máy đang tạm khóa"
        message={`Máy đang tạm khóa, liên hệ IT.${reader.pendingCount ? `\nCòn ${reader.pendingCount} lượt chưa gửi, vẫn giữ trên máy.` : ""}`}
        onRetry={() => void reader.retry()}
      />
    );
  }
  if (phase === "revoked") {
    return (
      <Stopped
        title="Đầu đọc đã ngừng hoạt động"
        message={`Máy đã bị thu hồi. Liên hệ IT đơn vị.${reader.pendingCount ? `\nCòn ${reader.pendingCount} lượt chưa gửi, vẫn giữ trên máy.` : ""}`}
        onRetry={() => void reader.retry()}
      />
    );
  }
  if (phase === "connecting") {
    return <Stopped title="Đang kết nối đầu đọc" message={reader.error ?? "Cần có mạng cho lần đăng nhập đầu."} onRetry={() => void reader.retry()} />;
  }

  const item = current?.item;
  return (
    <View style={styles.flex}>
      {reader.resting && item ? (
        <Resting routeRef={item.route_ref} direction={current.direction} flat={item.fare_mode === "FLAT"} offline={reader.offline} />
      ) : (
        <Waiting
          title={item ? `${item.route_ref}${current.direction ? `, ${directionName(current.direction)}` : ""}` : reader.plate || "Đầu đọc cửa ra"}
          offline={reader.offline}
          onPillPress={() => setShowRejected((v) => !v)}
          hasSchedule={!!item}
          stopName={reader.stopName}
          tooSmall={reader.tooSmall}
          pendingCount={reader.pendingCount}
          cameraActive={reader.permissionsAsked}
          onCode={reader.onCode}
          onFrame={reader.onFrame}
          banners={
            <>
              {reader.locationDenied ? (
                <View style={styles.banner}>
                  <Alert tone="chan" title="Chưa được dùng vị trí" message="Không biết trạm thì khách không được hoàn tiền." />
                  <Button compact variant="accent" label="Mở cài đặt" onPress={() => void Linking.openSettings()} />
                </View>
              ) : null}
              {reader.error ? <Alert tone="chan" title="Cảnh báo" message={reader.error} /> : null}
            </>
          }
        >
          {showRejected && reader.rejected.length > 0 ? (
            <View style={styles.rejected}>
              <Txt weight="bold" size={13} color={colors.vangDong}>
                Sự kiện bị từ chối ({reader.rejected.length}), chờ IT kiểm tra:
              </Txt>
              {reader.rejected.slice(0, 3).map((r) => (
                <Txt key={r.event_id} size={12} color={colors.trangNga}>
                  #{r.device_seq}: {r.reject_code}
                </Txt>
              ))}
            </View>
          ) : null}
          {__DEV__ ? <Button compact variant="onDark" label="Thử chạm thẻ (API)" onPress={() => reader.onCard("DEV-READER-01")} /> : null}
        </Waiting>
      )}
      {reader.view ? (
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={reader.dismissView}
          accessibilityRole="button"
          accessibilityLabel="Chạm để tắt kết quả và quét khách tiếp theo"
        >
          <Result view={reader.view} appExit={!item || item.exit_methods.includes("APP")} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  blank: { flex: 1, backgroundColor: colors.xanhDongCo, justifyContent: "center", padding: 24 },
  banner: { gap: 8, marginTop: 8 },
  rejected: { padding: 12, borderRadius: 14, backgroundColor: colors.xanhDongCo, gap: 4 },
});

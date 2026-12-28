import React, { useState } from "react";
import { Image, Modal, Pressable, StyleSheet, View } from "react-native";
import type { RecordAttachment } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { Button, Txt } from "@ticketbus/ui-mobile";

function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}

function blobToDataUri(blob: Blob, fallbackType: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = typeof reader.result === "string" ? reader.result : "";
      if (res.startsWith("data:")) {
        resolve(res);
      } else {
        reject(new Error("Không đọc được dữ liệu ảnh."));
      }
    };
    reader.onerror = () => reject(new Error("Không đọc được dữ liệu ảnh."));
    reader.readAsDataURL(blob.type ? blob : new Blob([blob], { type: fallbackType }));
  });
}

/** Xem lại ảnh đính kèm: tải qua API kèm token, giữ trong bộ nhớ, không ghi ra thư viện máy. */
export function AttachmentViewer({
  attachments,
  loadBlob,
}: {
  attachments: RecordAttachment[];
  loadBlob: (attachmentId: string) => Promise<Blob>;
}) {
  const [loaded, setLoaded] = useState<Record<string, string>>({});
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [previewUri, setPreviewUri] = useState<string | null>(null);

  if (!attachments.length) return null;

  const open = async (att: RecordAttachment) => {
    if (loaded[att.id]) {
      setPreviewUri(loaded[att.id]);
      return;
    }
    setLoadingId(att.id);
    setError(null);
    try {
      const blob = await loadBlob(att.id);
      const dataUri = await blobToDataUri(blob, att.content_type);
      setLoaded((prev) => ({ ...prev, [att.id]: dataUri }));
      setPreviewUri(dataUri);
    } catch {
      setError("Không tải được ảnh đính kèm.");
    } finally {
      setLoadingId(null);
    }
  };

  return (
    <View style={styles.wrap}>
      <Txt size={12} weight="semibold" color={colors.chuPhu}>
        Ảnh đính kèm ({attachments.length})
      </Txt>
      <View style={styles.row}>
        {attachments.map((att, idx) => (
          <Pressable
            key={att.id}
            style={styles.chip}
            onPress={() => void open(att)}
            disabled={loadingId === att.id}
            accessibilityRole="button"
          >
            {loaded[att.id] ? (
              <Image source={{ uri: loaded[att.id] }} style={styles.thumb} resizeMode="cover" />
            ) : (
              <Txt size={12} weight="semibold" color={colors.xanhXeBuyt}>
                {loadingId === att.id ? "Đang tải…" : `Ảnh ${idx + 1} (${formatByteSize(att.byte_size)})`}
              </Txt>
            )}
          </Pressable>
        ))}
      </View>
      {error ? (
        <Txt size={12} color={colors.tuChoi}>
          {error}
        </Txt>
      ) : null}
      <Modal visible={Boolean(previewUri)} transparent animationType="fade" onRequestClose={() => setPreviewUri(null)}>
        <Pressable style={styles.modalBg} onPress={() => setPreviewUri(null)}>
          {previewUri ? <Image source={{ uri: previewUri }} style={styles.fullImg} resizeMode="contain" /> : null}
          <Button label="Đóng" variant="onDark" compact onPress={() => setPreviewUri(null)} />
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6, marginTop: 6 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    minHeight: 40,
    minWidth: 72,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.duongKe,
    backgroundColor: colors.khoiNen,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  thumb: { width: 64, height: 64, borderRadius: 8 },
  modalBg: {
    flex: 1,
    backgroundColor: "rgba(6, 20, 14, 0.92)",
    padding: 20,
    justifyContent: "center",
    gap: 14,
  },
  fullImg: { width: "100%", height: "75%" },
});

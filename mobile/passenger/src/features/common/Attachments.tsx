import React, { useEffect, useRef, useState } from "react";
import { Alert, Image, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import * as FileSystem from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import { Camera, useCameraDevice, useCameraPermission } from "react-native-vision-camera";
import type { RecordAttachment } from "@ticketbus/api-client";
import { colors, radii } from "@ticketbus/tokens";
import { Button, Txt } from "@ticketbus/ui-mobile";
import { compressImage } from "./compressImage";
import {
  formatByteSize,
  isPickerCacheUri,
  MAX_ATTACHMENT_COUNT,
  MAX_ATTACHMENT_TOTAL_BYTES,
  totalAttachmentBytes,
  validateAttachments,
} from "../../logic/attachments";

export interface LocalAttachment {
  id: string;
  uri: string;
  base64: string;
  byteSize: number;
}

export function discardLocalAttachment(att: LocalAttachment) {
  void FileSystem.deleteAsync(att.uri, { idempotent: true }).catch(() => undefined);
}

/** Chỉ xóa bản tạm expo-image-picker chép vào cache, không bao giờ xóa ảnh gốc trong thư viện. */
function cleanupPickerTemp(uri: string) {
  if (isPickerCacheUri(uri, FileSystem.cacheDirectory)) {
    void FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
  }
}

/** Chụp ảnh minh chứng hoặc chọn từ thư viện (tối đa 5 ảnh, tổng 7 MB sau khi nén). */
export function AttachmentPicker({
  items,
  onChange,
}: {
  items: LocalAttachment[];
  onChange: (next: LocalAttachment[]) => void;
}) {
  const camera = useRef<Camera>(null);
  const device = useCameraDevice("back");
  const { hasPermission, requestPermission } = useCameraPermission();
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [previewUri, setPreviewUri] = useState<string | null>(null);
  const busyRef = useRef(false);
  const mountedRef = useRef(true);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const usedBytes = totalAttachmentBytes(items);
  const remaining = MAX_ATTACHMENT_COUNT - items.length;

  const openCamera = async () => {
    if (busyRef.current) return;
    if (MAX_ATTACHMENT_COUNT - itemsRef.current.length <= 0) {
      Alert.alert("Đã đủ ảnh", `Tối đa ${MAX_ATTACHMENT_COUNT} ảnh mỗi lần gửi.`);
      return;
    }
    if (!hasPermission && !(await requestPermission())) {
      if (!mountedRef.current) return;
      Alert.alert("Chưa được dùng camera", "Bật quyền Camera cho ứng dụng trong Cài đặt rồi thử lại.", [
        { text: "Đóng", style: "cancel" },
        { text: "Mở cài đặt", onPress: () => void Linking.openSettings() },
      ]);
      return;
    }
    if (!mountedRef.current) return;
    setReady(false);
    setOpen(true);
  };

  /** Nén từng ảnh rồi thêm vào danh sách; ảnh nào không đạt thì bỏ ảnh đó và nói lý do. */
  const addImages = async (sources: Array<{ uri: string; width: number; height: number }>) => {
    const current = itemsRef.current;
    const avail = Math.max(0, MAX_ATTACHMENT_COUNT - current.length);
    const take = sources.slice(0, avail);
    const extra = sources.slice(avail);
    extra.forEach((s) => cleanupPickerTemp(s.uri));

    const next = [...current];
    const added: LocalAttachment[] = [];
    let problem: string | null = extra.length > 0 ? `Tối đa ${MAX_ATTACHMENT_COUNT} ảnh mỗi lần gửi.` : null;

    for (const src of take) {
      if (!mountedRef.current) {
        cleanupPickerTemp(src.uri);
        continue;
      }
      try {
        const img = await compressImage(src.uri, src.width, src.height);
        if (!mountedRef.current) {
          void FileSystem.deleteAsync(img.uri, { idempotent: true }).catch(() => undefined);
          continue;
        }
        const err = validateAttachments(next, img.byteSize);
        if (err) {
          problem = err;
          void FileSystem.deleteAsync(img.uri, { idempotent: true }).catch(() => undefined);
          continue;
        }
        const att: LocalAttachment = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, ...img };
        next.push(att);
        added.push(att);
      } catch {
        problem = "Có ảnh không đọc được. Thử ảnh khác.";
      } finally {
        cleanupPickerTemp(src.uri);
      }
    }
    if (!mountedRef.current) {
      added.forEach(discardLocalAttachment);
      return;
    }
    if (added.length > 0) {
      itemsRef.current = next;
      onChangeRef.current(next);
    }
    if (problem) Alert.alert("Không thêm được ảnh", problem);
  };

  const addImagesRef = useRef(addImages);
  addImagesRef.current = addImages;

  // Android có thể đóng app khi đang mở bộ chọn ảnh; mở lại thì lấy kết quả đang chờ.
  useEffect(() => {
    if (Platform.OS !== "android") return;
    let active = true;
    void ImagePicker.getPendingResultAsync()
      .then(async (results) => {
        if (!active || !results?.length) return;
        const assets = results.flatMap((r) => ("canceled" in r && !r.canceled && r.assets ? r.assets : []));
        if (!assets.length) return;
        busyRef.current = true;
        if (mountedRef.current) setBusy(true);
        try {
          await addImagesRef.current(assets);
        } finally {
          busyRef.current = false;
          if (mountedRef.current) setBusy(false);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const pickFromLibrary = async () => {
    if (busyRef.current) return;
    const avail = MAX_ATTACHMENT_COUNT - itemsRef.current.length;
    if (avail <= 0) {
      Alert.alert("Đã đủ ảnh", `Tối đa ${MAX_ATTACHMENT_COUNT} ảnh mỗi lần gửi.`);
      return;
    }
    busyRef.current = true;
    setBusy(true);
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsMultipleSelection: avail > 1,
        selectionLimit: avail,
        quality: 1,
      });
      if (!res.canceled && res.assets?.length) await addImagesRef.current(res.assets);
    } catch {
      if (mountedRef.current) Alert.alert("Lỗi", "Không mở được thư viện ảnh. Thử lại.");
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };

  const shoot = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    let uri: string | null = null;
    try {
      const shot = await camera.current?.takeSnapshot({ quality: 95 });
      if (!shot) {
        if (mountedRef.current) Alert.alert("Lỗi", "Không chụp được ảnh. Thử lại.");
        return;
      }
      uri = shot.path.startsWith("file://") ? shot.path : `file://${shot.path}`;
      await addImagesRef.current([{ uri, width: shot.width, height: shot.height }]);
      if (mountedRef.current) setOpen(false);
    } catch {
      if (mountedRef.current) Alert.alert("Lỗi", "Không chụp được ảnh. Thử lại.");
    } finally {
      if (uri) void FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
      busyRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };

  const remove = (id: string) => {
    const target = items.find((x) => x.id === id);
    if (target) discardLocalAttachment(target);
    onChange(items.filter((x) => x.id !== id));
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.head}>
        <Txt weight="semibold" size={14}>
          Ảnh minh chứng ({items.length}/{MAX_ATTACHMENT_COUNT})
        </Txt>
        <Txt size={12} color={colors.chuPhu}>
          {formatByteSize(usedBytes)} / {formatByteSize(MAX_ATTACHMENT_TOTAL_BYTES)}
        </Txt>
      </View>
      <Txt size={12} color={colors.chuPhu}>
        Tối đa {MAX_ATTACHMENT_COUNT} ảnh. Ảnh được thu nhỏ trước khi gửi, vẫn đọc được chữ.
      </Txt>
      {items.length > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.thumbRow}>
          {items.map((att, idx) => (
            <View key={att.id} style={styles.thumbBox}>
              <Pressable onPress={() => setPreviewUri(att.uri)} accessibilityLabel={`Xem ảnh ${idx + 1}`}>
                <Image source={{ uri: att.uri }} style={styles.thumb} resizeMode="cover" />
              </Pressable>
              <Pressable
                style={styles.removeBtn}
                onPress={() => remove(att.id)}
                accessibilityRole="button"
                accessibilityLabel={`Bỏ ảnh ${idx + 1}`}
              >
                <Txt size={12} weight="bold" color={colors.trangNga}>
                  ×
                </Txt>
              </Pressable>
              <Txt size={11} color={colors.chuPhu} align="center">
                {formatByteSize(att.byteSize)}
              </Txt>
            </View>
          ))}
        </ScrollView>
      ) : null}
      {open && device ? (
        <View style={styles.camWrap}>
          <Camera
            ref={camera}
            style={styles.camView}
            device={device}
            isActive
            androidPreviewViewType="texture-view"
            onInitialized={() => setReady(true)}
            onError={() => {
              setOpen(false);
              Alert.alert("Lỗi", "Không mở được camera.");
            }}
          />
          <Button label={busy ? "Đang chụp…" : "Chụp ảnh"} onPress={() => void shoot()} disabled={!ready || busy} />
          <Button label="Đóng camera" variant="outline" compact onPress={() => setOpen(false)} />
        </View>
      ) : (
        <View style={styles.actions}>
          <Button
            label={items.length ? "Chụp thêm ảnh" : "Chụp ảnh minh chứng"}
            variant="outline"
            compact
            disabled={!device || busy || remaining <= 0}
            onPress={() => void openCamera()}
          />
          <Button
            label={busy ? "Đang xử lý ảnh…" : "Chọn từ thư viện"}
            variant="outline"
            compact
            disabled={busy || remaining <= 0}
            onPress={() => void pickFromLibrary()}
          />
        </View>
      )}
      {!device ? <Txt size={12} color={colors.tuChoi}>Máy này không có camera dùng được.</Txt> : null}
      <Modal visible={Boolean(previewUri)} transparent animationType="fade" onRequestClose={() => setPreviewUri(null)}>
        <Pressable style={styles.modalBg} onPress={() => setPreviewUri(null)}>
          {previewUri ? <Image source={{ uri: previewUri }} style={styles.fullImg} resizeMode="contain" /> : null}
          <Button label="Đóng" variant="onDark" compact onPress={() => setPreviewUri(null)} />
        </Pressable>
      </Modal>
    </View>
  );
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

/** Xem lại ảnh đã đính kèm (tải bằng API có token, chỉ giữ trong bộ nhớ, không ghi ra thư viện máy). */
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
    <View style={styles.viewerWrap}>
      <Txt size={12} weight="semibold" color={colors.chuPhu}>
        Ảnh đính kèm ({attachments.length})
      </Txt>
      <View style={styles.viewerRow}>
        {attachments.map((att, idx) => (
          <Pressable
            key={att.id}
            style={styles.viewerChip}
            onPress={() => void open(att)}
            disabled={loadingId === att.id}
            accessibilityRole="button"
          >
            {loaded[att.id] ? (
              <Image source={{ uri: loaded[att.id] }} style={styles.viewerThumb} resizeMode="cover" />
            ) : (
              <Txt size={12} weight="semibold" color={colors.xanhXeBuyt}>
                {loadingId === att.id ? "Đang tải…" : `Ảnh ${idx + 1} (${formatByteSize(att.byte_size)})`}
              </Txt>
            )}
          </Pressable>
        ))}
      </View>
      {error ? <Txt size={12} color={colors.tuChoi}>{error}</Txt> : null}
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
  wrap: { gap: 8 },
  head: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  thumbRow: { gap: 10, paddingVertical: 4 },
  thumbBox: { width: 78, gap: 3 },
  thumb: { width: 78, height: 78, borderRadius: 10, backgroundColor: colors.khoiNen },
  removeBtn: {
    position: "absolute",
    top: -6,
    right: -6,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.tuChoi,
    alignItems: "center",
    justifyContent: "center",
  },
  actions: { gap: 8 },
  camWrap: { gap: 8 },
  camView: { width: "100%", aspectRatio: 3 / 4, borderRadius: radii.input, overflow: "hidden", backgroundColor: "#0B1310" },
  viewerWrap: { gap: 6, marginTop: 4 },
  viewerRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  viewerChip: {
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
  viewerThumb: { width: 64, height: 64, borderRadius: 8 },
  modalBg: {
    flex: 1,
    backgroundColor: "rgba(6, 20, 14, 0.92)",
    padding: 20,
    justifyContent: "center",
    gap: 14,
  },
  fullImg: { width: "100%", height: "75%" },
});

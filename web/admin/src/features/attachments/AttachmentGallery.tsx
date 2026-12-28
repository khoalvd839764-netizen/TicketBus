import React, { useMemo, useState } from "react";
import { MAX_ATTACHMENTS_PER_ENTITY, MAX_ATTACHMENTS_TOTAL_BYTES, type RecordAttachment } from "@ticketbus/api-client";
import { Modal } from "../../components";
import { useBlobUrl } from "../useBlobUrl";

const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_BYTES = 5 * 1024 * 1024;

export interface AttachmentGalleryProps {
  attachments?: RecordAttachment[];
  loadBlob: (attachmentId: string) => Promise<Blob>;
  label?: string;
}

function AttachmentThumb({
  attachment,
  loadBlob,
  onOpen,
}: {
  attachment: RecordAttachment;
  loadBlob: (attachmentId: string) => Promise<Blob>;
  onOpen: (url: string) => void;
}) {
  const loader = useMemo(() => () => loadBlob(attachment.id), [loadBlob, attachment.id]);
  const { url, error } = useBlobUrl(loader, "Không tải được ảnh đính kèm.");

  if (error) {
    return (
      <span
        className="tb-muted"
        style={{
          display: "inline-flex",
          alignItems: "center",
          padding: "4px 8px",
          border: "1px solid var(--mau-duong-ke)",
          borderRadius: 6,
          fontSize: 12,
        }}
      >
        Lỗi ảnh
      </span>
    );
  }
  if (!url) {
    return (
      <span
        className="tb-muted"
        style={{
          display: "inline-flex",
          width: 72,
          height: 54,
          alignItems: "center",
          justifyContent: "center",
          border: "1px solid var(--mau-duong-ke)",
          borderRadius: 6,
          fontSize: 12,
        }}
      >
        Đang tải…
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={() => onOpen(url)}
      style={{
        padding: 0,
        border: "1px solid var(--mau-duong-ke)",
        borderRadius: 6,
        overflow: "hidden",
        background: "transparent",
        cursor: "pointer",
        lineHeight: 0,
      }}
      title="Xem ảnh lớn"
    >
      <img src={url} alt="Ảnh đính kèm" style={{ width: 72, height: 54, objectFit: "cover", display: "block" }} />
    </button>
  );
}

/** Hiển thị danh sách ảnh đính kèm tải qua API có token (không lộ đường dẫn đĩa). */
export function AttachmentGallery({ attachments, loadBlob, label }: AttachmentGalleryProps) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  if (!attachments || attachments.length === 0) return null;

  return (
    <div style={{ marginTop: 6 }}>
      {label ? (
        <div className="tb-muted" style={{ fontSize: 12, marginBottom: 4 }}>
          {label} ({attachments.length})
        </div>
      ) : null}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {attachments.map((att) => (
          <AttachmentThumb key={att.id} attachment={att} loadBlob={loadBlob} onOpen={setPreviewUrl} />
        ))}
      </div>
      {previewUrl ? (
        <Modal title={label ?? "Ảnh đính kèm"} busy={false} onClose={() => setPreviewUrl(null)}>
          <div style={{ textAlign: "center" }}>
            <img
              src={previewUrl}
              alt="Xem ảnh đính kèm"
              style={{ maxWidth: "100%", maxHeight: "70vh", borderRadius: 6 }}
            />
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

const MAX_EDGE = 1600;

/** Thu nhỏ ảnh về cạnh dài 1600 px, JPEG; thiếu createImageBitmap thì gửi ảnh gốc nếu trong giới hạn. */
async function shrinkImage(file: File): Promise<Blob> {
  if (typeof createImageBitmap !== "function") return file;
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const ratio = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
    canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    // PNG trong suốt lưu thành JPEG sẽ có nền đen nếu không tô trắng trước
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    let blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.8));
    if (blob && blob.size > MAX_BYTES) {
      const smaller = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.6));
      if (smaller) blob = smaller;
    }
    return blob && (ratio < 1 || blob.size < file.size) ? blob : file;
  } finally {
    bitmap.close();
  }
}

export async function readSelectedImagesBase64(files: FileList | null): Promise<{
  images: string[];
  error: string | null;
}> {
  if (!files || files.length === 0) return { images: [], error: null };
  if (files.length > MAX_ATTACHMENTS_PER_ENTITY) {
    return { images: [], error: `Chỉ chọn tối đa ${MAX_ATTACHMENTS_PER_ENTITY} ảnh mỗi lần.` };
  }
  const list = Array.from(files);
  for (const f of list) {
    if (!ALLOWED_TYPES.has(f.type)) {
      return { images: [], error: "Chỉ nhận ảnh JPEG, PNG hoặc WebP." };
    }
  }
  let blobs: Blob[];
  try {
    blobs = await Promise.all(list.map(shrinkImage));
  } catch {
    return { images: [], error: "Có ảnh không đọc được. Hãy chọn ảnh khác." };
  }
  if (blobs.some((b) => b.size > MAX_BYTES)) {
    return { images: [], error: "Có ảnh vẫn quá 5 MB sau khi thu nhỏ. Hãy chọn ảnh khác." };
  }
  if (blobs.reduce((sum, b) => sum + b.size, 0) > MAX_ATTACHMENTS_TOTAL_BYTES) {
    return { images: [], error: "Tổng dung lượng ảnh mỗi lần gửi tối đa 7 MB." };
  }
  const images = await Promise.all(
    blobs.map(
      (f) =>
        new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const result = typeof reader.result === "string" ? reader.result : "";
            const idx = result.indexOf(",");
            resolve(idx >= 0 ? result.slice(idx + 1) : result);
          };
          reader.onerror = () => reject(new Error("Không đọc được tệp ảnh."));
          reader.readAsDataURL(f);
        }),
    ),
  );
  return { images, error: null };
}

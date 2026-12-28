export const MAX_ATTACHMENT_COUNT = 5;
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
export const MAX_ATTACHMENT_TOTAL_BYTES = 7 * 1024 * 1024;

/** Ảnh thu về cạnh dài này trước khi gửi: vẫn đọc được chữ in thường trên giấy A4, nặng khoảng vài trăm KB. */
export const IMAGE_MAX_EDGE = 1600;

/** Kích thước mới giữ đúng tỉ lệ; null khi ảnh đã đủ nhỏ hoặc không rõ kích thước (không phóng to). */
export function fitWithin(width: number, height: number, max = IMAGE_MAX_EDGE): { width: number } | { height: number } | null {
  if (!(width > 0) || !(height > 0) || Math.max(width, height) <= max) return null;
  return width >= height ? { width: max } : { height: max };
}

export interface AttachmentSize {
  byteSize: number;
}

export function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}

export function totalAttachmentBytes(items: AttachmentSize[]): number {
  return items.reduce((sum, x) => sum + Math.max(0, x.byteSize), 0);
}

/** Kiểm giới hạn trước khi thêm ảnh mới hoặc trước khi gửi. Trả null nếu hợp lệ. */
export function validateAttachments(items: AttachmentSize[], incomingBytes?: number): string | null {
  if (incomingBytes !== undefined) {
    if (items.length >= MAX_ATTACHMENT_COUNT) {
      return `Tối đa ${MAX_ATTACHMENT_COUNT} ảnh mỗi lần gửi.`;
    }
    if (incomingBytes <= 0) {
      return "Ảnh không hợp lệ hoặc trống.";
    }
    if (incomingBytes > MAX_ATTACHMENT_BYTES) {
      return `Mỗi ảnh tối đa ${MAX_ATTACHMENT_BYTES / (1024 * 1024)} MB.`;
    }
    if (totalAttachmentBytes(items) + incomingBytes > MAX_ATTACHMENT_TOTAL_BYTES) {
      return `Tổng dung lượng ảnh tối đa ${MAX_ATTACHMENT_TOTAL_BYTES / (1024 * 1024)} MB mỗi lần gửi.`;
    }
    return null;
  }
  if (items.length > MAX_ATTACHMENT_COUNT) {
    return `Tối đa ${MAX_ATTACHMENT_COUNT} ảnh mỗi lần gửi.`;
  }
  if (items.some((x) => x.byteSize > MAX_ATTACHMENT_BYTES)) {
    return `Mỗi ảnh tối đa ${MAX_ATTACHMENT_BYTES / (1024 * 1024)} MB.`;
  }
  if (totalAttachmentBytes(items) > MAX_ATTACHMENT_TOTAL_BYTES) {
    return `Tổng dung lượng ảnh tối đa ${MAX_ATTACHMENT_TOTAL_BYTES / (1024 * 1024)} MB mỗi lần gửi.`;
  }
  return null;
}

/** Ước lượng số byte thật từ chuỗi base64 (bỏ prefix data URI nếu có). */
export function base64ByteSize(raw: string): number {
  const clean = raw.replace(/^data:[^;]+;base64,/, "").replace(/\s+/g, "");
  if (!clean) return 0;
  const padding = clean.endsWith("==") ? 2 : clean.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((clean.length * 3) / 4) - padding);
}

/** Chỉ đúng với bản tạm do expo-image-picker chép vào thư mục cache của app; không bao giờ khớp ảnh gốc trong thư viện. */
export function isPickerCacheUri(uri: string, cacheDir: string | null | undefined): boolean {
  if (!uri || !cacheDir || !uri.startsWith("file://")) return false;
  const normCache = cacheDir.endsWith("/") ? cacheDir : `${cacheDir}/`;
  return uri.startsWith(normCache) && uri.includes("/ImagePicker/");
}

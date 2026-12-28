import * as FileSystem from "expo-file-system";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import { base64ByteSize, fitWithin, MAX_ATTACHMENT_BYTES } from "../../logic/attachments";

export interface CompressedImage {
  uri: string;
  base64: string;
  byteSize: number;
}

/**
 * Thu nhỏ và lưu lại thành JPEG trước khi gửi. Ảnh gốc của người dùng không bị đổi;
 * tệp mới không mang theo vị trí GPS và thông tin máy của ảnh gốc.
 */
export async function compressImage(uri: string, width: number, height: number): Promise<CompressedImage> {
  let size = fitWithin(width, height);
  let last: CompressedImage | null = null;
  const run = async (compress: number) => {
    const out = await manipulateAsync(uri, size ? [{ resize: size }] : [], {
      compress,
      format: SaveFormat.JPEG,
      base64: true,
    });
    const base64 = out.base64 ?? "";
    const next: CompressedImage = { uri: out.uri, base64, byteSize: base64ByteSize(base64) };
    if (last) void FileSystem.deleteAsync(last.uri, { idempotent: true }).catch(() => undefined);
    last = next;
    return { img: next, width: out.width, height: out.height };
  };
  try {
    let cur = await run(0.8);
    // Ảnh xoay theo EXIF có thể làm kích thước từ bộ chọn khác chiều thật sau khi giải mã
    const corrected = fitWithin(cur.width, cur.height);
    if (corrected) {
      size = corrected;
      cur = await run(0.8);
    }
    if (cur.img.byteSize > MAX_ATTACHMENT_BYTES) {
      cur = await run(0.6);
    }
    return cur.img;
  } catch (err) {
    if (last) void FileSystem.deleteAsync((last as CompressedImage).uri, { idempotent: true }).catch(() => undefined);
    throw err;
  }
}

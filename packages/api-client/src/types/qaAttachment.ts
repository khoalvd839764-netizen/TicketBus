export type AttachmentEntityType =
  | "SUPPORT_TICKET"
  | "SUPPORT_TICKET_MESSAGE"
  | "COMPLAINT"
  | "STAFF_ABSENCE";

export const MAX_ATTACHMENTS_PER_ENTITY = 5;
/** Tổng dung lượng ảnh mỗi lần gửi: gateway nhận tối đa 10 MB, base64 nặng thêm khoảng 1/3. */
export const MAX_ATTACHMENTS_TOTAL_BYTES = 7 * 1024 * 1024;

export interface RecordAttachment {
  id: string;
  content_type: "image/jpeg" | "image/png" | "image/webp";
  byte_size: number;
  created_at: string;
}

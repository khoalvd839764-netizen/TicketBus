import { MAX_ATTACHMENTS_PER_ENTITY, MAX_ATTACHMENTS_TOTAL_BYTES, type AttachmentEntityType, type RecordAttachment } from "../../types/qaAttachment";
import { fail, iso, notFound, type Endpoint } from "../core";

const MAX_BYTES = 5 * 1024 * 1024;

interface StoredMockAttachment {
  meta: RecordAttachment;
  entity_type: AttachmentEntityType;
  entity_id: string;
  ticket_id?: string;
  bytes: Uint8Array;
}

const store = new Map<string, StoredMockAttachment>();

function decodeBase64Bytes(raw: string): Uint8Array {
  const clean = raw.trim().replace(/^data:[^,]+,/, "").replace(/\s+/g, "");
  if (!clean) fail(422, "ATTACHMENT_INVALID_DATA", "Dữ liệu ảnh đính kèm trống.");
  let binary: string;
  try {
    binary = atob(clean);
  } catch {
    fail(422, "ATTACHMENT_INVALID_DATA", "Không đọc được dữ liệu ảnh đính kèm.");
  }
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  if (out.length === 0) fail(422, "ATTACHMENT_INVALID_DATA", "Dữ liệu ảnh đính kèm trống.");
  if (out.length > MAX_BYTES) fail(422, "ATTACHMENT_TOO_LARGE", "Mỗi ảnh đính kèm tối đa 5 MB.");
  return out;
}

function detectImageMime(bytes: Uint8Array): RecordAttachment["content_type"] {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  fail(422, "ATTACHMENT_INVALID_TYPE", "Chỉ nhận ảnh JPEG, PNG hoặc WebP.");
}

export function saveMockAttachments(
  entityType: AttachmentEntityType,
  entityId: string,
  imagesBase64: unknown,
  ticketId?: string,
): RecordAttachment[] {
  if (!Array.isArray(imagesBase64) || imagesBase64.length === 0) return [];
  if (imagesBase64.length > MAX_ATTACHMENTS_PER_ENTITY) {
    fail(422, "ATTACHMENT_LIMIT_EXCEEDED", `Mỗi mục chỉ đính kèm tối đa ${MAX_ATTACHMENTS_PER_ENTITY} ảnh.`);
  }
  const existing = Array.from(store.values()).filter(
    (x) => x.entity_type === entityType && x.entity_id === entityId,
  ).length;
  if (existing + imagesBase64.length > MAX_ATTACHMENTS_PER_ENTITY) {
    fail(422, "ATTACHMENT_LIMIT_EXCEEDED", `Mỗi mục chỉ đính kèm tối đa ${MAX_ATTACHMENTS_PER_ENTITY} ảnh.`);
  }
  const decoded = imagesBase64.map((raw) => {
    if (typeof raw !== "string") fail(422, "ATTACHMENT_INVALID_DATA", "Không đọc được dữ liệu ảnh đính kèm.");
    const bytes = decodeBase64Bytes(raw);
    return { bytes, contentType: detectImageMime(bytes) };
  });
  if (decoded.reduce((sum, d) => sum + d.bytes.length, 0) > MAX_ATTACHMENTS_TOTAL_BYTES) {
    fail(422, "ATTACHMENT_TOO_LARGE", "Tổng dung lượng ảnh mỗi lần gửi tối đa 7 MB.");
  }
  return decoded.map(({ bytes, contentType }) => {
    const id = `att-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const meta: RecordAttachment = {
      id,
      content_type: contentType,
      byte_size: bytes.length,
      created_at: iso(),
    };
    store.set(id, { meta, entity_type: entityType, entity_id: entityId, ticket_id: ticketId, bytes });
    return meta;
  });
}

function getStoredOr404(predicate: (item: StoredMockAttachment) => boolean, attachmentId: string): StoredMockAttachment {
  const item = store.get(attachmentId);
  if (!item || !predicate(item)) notFound("Ảnh đính kèm");
  return item;
}

export const qaAttachmentEndpoints: Endpoint[] = [
  {
    method: "GET",
    pattern: "/api/v1/admin/support-tickets/{ticket_id}/attachments/{attachment_id}",
    roles: ["IT", "MANAGER:COMPANY", "MANAGER:CENTER_CARE", "ADMIN"],
    handle: ({ state, params, auth }) => {
      const t = state.supportTickets.find((x) => x.id === params.ticket_id);
      if (!t || (!auth.has("ADMIN") && t.company_id !== auth.user.company_id)) notFound("Yêu cầu hỗ trợ");
      const item = getStoredOr404(
        (x) =>
          (x.entity_type === "SUPPORT_TICKET" && x.entity_id === params.ticket_id) ||
          (x.entity_type === "SUPPORT_TICKET_MESSAGE" && x.ticket_id === params.ticket_id),
        params.attachment_id,
      );
      return { content_type: item.meta.content_type, byte_size: item.meta.byte_size };
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/complaints/{complaint_id}/attachments/{attachment_id}",
    roles: ["MANAGER:CENTER_CARE", "ADMIN"],
    handle: ({ params }) => {
      const item = getStoredOr404(
        (x) => x.entity_type === "COMPLAINT" && x.entity_id === params.complaint_id,
        params.attachment_id,
      );
      return { content_type: item.meta.content_type, byte_size: item.meta.byte_size };
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/absences/{absence_id}/attachments/{attachment_id}",
    roles: ["MANAGER:COMPANY", "MANAGER:CENTER_OPS", "ADMIN"],
    handle: ({ params }) => {
      const item = getStoredOr404(
        (x) => x.entity_type === "STAFF_ABSENCE" && x.entity_id === params.absence_id,
        params.attachment_id,
      );
      return { content_type: item.meta.content_type, byte_size: item.meta.byte_size };
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/staff/support-tickets/{ticket_id}/attachments/{attachment_id}",
    roles: ["CREW", "CASHIER"],
    handle: ({ params }) => {
      const item = getStoredOr404(
        (x) =>
          (x.entity_type === "SUPPORT_TICKET" && x.entity_id === params.ticket_id) ||
          (x.entity_type === "SUPPORT_TICKET_MESSAGE" && x.ticket_id === params.ticket_id),
        params.attachment_id,
      );
      return { content_type: item.meta.content_type, byte_size: item.meta.byte_size };
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/staff/absences/{absence_id}/attachments/{attachment_id}",
    roles: ["CREW", "CASHIER"],
    handle: ({ params }) => {
      const item = getStoredOr404(
        (x) => x.entity_type === "STAFF_ABSENCE" && x.entity_id === params.absence_id,
        params.attachment_id,
      );
      return { content_type: item.meta.content_type, byte_size: item.meta.byte_size };
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/passenger/complaints/{complaint_id}/attachments/{attachment_id}",
    roles: ["PASSENGER"],
    handle: ({ params }) => {
      const item = getStoredOr404(
        (x) => x.entity_type === "COMPLAINT" && x.entity_id === params.complaint_id,
        params.attachment_id,
      );
      return { content_type: item.meta.content_type, byte_size: item.meta.byte_size };
    },
  },
];

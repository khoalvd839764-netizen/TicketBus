import React, { useCallback, useRef, useState } from "react";
import { MAX_ATTACHMENTS_PER_ENTITY, type SupportTicketItem } from "@ticketbus/api-client";
import { AlertBanner, Button, FormField } from "../../components";
import { AttachmentGallery, readSelectedImagesBase64 } from "../attachments/AttachmentGallery";
import { useAuth } from "../auth/AuthContext";
import { useAsyncAction } from "../auth/useAsyncAction";
import { errorText } from "../errors";
import { formatDateTime } from "../format";

/** Trao đổi giữa IT đơn vị và người gửi trong một yêu cầu. */
export function TicketThread({ ticket, onSent }: { ticket: SupportTicketItem; onSent: () => Promise<unknown> }) {
  const { api } = useAuth();
  const { busy, run } = useAsyncAction();
  const [body, setBody] = useState("");
  const [images, setImages] = useState<string[]>([]);
  const [fileNames, setFileNames] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadAttachment = useCallback(
    (attachmentId: string) => api.getAdminSupportAttachment(ticket.id, attachmentId),
    [api, ticket.id],
  );

  async function onPickFiles(e: React.ChangeEvent<HTMLInputElement>) {
    setError(null);
    const files = e.target.files;
    try {
      const res = await readSelectedImagesBase64(files);
      if (res.error) {
        setError(res.error);
        setImages([]);
        setFileNames([]);
        if (fileInputRef.current) fileInputRef.current.value = "";
        return;
      }
      setImages(res.images);
      setFileNames(files ? Array.from(files).map((f) => f.name) : []);
    } catch {
      setError("Không đọc được tệp ảnh.");
      setImages([]);
      setFileNames([]);
    }
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (body.trim().length < 3) return setError("Nhập ít nhất 3 ký tự.");
    setError(null);
    await run(async () => {
      try {
        await api.postAdminSupportMessage(ticket.id, body.trim(), images.length > 0 ? images : undefined);
        setBody("");
        setImages([]);
        setFileNames([]);
        if (fileInputRef.current) fileInputRef.current.value = "";
        await onSent();
      } catch (err) {
        setError(errorText(err, "Không gửi được tin nhắn."));
      }
    });
  }

  return (
    <div style={{ marginTop: 16 }}>
      <AttachmentGallery attachments={ticket.attachments} loadBlob={loadAttachment} label="Ảnh đính kèm của yêu cầu" />
      <h4>Trao đổi</h4>
      {ticket.messages?.length ? (
        <ul style={{ listStyle: "none", padding: 0 }}>
          {ticket.messages.map((m) => (
            <li key={m.id} style={{ marginBottom: 10 }}>
              <strong>{m.from_it ? "IT đơn vị" : (m.author_name ?? "Người gửi")}</strong>{" "}
              <span className="tb-muted">{formatDateTime(m.created_at)}</span>
              <div>{m.body}</div>
              <AttachmentGallery attachments={m.attachments} loadBlob={loadAttachment} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="tb-muted">Chưa có tin nhắn.</p>
      )}
      {ticket.status !== "RESOLVED" && ticket.can_message === false ? (
        <p className="tb-muted">IT đơn vị và người gửi đang trao đổi. Bạn nhắn được khi yêu cầu chuyển sang "Chờ quản lý".</p>
      ) : null}
      {ticket.status !== "RESOLVED" && ticket.can_message !== false ? (
        <form onSubmit={(e) => void send(e)}>
          <FormField id={`msg-${ticket.id}`} label="Nhắn trong yêu cầu">
            <input
              id={`msg-${ticket.id}`}
              className="tb-input"
              value={body}
              maxLength={1000}
              onChange={(e) => setBody(e.target.value)}
            />
          </FormField>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginBottom: 8 }}>
            <input
              ref={fileInputRef}
              id={`msg-img-${ticket.id}`}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              onChange={(e) => void onPickFiles(e)}
            />
            {fileNames.length > 0 ? (
              <span className="tb-muted" style={{ fontSize: 12 }}>
                Đã chọn {fileNames.length}/{MAX_ATTACHMENTS_PER_ENTITY} ảnh
              </span>
            ) : null}
          </div>
          <Button type="submit" variant="secondary" disabled={busy || !body.trim()}>
            Gửi
          </Button>
        </form>
      ) : null}
      {error ? <AlertBanner tone="error">{error}</AlertBanner> : null}
    </div>
  );
}

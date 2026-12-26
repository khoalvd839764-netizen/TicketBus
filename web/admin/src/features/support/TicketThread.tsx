import React, { useState } from "react";
import type { SupportTicketItem } from "@ticketbus/api-client";
import { AlertBanner, Button, FormField } from "../../components";
import { useAuth } from "../auth/AuthContext";
import { useAsyncAction } from "../auth/useAsyncAction";
import { errorText } from "../errors";
import { formatDateTime } from "../format";

/** Trao đổi giữa IT đơn vị và người gửi trong một yêu cầu. */
export function TicketThread({ ticket, onSent }: { ticket: SupportTicketItem; onSent: () => Promise<unknown> }) {
  const { api } = useAuth();
  const { busy, run } = useAsyncAction();
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (body.trim().length < 3) return setError("Nhập ít nhất 3 ký tự.");
    setError(null);
    await run(async () => {
      try {
        await api.postAdminSupportMessage(ticket.id, body.trim());
        setBody("");
        await onSent();
      } catch (err) {
        setError(errorText(err, "Không gửi được tin nhắn."));
      }
    });
  }

  return (
    <div style={{ marginTop: 16 }}>
      <h4>Trao đổi</h4>
      {ticket.messages?.length ? (
        <ul style={{ listStyle: "none", padding: 0 }}>
          {ticket.messages.map((m) => (
            <li key={m.id} style={{ marginBottom: 8 }}>
              <strong>{m.from_it ? "IT đơn vị" : (m.author_name ?? "Người gửi")}</strong>{" "}
              <span className="tb-muted">{formatDateTime(m.created_at)}</span>
              <div>{m.body}</div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="tb-muted">Chưa có tin nhắn.</p>
      )}
      {ticket.status !== "RESOLVED" ? (
        <form onSubmit={(e) => void send(e)}>
          <FormField id={`msg-${ticket.id}`} label="Nhắn trong yêu cầu">
            <input id={`msg-${ticket.id}`} className="tb-input" value={body} maxLength={1000} onChange={(e) => setBody(e.target.value)} />
          </FormField>
          <Button type="submit" variant="secondary" disabled={busy || !body.trim()}>
            Gửi
          </Button>
        </form>
      ) : null}
      {error ? <AlertBanner tone="error">{error}</AlertBanner> : null}
    </div>
  );
}

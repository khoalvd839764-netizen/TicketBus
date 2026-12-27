import React, { useCallback, useState } from "react";
import type { FeedbackKind, FeedbackStatus, StaffServiceFeedback } from "@ticketbus/api-client";
import { AlertBanner, Badge, Button, FormField, ListState, Modal, PageHeader, Tabs } from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { formatDayTime } from "../features/format";
import { PAGE_SIZE, usePagedList } from "../features/list/usePagedList";

const KIND_LABELS: Record<FeedbackKind, string> = {
  ATTITUDE: "Thái độ phục vụ",
  SKIPPED_STOP: "Bỏ trạm",
  LOST_ITEM: "Để quên đồ",
  OTHER: "Khác",
};

const TABS: Array<{ value: FeedbackStatus; label: string }> = [
  { value: "OPEN", label: "Chờ trả lời" },
  { value: "ANSWERED", label: "Đã trả lời" },
];

/** Quản lý đơn vị trả lời; Trung tâm (Vé và khách hàng) chỉ theo dõi. */
export function FeedbackPage({ mode }: { mode: "company" | "center" }) {
  const { api } = useAuth();
  const { busy, run } = useAsyncAction();
  const [status, setStatus] = useState<FeedbackStatus>("OPEN");
  const [target, setTarget] = useState<StaffServiceFeedback | null>(null);
  const [reply, setReply] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const list = usePagedList<StaffServiceFeedback>(
    useCallback((cursor) => api.listAdminFeedback({ status, limit: PAGE_SIZE, cursor }), [api, status]),
  );

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!target || !reply.trim()) return;
    setError(null);
    await run(async () => {
      try {
        await api.replyAdminFeedback(target.id, reply.trim());
        const num = target.number;
        setTarget(null);
        setReply("");
        setMsg(`Đã gửi câu trả lời cho phản ánh #${num}.`);
        await list.reload();
      } catch (err) {
        setError(errorText(err, "Không gửi được câu trả lời."));
      }
    });
  }

  return (
    <section className="tb-page" aria-labelledby="fb-title">
      <PageHeader
        id="fb-title"
        title="Phản ánh của khách"
        subtitle={mode === "center" ? "Mọi đơn vị, chỉ xem" : "Các tuyến đơn vị khai thác"}
      >
        <Tabs label="Trạng thái phản ánh" items={TABS} value={status} onChange={setStatus} />
      </PageHeader>

      {msg ? (
        <div style={{ marginBottom: 14 }}>
          <AlertBanner tone="ok">{msg}</AlertBanner>
        </div>
      ) : null}

      <ListState list={list} emptyTitle="Không có phản ánh nào trong mục này.">
        <div className="tb-table-wrap">
          <table className="tb-table">
            <caption className="tb-sr-only">Danh sách phản ánh</caption>
            <thead>
              <tr>
                <th>Số</th>
                <th>Khách</th>
                <th>Tuyến, lúc</th>
                <th>Nội dung</th>
                <th>Trả lời</th>
                <th>
                  <span className="tb-sr-only">Thao tác</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {list.items.map((f) => (
                <tr key={f.id}>
                  <td className="tb-num">#{f.number}</td>
                  <td>
                    {f.passenger_name}
                    <div className="tb-muted">{f.phone_masked}</div>
                  </td>
                  <td>
                    Tuyến {f.route.ref}
                    <div className="tb-muted">
                      {[formatDayTime(f.occurred_at), f.vehicle_plate, mode === "center" ? f.company_name : null]
                        .filter(Boolean)
                        .join(", ")}
                    </div>
                  </td>
                  <td>
                    <Badge tone="trung-tinh">{KIND_LABELS[f.kind]}</Badge>
                    <div>{f.description}</div>
                  </td>
                  <td>{f.reply ?? "—"}</td>
                  <td>
                    {mode === "company" && f.status === "OPEN" ? (
                      <Button
                        size="table"
                        variant="secondary"
                        onClick={() => {
                          setTarget(f);
                          setReply("");
                          setError(null);
                        }}
                      >
                        Trả lời
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ListState>

      {target ? (
        <Modal
          title={`Trả lời phản ánh #${target.number}`}
          description="Khách nhận câu trả lời trên App Hành khách; không sửa được sau khi gửi."
          busy={busy}
          onClose={() => setTarget(null)}
        >
          <form onSubmit={(e) => void send(e)}>
            <FormField id="fb-reply" label="Câu trả lời">
              <textarea id="fb-reply" className="tb-input" rows={4} maxLength={1000} value={reply} onChange={(e) => setReply(e.target.value)} required />
            </FormField>
            {error ? <AlertBanner tone="error">{error}</AlertBanner> : null}
            <div className="tb-modal-actions">
              <Button variant="secondary" disabled={busy} onClick={() => setTarget(null)}>
                Hủy
              </Button>
              <Button type="submit" disabled={busy || !reply.trim()}>
                Gửi trả lời
              </Button>
            </div>
          </form>
        </Modal>
      ) : null}
    </section>
  );
}

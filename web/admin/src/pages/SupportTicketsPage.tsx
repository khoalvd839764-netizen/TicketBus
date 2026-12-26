import React, { useCallback, useState } from "react";
import type { SupportTicketItem } from "@ticketbus/api-client";
import { AlertBanner, Badge, Button, FormField, ListState, PageHeader } from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { PAGE_SIZE, usePagedList } from "../features/list/usePagedList";
import { TicketThread } from "../features/support/TicketThread";
import { TicketActions } from "../features/support/TicketActions";

const KIND_LABELS: Record<SupportTicketItem["kind"], string> = {
  ACCOUNT: "Tài khoản",
  DEVICE: "Máy",
  NETWORK: "Mạng",
  OTHER: "Khác",
};

export function SupportTicketsPage({ mode }: { mode: "it" | "company" }) {
  const { api } = useAuth();
  const { busy, run } = useAsyncAction();
  const [statusFilter, setStatusFilter] = useState("");
  const [showNew, setShowNew] = useState(false);
  const [kind, setKind] = useState<"ACCOUNT" | "DEVICE" | "NETWORK" | "OTHER">("DEVICE");
  const [desc, setDesc] = useState("");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [resolution, setResolution] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const res = usePagedList<SupportTicketItem>(
    useCallback(
      (cursor) => api.listAdminSupportTickets({ status: statusFilter || undefined, limit: PAGE_SIZE, cursor }),
      [api, statusFilter],
    ),
  );

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!desc.trim()) return;
    setMsg(null);
    await run(async () => {
      try {
        await api.createAdminSupportTicket({ kind, description: desc.trim() });
        setMsg({ tone: "ok", text: "Đã gửi yêu cầu hỗ trợ cho IT đơn vị." });
        setDesc("");
        setShowNew(false);
        await res.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không thể tạo yêu cầu hỗ trợ.") });
      }
    });
  }

  async function onUpdate(id: string, nextStatus: "IN_PROGRESS" | "WAITING_MANAGER" | "RESOLVED") {
    setMsg(null);
    await run(async () => {
      try {
        await api.updateAdminSupportTicket(id, {
          status: nextStatus,
          resolution: resolution.trim() || undefined,
          new_phone: newPhone.trim() || undefined,
        });
        setMsg({ tone: "ok", text: "Đã cập nhật yêu cầu hỗ trợ." });
        setActiveId(nextStatus === "IN_PROGRESS" ? id : null);
        setResolution("");
        setNewPhone("");
        await res.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không thể cập nhật yêu cầu.") });
      }
    });
  }

  const items = res.items;
  const active = items.find((t) => t.id === activeId);

  return (
    <section className="tb-page" aria-labelledby="st-title">
      <PageHeader
        id="st-title"
        title={mode === "it" ? "Yêu cầu hỗ trợ kỹ thuật (IT)" : "Yêu cầu hỗ trợ của đơn vị"}
        subtitle="Yêu cầu phát sinh trong ca được ưu tiên xếp trên cùng"
      >
        <select className="tb-input" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Lọc trạng thái">
          <option value="">Tất cả</option>
          <option value="OPEN">Mới</option>
          <option value="IN_PROGRESS">Đang xử lý</option>
          <option value="WAITING_MANAGER">Chờ quản lý xác nhận</option>
          <option value="RESOLVED">Đã xong</option>
        </select>
        {mode === "company" ? (
          <Button variant="primary" onClick={() => setShowNew((v) => !v)}>
            {showNew ? "Đóng" : "Gửi yêu cầu hỗ trợ"}
          </Button>
        ) : null}
      </PageHeader>

      {msg ? (
        <div style={{ marginBottom: 16 }}>
          <AlertBanner tone={msg.tone === "ok" ? "ok" : "error"}>{msg.text}</AlertBanner>
        </div>
      ) : null}

      {showNew && mode === "company" ? (
        <form onSubmit={(e) => void onCreate(e)} className="tb-card" style={{ marginBottom: 20, padding: 20 }}>
          <div style={{ display: "grid", gridTemplateColumns: "0.8fr 2fr auto", gap: 12, alignItems: "end" }}>
            <FormField id="st-kind" label="Loại">
              <select id="st-kind" className="tb-input" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
                <option value="DEVICE">Máy POS / Đầu đọc</option>
                <option value="ACCOUNT">Tài khoản</option>
                <option value="NETWORK">Mạng</option>
                <option value="OTHER">Khác</option>
              </select>
            </FormField>
            <FormField id="st-desc" label="Mô tả sự cố">
              <input id="st-desc" className="tb-input" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Mô tả chi tiết..." />
            </FormField>
            <Button type="submit" variant="primary" disabled={busy}>
              Gửi IT
            </Button>
          </div>
        </form>
      ) : null}

      {active && mode === "company" && active.status !== "WAITING_MANAGER" ? (
        <div className="tb-card" style={{ marginBottom: 20, padding: 20 }}>
          <TicketThread ticket={active} onSent={res.reload} />
          <Button variant="secondary" onClick={() => setActiveId(null)}>
            Đóng
          </Button>
        </div>
      ) : null}

      {activeId && (mode === "it" || active?.status === "WAITING_MANAGER") ? (
        <div className="tb-card" style={{ marginBottom: 20, padding: 20 }}>
          <h3 style={{ marginTop: 0 }}>Xử lý yêu cầu</h3>
          {active && mode === "it" ? <TicketActions key={`${active.id}-${active.status}`} ticket={active} /> : null}
          {active ? <TicketThread ticket={active} onSent={res.reload} /> : null}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <FormField id="st-res" label="Cách xử lý (bắt buộc khi hoàn tất)">
              <input id="st-res" className="tb-input" value={resolution} onChange={(e) => setResolution(e.target.value)} placeholder="Ghi rõ thao tác đã làm..." />
            </FormField>
            {mode === "it" ? (
              <FormField id="st-phone" label="Số điện thoại mới (nếu đổi SĐT)">
                <input id="st-phone" className="tb-input" value={newPhone} onChange={(e) => setNewPhone(e.target.value)} placeholder="Chỉ nhập khi cần đổi SĐT" />
              </FormField>
            ) : null}
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
            {mode === "it" ? (
              <Button variant="secondary" disabled={busy || !newPhone.trim()} onClick={() => void onUpdate(activeId, "WAITING_MANAGER")}>
                Chuyển Quản lý xác nhận đổi SĐT
              </Button>
            ) : null}
            <Button variant="primary" disabled={busy} onClick={() => void onUpdate(activeId, "RESOLVED")}>
              Hoàn tất (Đã xong)
            </Button>
            <Button variant="secondary" onClick={() => setActiveId(null)}>
              Hủy
            </Button>
          </div>
        </div>
      ) : null}

      <ListState list={res} emptyTitle="Chưa có yêu cầu hỗ trợ nào">
        <table className="tb-table">
          <thead>
            <tr>
              <th>Người gửi</th>
              <th>Loại</th>
              <th>Mô tả</th>
              <th>Trạng thái</th>
              <th>Cách xử lý</th>
              <th>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            {items.map((t) => (
              <tr key={t.id}>
                <td>
                  <strong>{t.user_name ?? t.user_id}</strong>{" "}
                  {t.during_shift ? <Badge tone="xau">Trong ca</Badge> : null}
                </td>
                <td>
                  {KIND_LABELS[t.kind]}
                  {t.device_name ? <div className="tb-muted">{t.device_name}</div> : null}
                </td>
                <td>
                  {t.description}
                  {t.pending_phone ? <div>Số mới chờ xác nhận: {t.pending_phone}</div> : null}
                  {t.messages?.length ? (
                    <div className="tb-muted">
                      {t.messages[t.messages.length - 1].from_it ? "Đang chờ người gửi trả lời" : "Người gửi đã trả lời"}:{" "}
                      {t.messages[t.messages.length - 1].body}
                    </div>
                  ) : null}
                </td>
                <td>
                  <Badge tone={t.status === "RESOLVED" ? "tot" : t.status === "WAITING_MANAGER" ? "cho" : "trung-tinh"}>
                    {t.status === "OPEN"
                      ? "Mới"
                      : t.status === "IN_PROGRESS"
                        ? "Đang xử lý"
                        : t.status === "WAITING_MANAGER"
                          ? "Chờ quản lý"
                          : "Đã xong"}
                  </Badge>
                </td>
                <td>{t.resolution ?? "—"}</td>
                <td>
                  {t.status !== "RESOLVED" ? (
                    <div style={{ display: "flex", gap: 8 }}>
                      {mode === "it" && t.status === "OPEN" ? (
                        <Button variant="secondary" disabled={busy} onClick={() => void onUpdate(t.id, "IN_PROGRESS")}>
                          Nhận
                        </Button>
                      ) : null}
                      {mode === "company" && t.status !== "WAITING_MANAGER" && t.messages?.length ? (
                        <Button variant="secondary" onClick={() => setActiveId(t.id)}>
                          Trao đổi
                        </Button>
                      ) : null}
                      {mode === "it" || t.status === "WAITING_MANAGER" ? (
                        <Button variant="primary" disabled={busy} onClick={() => setActiveId(t.id)}>
                          {mode === "it" ? "Xử lý" : "Xác nhận"}
                        </Button>
                      ) : null}
                    </div>
                  ) : (
                    <span className="tb-muted">Hoàn tất</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ListState>
    </section>
  );
}

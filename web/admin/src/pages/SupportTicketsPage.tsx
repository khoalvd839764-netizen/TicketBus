import React, { useCallback, useEffect, useState } from "react";
import type { SupportTicketItem } from "@ticketbus/api-client";
import {
  AlertBanner,
  Badge,
  Button,
  FormField,
  ListState,
  PageHeader,
  type BadgeTone,
} from "../components";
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

const STATUS_META: Record<SupportTicketItem["status"], { label: string; tone: BadgeTone }> = {
  OPEN: { label: "Mới", tone: "cho" },
  IN_PROGRESS: { label: "Đang xử lý", tone: "trung-tinh" },
  WAITING_MANAGER: { label: "Chờ quản lý", tone: "cho" },
  RESOLVED: { label: "Đã xong", tone: "tot" },
};

const STATUS_CHIPS: Array<{ value: string; label: string }> = [
  { value: "", label: "Tất cả" },
  { value: "OPEN", label: "Mới" },
  { value: "IN_PROGRESS", label: "Đang xử lý" },
  { value: "WAITING_MANAGER", label: "Chờ quản lý" },
  { value: "RESOLVED", label: "Đã xong" },
];

export function SupportTicketsPage({ mode }: { mode: "it" | "company" }) {
  const { api } = useAuth();
  const { busy, run } = useAsyncAction();
  const [statusFilter, setStatusFilter] = useState("");
  const [showNew, setShowNew] = useState(false);
  const [kind, setKind] = useState<"ACCOUNT" | "DEVICE" | "NETWORK" | "OTHER">("DEVICE");
  const [desc, setDesc] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [resolution, setResolution] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const res = usePagedList<SupportTicketItem>(
    useCallback(
      (cursor) =>
        api.listAdminSupportTickets({
          status: statusFilter || undefined,
          limit: PAGE_SIZE,
          cursor,
        }),
      [api, statusFilter],
    ),
  );

  const items = res.items;

  // Tự chọn ticket đầu tiên khi tải xong hoặc đổi bộ lọc.
  useEffect(() => {
    if (items.length === 0) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !items.some((t) => t.id === selectedId)) {
      setSelectedId(items[0].id);
      setResolution("");
      setNewPhone("");
    }
  }, [items, selectedId]);

  const active = items.find((t) => t.id === selectedId) ?? items[0] ?? null;

  // Phím J / K hoặc mũi tên để chuyển nhanh giữa các yêu cầu.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (!items.length || !active) return;
      const idx = items.findIndex((t) => t.id === active.id);
      if (idx < 0) return;
      if (e.key === "ArrowDown" || e.key === "j") {
        e.preventDefault();
        const next = items[Math.min(items.length - 1, idx + 1)];
        setSelectedId(next.id);
        setResolution("");
        setNewPhone("");
        setMsg(null);
      } else if (e.key === "ArrowUp" || e.key === "k") {
        e.preventDefault();
        const prev = items[Math.max(0, idx - 1)];
        setSelectedId(prev.id);
        setResolution("");
        setNewPhone("");
        setMsg(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [items, active]);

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
        if (nextStatus === "RESOLVED") {
          setResolution("");
          setNewPhone("");
        }
        await res.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không thể cập nhật yêu cầu.") });
      }
    });
  }

  const inShiftCount = items.filter((t) => t.during_shift && t.status !== "RESOLVED").length;
  const openCount = items.filter((t) => t.status === "OPEN").length;
  const progressCount = items.filter((t) => t.status === "IN_PROGRESS").length;
  const waitMgrCount = items.filter((t) => t.status === "WAITING_MANAGER").length;

  return (
    <section className="tb-page" aria-labelledby="st-title">
      <PageHeader
        id="st-title"
        title={mode === "it" ? "Yêu cầu hỗ trợ kỹ thuật" : "Yêu cầu hỗ trợ của đơn vị"}
        subtitle="Sự cố phát sinh trong ca được ưu tiên xếp đầu"
      >
        <Button variant="primary" onClick={() => setShowNew((v) => !v)}>
          {showNew ? "Đóng biểu mẫu" : mode === "it" ? "Ghi nhận sự cố" : "Gửi yêu cầu hỗ trợ"}
        </Button>
      </PageHeader>

      {statusFilter === "" ? (
        <div className="tb-st-kpis" role="region" aria-label="Tổng hợp nhanh yêu cầu hỗ trợ">
          <button
            type="button"
            className={`tb-st-kpi${inShiftCount > 0 ? " tb-st-kpi--urgent" : ""}`}
            onClick={() => setStatusFilter("")}
          >
            <span className="tb-st-kpi-label">Ưu tiên trong ca</span>
            <span className="tb-st-kpi-val tb-fig">{inShiftCount}</span>
          </button>
          <button type="button" className="tb-st-kpi" onClick={() => setStatusFilter("OPEN")}>
            <span className="tb-st-kpi-label">Mới</span>
            <span className="tb-st-kpi-val tb-fig">{openCount}</span>
          </button>
          <button
            type="button"
            className="tb-st-kpi"
            onClick={() => setStatusFilter("IN_PROGRESS")}
          >
            <span className="tb-st-kpi-label">Đang xử lý</span>
            <span className="tb-st-kpi-val tb-fig">{progressCount}</span>
          </button>
          <button
            type="button"
            className="tb-st-kpi"
            onClick={() => setStatusFilter("WAITING_MANAGER")}
          >
            <span className="tb-st-kpi-label">Chờ quản lý</span>
            <span className="tb-st-kpi-val tb-fig">{waitMgrCount}</span>
          </button>
        </div>
      ) : null}

      <div className="tb-cr-toolbar">
        <div className="tb-cr-chips" role="group" aria-label="Lọc trạng thái yêu cầu">
          {STATUS_CHIPS.map((chip) => {
            const on = statusFilter === chip.value;
            return (
              <button
                key={chip.value || "ALL"}
                type="button"
                className={`tb-cr-chip${on ? " tb-cr-chip--active" : ""}`}
                aria-pressed={on}
                onClick={() => {
                  setStatusFilter(chip.value);
                  setMsg(null);
                }}
              >
                {chip.label}
              </button>
            );
          })}
        </div>
        <span className="tb-cr-keys" aria-hidden="true">
          <kbd>J</kbd>
          <kbd>K</kbd>
          <span>chuyển mục</span>
        </span>
      </div>

      {msg ? (
        <div className="tb-cr-notice">
          <AlertBanner tone={msg.tone === "ok" ? "ok" : "error"}>{msg.text}</AlertBanner>
        </div>
      ) : null}

      {showNew ? (
        <form onSubmit={(e) => void onCreate(e)} className="tb-st-new">
          <div className="tb-st-new-grid">
            <FormField id="st-kind" label="Loại">
              <select
                id="st-kind"
                className="tb-select"
                value={kind}
                onChange={(e) => setKind(e.target.value as typeof kind)}
              >
                <option value="DEVICE">Máy POS / Đầu đọc</option>
                <option value="ACCOUNT">Tài khoản</option>
                <option value="NETWORK">Mạng</option>
                <option value="OTHER">Khác</option>
              </select>
            </FormField>
            <FormField id="st-desc" label="Mô tả sự cố">
              <input
                id="st-desc"
                className="tb-input"
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
                placeholder="Ghi rõ tình trạng thiết bị hoặc tài khoản"
              />
            </FormField>
            <Button type="submit" variant="primary" disabled={busy || !desc.trim()}>
              {busy ? "Đang gửi..." : "Gửi yêu cầu"}
            </Button>
          </div>
        </form>
      ) : null}

      <ListState list={res} emptyTitle="Chưa có yêu cầu hỗ trợ nào">
        <div className="tb-cr-split">
          <div className="tb-cr-queue" role="listbox" aria-label="Danh sách yêu cầu hỗ trợ">
            {items.map((t) => {
              const isSelected = active?.id === t.id;
              const status = STATUS_META[t.status];
              const lastMsg = t.messages?.[t.messages.length - 1];
              return (
                <button
                  key={t.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={[
                    "tb-cr-item",
                    isSelected ? "tb-cr-item--active" : "",
                    t.during_shift && t.status !== "RESOLVED" ? "tb-st-item--urgent" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  onClick={() => {
                    setSelectedId(t.id);
                    setResolution("");
                    setNewPhone("");
                    setMsg(null);
                  }}
                >
                  <div className="tb-cr-item-top">
                    <span className="tb-st-tag">
                      {KIND_LABELS[t.kind]}
                      {t.device_name ? ` · ${t.device_name}` : ""}
                    </span>
                    {t.during_shift ? <Badge tone="xau">Trong ca</Badge> : null}
                    <span className="tb-cr-item-status">
                      <Badge tone={status.tone}>{status.label}</Badge>
                    </span>
                  </div>
                  <div className="tb-cr-item-title">{t.description}</div>
                  <div className="tb-cr-item-meta">
                    <span>{t.user_name ?? t.user_id}</span>
                    {lastMsg ? (
                      <>
                        <span>·</span>
                        <span>
                          {lastMsg.from_it ? "Đã trả lời" : "Tin mới từ người gửi"}
                        </span>
                      </>
                    ) : null}
                  </div>
                </button>
              );
            })}
          </div>

          {active ? (
            <aside className="tb-cr-detail" aria-label="Chi tiết yêu cầu hỗ trợ">
              <div className="tb-cr-detail-head">
                <div>
                  <div className="tb-cr-detail-badges">
                    <span className="tb-st-tag">
                      {KIND_LABELS[active.kind]}
                      {active.device_name ? ` · ${active.device_name}` : ""}
                    </span>
                    {active.during_shift ? <Badge tone="xau">Trong ca</Badge> : null}
                    <Badge tone={STATUS_META[active.status].tone}>
                      {STATUS_META[active.status].label}
                    </Badge>
                  </div>
                  <h2 className="tb-cr-detail-title">{active.description}</h2>
                  <p className="tb-muted">Người gửi: {active.user_name ?? active.user_id}</p>
                </div>
                {mode === "it" && active.status === "OPEN" ? (
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void onUpdate(active.id, "IN_PROGRESS")}
                  >
                    Nhận việc
                  </Button>
                ) : null}
              </div>

              {active.pending_phone ? (
                <AlertBanner tone="warn">
                  Số điện thoại mới chờ quản lý xác nhận: <strong>{active.pending_phone}</strong>
                </AlertBanner>
              ) : null}

              {mode === "it" ? (
                <TicketActions key={`${active.id}-${active.status}`} ticket={active} />
              ) : null}

              <div className="tb-st-thread-box">
                <TicketThread ticket={active} onSent={res.reload} />
              </div>

              {active.status === "RESOLVED" ? (
                <div className="tb-cr-reason">
                  <span className="tb-cr-section-label">Cách xử lý đã ghi nhận</span>
                  <p>{active.resolution || "Đã hoàn tất"}</p>
                </div>
              ) : mode === "it" || active.status === "WAITING_MANAGER" ? (
                <div className="tb-cr-actions">
                  <div className="tb-st-resolve-grid">
                    <FormField id="st-res" label="Cách xử lý (bắt buộc khi hoàn tất)">
                      <input
                        id="st-res"
                        className="tb-input"
                        value={resolution}
                        onChange={(e) => setResolution(e.target.value)}
                        placeholder="Ghi rõ thao tác đã làm"
                      />
                    </FormField>
                    {mode === "it" ? (
                      <FormField id="st-phone" label="Số điện thoại mới (nếu đổi SĐT)">
                        <input
                          id="st-phone"
                          className="tb-input"
                          value={newPhone}
                          onChange={(e) => setNewPhone(e.target.value)}
                          placeholder="Chỉ nhập khi đổi SĐT"
                        />
                      </FormField>
                    ) : null}
                  </div>
                  <div className="tb-cr-action-row" style={{ marginTop: 12 }}>
                    <Button
                      variant="primary"
                      disabled={busy}
                      onClick={() => void onUpdate(active.id, "RESOLVED")}
                    >
                      {busy ? "Đang cập nhật..." : mode === "it" ? "Hoàn tất" : "Xác nhận xong"}
                    </Button>
                    {mode === "it" ? (
                      <Button
                        variant="secondary"
                        disabled={busy || !newPhone.trim()}
                        onClick={() => void onUpdate(active.id, "WAITING_MANAGER")}
                      >
                        Chuyển Quản lý xác nhận
                      </Button>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </aside>
          ) : null}
        </div>
      </ListState>
    </section>
  );
}

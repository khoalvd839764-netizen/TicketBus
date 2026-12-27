import React, { useCallback, useEffect, useState } from "react";
import type { AdminUser, SupportTicketItem } from "@ticketbus/api-client";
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
import { formatRoleList } from "../features/auth/roles";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { ensureMaskedPhone, formatDateTime } from "../features/format";
import { PAGE_SIZE, useDebounced, usePagedList } from "../features/list/usePagedList";
import { isValidVnPhone, phoneValidationError } from "../features/phone";
import { canResolveTicket } from "../features/support/helpers";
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
  const [inShiftOnly, setInShiftOnly] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [kind, setKind] = useState<"ACCOUNT" | "DEVICE" | "NETWORK" | "OTHER">("DEVICE");
  const [desc, setDesc] = useState("");
  const [forUserId, setForUserId] = useState("");
  const [staffSearch, setStaffSearch] = useState("");
  const [unitStaff, setUnitStaff] = useState<AdminUser[]>([]);
  const [staffLoading, setStaffLoading] = useState(false);
  const [staffError, setStaffError] = useState<string | null>(null);
  const staffQuery = useDebounced(staffSearch.trim());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [resolution, setResolution] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (mode !== "it" || !showNew) return;
    let alive = true;
    setStaffLoading(true);
    setStaffError(null);
    void api
      .listAdminUsers({ q: staffQuery || undefined, limit: 50 })
      .then((page) => {
        if (!alive) return;
        setUnitStaff(page.items);
        // Người đã chọn không còn trong kết quả tìm thì bỏ chọn, tránh ghi nhầm người
        setForUserId((id) => (page.items.some((u) => u.id === id) ? id : ""));
      })
      .catch((err) => {
        if (alive) setStaffError(errorText(err, "Không tải được danh sách nhân viên."));
      })
      .finally(() => {
        if (alive) setStaffLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [api, mode, showNew, staffQuery]);

  const newPhoneErr = phoneValidationError(newPhone);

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
  const visibleItems = inShiftOnly
    ? items.filter((t) => t.during_shift && t.status !== "RESOLVED")
    : items;

  // Tự chọn ticket đầu tiên khi tải xong hoặc đổi bộ lọc.
  useEffect(() => {
    if (visibleItems.length === 0) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !visibleItems.some((t) => t.id === selectedId)) {
      setSelectedId(visibleItems[0].id);
      setResolution("");
      setNewPhone("");
    }
  }, [visibleItems, selectedId]);

  const active = visibleItems.find((t) => t.id === selectedId) ?? visibleItems[0] ?? null;

  // Phím J / K hoặc mũi tên để chuyển nhanh giữa các yêu cầu.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (!visibleItems.length || !active) return;
      const idx = visibleItems.findIndex((t) => t.id === active.id);
      if (idx < 0) return;
      if (e.key === "ArrowDown" || e.key === "j") {
        e.preventDefault();
        const next = visibleItems[Math.min(visibleItems.length - 1, idx + 1)];
        setSelectedId(next.id);
        setResolution("");
        setNewPhone("");
        setMsg(null);
      } else if (e.key === "ArrowUp" || e.key === "k") {
        e.preventDefault();
        const prev = visibleItems[Math.max(0, idx - 1)];
        setSelectedId(prev.id);
        setResolution("");
        setNewPhone("");
        setMsg(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [visibleItems, active]);

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!desc.trim()) return;
    if (mode === "it" && !forUserId) {
      setMsg({ tone: "error", text: "Vui lòng chọn nhân viên cần ghi nhận sự cố." });
      return;
    }
    setMsg(null);
    await run(async () => {
      try {
        await api.createAdminSupportTicket({
          kind,
          description: desc.trim(),
          ...(mode === "it" ? { for_user_id: forUserId } : {}),
        });
        setMsg({
          tone: "ok",
          text:
            mode === "it"
              ? "Đã ghi nhận sự cố hộ nhân viên."
              : "Đã gửi yêu cầu hỗ trợ cho IT đơn vị.",
        });
        setDesc("");
        setForUserId("");
        setStaffSearch("");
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
            className={`tb-st-kpi${inShiftCount > 0 ? " tb-st-kpi--urgent" : ""}${inShiftOnly ? " tb-st-kpi--active" : ""}`}
            aria-pressed={inShiftOnly}
            onClick={() => {
              setInShiftOnly((v) => !v);
              setStatusFilter("");
            }}
          >
            <span className="tb-st-kpi-label">Ưu tiên trong ca</span>
            <span className="tb-st-kpi-val tb-fig">{inShiftCount}</span>
          </button>
          <button
            type="button"
            className="tb-st-kpi"
            onClick={() => {
              setInShiftOnly(false);
              setStatusFilter("OPEN");
            }}
          >
            <span className="tb-st-kpi-label">Mới</span>
            <span className="tb-st-kpi-val tb-fig">{openCount}</span>
          </button>
          <button
            type="button"
            className="tb-st-kpi"
            onClick={() => {
              setInShiftOnly(false);
              setStatusFilter("IN_PROGRESS");
            }}
          >
            <span className="tb-st-kpi-label">Đang xử lý</span>
            <span className="tb-st-kpi-val tb-fig">{progressCount}</span>
          </button>
          <button
            type="button"
            className="tb-st-kpi"
            onClick={() => {
              setInShiftOnly(false);
              setStatusFilter("WAITING_MANAGER");
            }}
          >
            <span className="tb-st-kpi-label">Chờ quản lý</span>
            <span className="tb-st-kpi-val tb-fig">{waitMgrCount}</span>
          </button>
        </div>
      ) : null}

      <div className="tb-cr-toolbar">
        <div className="tb-cr-chips" role="group" aria-label="Lọc trạng thái yêu cầu">
          {STATUS_CHIPS.map((chip) => {
            const on = !inShiftOnly && statusFilter === chip.value;
            return (
              <button
                key={chip.value || "ALL"}
                type="button"
                className={`tb-cr-chip${on ? " tb-cr-chip--active" : ""}`}
                aria-pressed={on}
                onClick={() => {
                  setInShiftOnly(false);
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
          <div className={`tb-st-new-grid${mode === "it" ? " tb-st-new-grid--it" : ""}`}>
            {mode === "it" ? (
              <>
                <FormField id="st-staff-q" label="Tìm nhân viên">
                  <input
                    id="st-staff-q"
                    className="tb-input"
                    value={staffSearch}
                    onChange={(e) => setStaffSearch(e.target.value)}
                    placeholder="Gõ tên hoặc số điện thoại"
                  />
                </FormField>
                <FormField id="st-staff-id" label="Nhân viên (bắt buộc)" error={staffError}>
                  <select
                    id="st-staff-id"
                    className="tb-select"
                    value={forUserId}
                    onChange={(e) => setForUserId(e.target.value)}
                    required
                  >
                    <option value="">
                      {staffLoading ? "Đang tải nhân viên..." : "Chọn nhân viên..."}
                    </option>
                    {unitStaff.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.full_name || u.username} · {formatRoleList(u.roles)} ·{" "}
                        {ensureMaskedPhone(u.phone)}
                      </option>
                    ))}
                  </select>
                </FormField>
              </>
            ) : null}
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
            <Button
              type="submit"
              variant="primary"
              disabled={busy || !desc.trim() || (mode === "it" && !forUserId)}
            >
              {busy ? "Đang gửi..." : mode === "it" ? "Ghi nhận sự cố" : "Gửi yêu cầu"}
            </Button>
          </div>
        </form>
      ) : null}

      <ListState list={res} emptyTitle="Chưa có yêu cầu hỗ trợ nào">
        {visibleItems.length === 0 ? (
          <AlertBanner tone="info">Không có yêu cầu nào đang ưu tiên trong ca.</AlertBanner>
        ) : (
        <div className="tb-cr-split">
          <div className="tb-cr-queue" role="listbox" aria-label="Danh sách yêu cầu hỗ trợ">
            {visibleItems.map((t) => {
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
                    <span>·</span>
                    <span>{formatDateTime(t.created_at)}</span>
                    {t.handled_by_name ? (
                      <>
                        <span>·</span>
                        <span>Xử lý: {t.handled_by_name}</span>
                      </>
                    ) : null}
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
                  <p className="tb-muted">
                    Người gửi: {active.user_name ?? active.user_id} · Gửi lúc{" "}
                    {formatDateTime(active.created_at)}
                    {active.handled_by_name
                      ? ` · ${active.status === "RESOLVED" ? "Người xử lý" : "Đang xử lý"}: ${active.handled_by_name}`
                      : ""}
                  </p>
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
                      <FormField
                        id="st-phone"
                        label="Số điện thoại mới (nếu đổi SĐT)"
                        error={newPhoneErr}
                      >
                        <input
                          id="st-phone"
                          className="tb-input"
                          value={newPhone}
                          aria-invalid={Boolean(newPhoneErr)}
                          onChange={(e) => setNewPhone(e.target.value)}
                          placeholder="Chỉ nhập khi đổi SĐT"
                        />
                      </FormField>
                    ) : null}
                  </div>
                  <div className="tb-cr-action-row" style={{ marginTop: 12 }}>
                    <Button
                      variant="primary"
                      disabled={busy || !canResolveTicket(active, mode, resolution)}
                      onClick={() => void onUpdate(active.id, "RESOLVED")}
                    >
                      {busy ? "Đang cập nhật..." : mode === "it" ? "Hoàn tất" : "Xác nhận xong"}
                    </Button>
                    {mode === "it" ? (
                      <Button
                        variant="secondary"
                        disabled={busy || !newPhone.trim() || !isValidVnPhone(newPhone)}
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
        )}
      </ListState>
    </section>
  );
}

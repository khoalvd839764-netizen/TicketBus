import React, { useCallback, useEffect, useState } from "react";
import type { ChangeKind, ChangeRequestItem, ChangeStatus } from "@ticketbus/api-client";
import {
  AlertBanner,
  Badge,
  Button,
  ListState,
  PageHeader,
  Tabs,
  type BadgeTone,
} from "../components";
import { policyName } from "../features/policies";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { formatDayTime } from "../features/format";
import { PAGE_SIZE, usePagedList } from "../features/list/usePagedList";
import { reenabledMethods } from "../features/routes/routeChange";
import { buildComparisonRows, formatDateVn } from "./ChangeRequestDetailPage";

export interface ChangeRequestsPageProps {
  onNavigate: (path: string) => void;
}

const KIND_LABEL: Record<ChangeKind, string> = {
  FARE: "Bảng giá",
  POLICY: "Chính sách",
  ROUTE: "Tuyến xe",
  COMPANY: "Đơn vị vận tải",
  REFUND: "Hoàn tiền",
  PAYEE: "Tài khoản nhận tiền",
};

const KIND_CHIPS: Array<{ value: ChangeKind | ""; label: string }> = [
  { value: "", label: "Tất cả" },
  { value: "FARE", label: "Bảng giá" },
  { value: "POLICY", label: "Chính sách" },
  { value: "ROUTE", label: "Tuyến xe" },
  { value: "COMPANY", label: "Đơn vị vận tải" },
  { value: "REFUND", label: "Hoàn tiền" },
  { value: "PAYEE", label: "Nhận tiền" },
];

const STATUS_META: Record<ChangeStatus, { label: string; tone: BadgeTone }> = {
  DRAFT: { label: "Bản nháp", tone: "trung-tinh" },
  PENDING: { label: "Chờ duyệt", tone: "cho" },
  APPROVED: { label: "Đã duyệt", tone: "tot" },
  REJECTED: { label: "Từ chối", tone: "xau" },
  CANCELLED: { label: "Đã rút lại", tone: "trung-tinh" },
};

const SENSITIVE_KINDS = new Set<ChangeKind>(["PAYEE", "REFUND"]);

export function summarizeChangeTitle(r: ChangeRequestItem): string {
  if (r.kind === "PAYEE") return "Đổi tài khoản nhận tiền";
  if (r.kind === "REFUND") {
    const amt = Number((r.after as { refund_amount?: number } | null)?.refund_amount ?? 0);
    return `Hoàn tiền khiếu nại ${amt > 0 ? `${amt.toLocaleString("vi-VN")}đ` : ""}`.trim();
  }
  if (r.kind === "FARE") {
    const name = String(
      (r.after as { name?: string } | null)?.name ??
        (r.before as { name?: string } | null)?.name ??
        r.target_key,
    );
    return r.target_key.startsWith("fare_group:new:")
      ? `Thêm nhóm giá: ${name}`
      : `Đổi giá: ${name}`;
  }
  if (r.kind === "POLICY") {
    const key = String(
      (r.after as { key?: string } | null)?.key ?? r.target_key.replace(/^policy:/, ""),
    );
    return `Chính sách: ${policyName(key)}`;
  }
  if (r.kind === "ROUTE") {
    const ref = String(
      (r.after as { ref?: string } | null)?.ref ??
        (r.before as { ref?: string } | null)?.ref ??
        r.target_key,
    );
    return `Thay đổi tuyến ${ref}`;
  }
  return r.reason || r.target_key;
}

export function ChangeRequestsPage({ onNavigate }: ChangeRequestsPageProps) {
  const { api } = useAuth();
  const [statusFilter, setStatusFilter] = useState<string>("PENDING");
  const [kindFilter, setKindFilter] = useState<ChangeKind | "">("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const { busy, run } = useAsyncAction();

  const list = usePagedList<ChangeRequestItem>(
    useCallback(
      (cursor) =>
        api.listChangeRequests({
          status: statusFilter || undefined,
          kind: kindFilter || undefined,
          limit: PAGE_SIZE,
          cursor,
        }),
      [api, statusFilter, kindFilter],
    ),
  );

  // Tự chọn mục đầu tiên khi đổi bộ lọc hoặc tải xong.
  useEffect(() => {
    if (list.items.length === 0) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !list.items.some((x) => x.id === selectedId)) {
      setSelectedId(list.items[0].id);
      setRejecting(false);
      setRejectReason("");
    }
  }, [list.items, selectedId]);

  const selected = list.items.find((x) => x.id === selectedId) ?? list.items[0] ?? null;

  // Phím J / K hoặc mũi tên để chuyển nhanh giữa các yêu cầu.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (!list.items.length || !selected) return;
      const idx = list.items.findIndex((x) => x.id === selected.id);
      if (idx < 0) return;
      if (e.key === "ArrowDown" || e.key === "j") {
        e.preventDefault();
        const next = list.items[Math.min(list.items.length - 1, idx + 1)];
        setSelectedId(next.id);
        setRejecting(false);
        setRejectReason("");
        setNotice(null);
      } else if (e.key === "ArrowUp" || e.key === "k") {
        e.preventDefault();
        const prev = list.items[Math.max(0, idx - 1)];
        setSelectedId(prev.id);
        setRejecting(false);
        setRejectReason("");
        setNotice(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [list.items, selected]);

  const tabs = [
    {
      value: "PENDING",
      label: statusFilter === "PENDING" && list.items.length > 0 ? `Chờ duyệt (${list.items.length})` : "Chờ duyệt",
    },
    { value: "APPROVED", label: "Đã duyệt" },
    { value: "REJECTED", label: "Từ chối" },
    { value: "", label: "Tất cả" },
  ];

  async function handleApprove(item: ChangeRequestItem) {
    setNotice(null);
    await run(async () => {
      try {
        await api.approveChangeRequest(item.id);
        setNotice({ tone: "ok", text: `Đã duyệt: ${summarizeChangeTitle(item)}.` });
        setRejecting(false);
        setRejectReason("");
        await list.reload();
      } catch (err) {
        setNotice({ tone: "error", text: errorText(err, "Không thể duyệt yêu cầu.") });
      }
    });
  }

  async function handleReject(item: ChangeRequestItem) {
    if (!rejectReason.trim()) {
      setNotice({ tone: "error", text: "Vui lòng nhập lý do từ chối." });
      return;
    }
    setNotice(null);
    await run(async () => {
      try {
        await api.rejectChangeRequest(item.id, rejectReason.trim());
        setNotice({ tone: "ok", text: `Đã từ chối: ${summarizeChangeTitle(item)}.` });
        setRejecting(false);
        setRejectReason("");
        await list.reload();
      } catch (err) {
        setNotice({ tone: "error", text: errorText(err, "Không thể từ chối yêu cầu.") });
      }
    });
  }

  const diffRows = selected ? buildComparisonRows(selected) : [];
  const reenabled = selected && selected.kind === "ROUTE" ? reenabledMethods(selected.before, selected.after) : [];
  const selectedStatus = selected
    ? (STATUS_META[selected.status] ?? { label: selected.status, tone: "trung-tinh" as BadgeTone })
    : null;

  return (
    <section className="tb-page" aria-labelledby="aa2-title">
      <PageHeader
        id="aa2-title"
        title="Chờ duyệt"
        subtitle="Thay đổi do Quản lý Trung tâm gửi"
      >
        <Tabs
          label="Trạng thái yêu cầu"
          items={tabs}
          value={statusFilter}
          onChange={(next) => {
            setStatusFilter(next);
            setNotice(null);
            setRejecting(false);
            setRejectReason("");
          }}
        />
      </PageHeader>

      <div className="tb-cr-toolbar">
        <div className="tb-cr-chips" role="group" aria-label="Lọc nhanh theo loại">
          {KIND_CHIPS.map((chip) => {
            const active = kindFilter === chip.value;
            return (
              <button
                key={chip.value || "ALL"}
                type="button"
                className={`tb-cr-chip${active ? " tb-cr-chip--active" : ""}`}
                aria-pressed={active}
                onClick={() => {
                  setKindFilter(chip.value);
                  setNotice(null);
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

      {notice ? (
        <div className="tb-cr-notice">
          <AlertBanner tone={notice.tone === "ok" ? "ok" : "error"}>{notice.text}</AlertBanner>
        </div>
      ) : null}

      <ListState
        list={{ ...list, loading: list.loading && !list.items.length }}
        emptyTitle="Không có yêu cầu thay đổi nào."
      >
        <div className="tb-cr-split">
          <div className="tb-cr-queue" role="listbox" aria-label="Danh sách yêu cầu thay đổi">
            {list.items.map((item) => {
              const isSelected = selected?.id === item.id;
              const status = STATUS_META[item.status] ?? { label: item.status, tone: "trung-tinh" as BadgeTone };
              const sensitive = SENSITIVE_KINDS.has(item.kind);
              return (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={[
                    "tb-cr-item",
                    isSelected ? "tb-cr-item--active" : "",
                    sensitive ? "tb-cr-item--sensitive" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  onClick={() => {
                    setSelectedId(item.id);
                    setRejecting(false);
                    setRejectReason("");
                    setNotice(null);
                  }}
                >
                  <div className="tb-cr-item-top">
                    <span className="tb-cr-kind">{KIND_LABEL[item.kind] ?? item.kind}</span>
                    {sensitive ? <span className="tb-cr-risk">Kiểm tra kỹ</span> : null}
                    <span className="tb-cr-item-status">
                      <Badge tone={status.tone}>{status.label}</Badge>
                    </span>
                  </div>
                  <div className="tb-cr-item-title">{summarizeChangeTitle(item)}</div>
                  <div className="tb-cr-item-meta">
                    <span>{item.created_by_name || item.created_by.slice(0, 8)}</span>
                    <span>·</span>
                    <span>
                      {item.kind === "REFUND" ? "Ngay khi duyệt" : formatDateVn(item.effective_from)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {selected && selectedStatus ? (
            <aside className="tb-cr-detail" aria-label="Chi tiết yêu cầu đang chọn">
              <div className="tb-cr-detail-head">
                <div>
                  <div className="tb-cr-detail-badges">
                    <span className="tb-cr-kind">{KIND_LABEL[selected.kind] ?? selected.kind}</span>
                    <Badge tone={selectedStatus.tone}>{selectedStatus.label}</Badge>
                    {SENSITIVE_KINDS.has(selected.kind) ? (
                      <span className="tb-cr-risk">Ảnh hưởng tiền</span>
                    ) : null}
                  </div>
                  <h2 className="tb-cr-detail-title">{summarizeChangeTitle(selected)}</h2>
                  <p className="tb-muted">
                    {selected.created_by_name || selected.created_by} gửi{" "}
                    {selected.created_at ? formatDayTime(selected.created_at) : ""} · Hiệu lực:{" "}
                    {selected.kind === "REFUND"
                      ? "Ngay khi duyệt"
                      : formatDateVn(selected.effective_from)}
                  </p>
                </div>
                <Button
                  variant="link"
                  onClick={() => onNavigate(`/admin/change-requests/${selected.id}`)}
                >
                  Mở toàn màn
                </Button>
              </div>

              {selected.kind === "PAYEE" ? (
                <AlertBanner tone="warn">
                  Thay đổi tài khoản nhận tiền VietQR — kiểm tra kỹ mã ngân hàng (BIN) và số tài khoản trước khi duyệt.
                </AlertBanner>
              ) : null}
              {selected.kind === "REFUND" ? (
                <AlertBanner tone="warn">
                  Tiền sẽ được hoàn vào ví hành khách ngay sau khi bạn bấm duyệt.
                </AlertBanner>
              ) : null}
              {reenabled.length > 0 ? (
                <AlertBanner tone="warn">
                  Duyệt thay đổi này sẽ bật lại cách xuống xe đang tắt khẩn cấp: {reenabled.join(", ")}.
                </AlertBanner>
              ) : null}

              {selected.reason ? (
                <div className="tb-cr-reason">
                  <span className="tb-cr-section-label">Lý do đề xuất</span>
                  <p>{selected.reason}</p>
                </div>
              ) : null}

              <div className="tb-cr-diff-wrap">
                <span className="tb-cr-section-label">So sánh Trước → Sau</span>
                <table className="tb-cr-diff-table">
                  <thead>
                    <tr>
                      <th scope="col">Hạng mục</th>
                      <th scope="col">Trước</th>
                      <th scope="col">Sau</th>
                      <th scope="col" className="tb-right">
                        Chênh lệch
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {diffRows.map((row) => {
                      const changed = row.before !== row.after;
                      return (
                        <tr key={row.label} className={changed ? "tb-cr-row--changed" : ""}>
                          <td className="tb-cr-col-label">{row.label}</td>
                          <td className="tb-cr-col-before">{row.before}</td>
                          <td className="tb-cr-col-after">{row.after}</td>
                          <td className="tb-right tb-cr-col-diff">{row.diff}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {selected.status === "PENDING" ? (
                <div className="tb-cr-actions">
                  {!rejecting ? (
                    <div className="tb-cr-action-row">
                      <Button
                        size="lg"
                        disabled={busy}
                        onClick={() => void handleApprove(selected)}
                      >
                        {busy ? "Đang xử lý..." : "Duyệt & áp dụng"}
                      </Button>
                      <Button
                        variant="danger"
                        size="lg"
                        disabled={busy}
                        onClick={() => {
                          setRejecting(true);
                          setNotice(null);
                        }}
                      >
                        Từ chối
                      </Button>
                    </div>
                  ) : (
                    <div className="tb-cr-reject-box">
                      <label className="tb-label" htmlFor="cr-inline-reject">
                        Lý do từ chối
                      </label>
                      <textarea
                        id="cr-inline-reject"
                        className="tb-cr-textarea"
                        rows={3}
                        placeholder="Ghi rõ lý do để người soạn chỉnh lại..."
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        autoFocus
                      />
                      <div className="tb-cr-action-row">
                        <Button
                          variant="danger-solid"
                          disabled={busy || !rejectReason.trim()}
                          onClick={() => void handleReject(selected)}
                        >
                          {busy ? "Đang gửi..." : "Xác nhận từ chối"}
                        </Button>
                        <Button
                          variant="secondary"
                          disabled={busy}
                          onClick={() => {
                            setRejecting(false);
                            setRejectReason("");
                          }}
                        >
                          Hủy
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              ) : selected.reject_reason ? (
                <div className="tb-cr-reason">
                  <span className="tb-cr-section-label">Lý do từ chối</span>
                  <p>{selected.reject_reason}</p>
                </div>
              ) : null}
            </aside>
          ) : null}
        </div>
      </ListState>
    </section>
  );
}

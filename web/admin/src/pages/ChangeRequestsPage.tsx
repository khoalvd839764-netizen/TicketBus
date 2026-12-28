import React, { useCallback, useEffect, useMemo, useState } from "react";
import type {
  ChangeKind,
  ChangeRequestItem,
  ChangeStatus,
  RouteSummary,
} from "@ticketbus/api-client";
import {
  AlertBanner,
  Badge,
  Button,
  ConfirmModal,
  PageHeader,
  StateView,
  Tabs,
  type BadgeTone,
} from "../components";
import {
  approveButtonLabel,
  buildComparisonRows,
  canApproveChangeRequest,
  confirmApproveDescription,
  effectiveLabel,
  isOverdueChangeRequest,
  isSelfCreated,
  summarizeChangeTitle,
} from "../features/changeRequests";
import { useAttention } from "../features/attention/AttentionContext";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { formatDayTime } from "../features/format";
import { PAGE_SIZE, usePagedList } from "../features/list/usePagedList";
import { useResource } from "../features/list/useResource";
import { ChangeNoticesModal } from "../features/qaReportModals";
import { reenabledMethods } from "../features/routes/routeChange";

export { summarizeChangeTitle };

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

interface DetailState {
  id: string | null;
  data: ChangeRequestItem | null;
  loading: boolean;
  error: unknown;
}

export function ChangeRequestsPage({ onNavigate }: ChangeRequestsPageProps) {
  const { api, adminMe } = useAuth();
  const [statusFilter, setStatusFilter] = useState<string>("PENDING");
  const [kindFilter, setKindFilter] = useState<ChangeKind | "">("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [keptResult, setKeptResult] = useState<ChangeRequestItem | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [noticesOpen, setNoticesOpen] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const { data: attention, reload: loadAttention } = useAttention();
  const [detailTick, setDetailTick] = useState(0);
  const [detailState, setDetailState] = useState<DetailState>({
    id: null,
    data: null,
    loading: false,
    error: null,
  });
  const { busy, run } = useAsyncAction();
  const routesRes = useResource<{ items: RouteSummary[] }>(useCallback(() => api.listPublicRoutes(), [api]));
  const routeLookup = useMemo(() => {
    const map = new Map<string, { ref: string; name?: string | null }>();
    for (const r of routesRes.data?.items ?? []) map.set(r.id, { ref: r.ref, name: r.name });
    return map;
  }, [routesRes.data]);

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

  // Tự chọn mục đầu tiên khi đổi bộ lọc hoặc tải xong (nhưng không nhảy mục sau khi vừa xử lý xong).
  useEffect(() => {
    if (keptResult) return;
    if (list.items.length === 0) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !list.items.some((x) => x.id === selectedId)) {
      setSelectedId(list.items[0].id);
      setRejecting(false);
      setRejectReason("");
    }
  }, [list.items, selectedId, keptResult]);

  const listSelected = keptResult
    ? null
    : (list.items.find((x) => x.id === selectedId) ?? list.items[0] ?? null);

  // C3: Gọi API chi tiết mỗi khi đổi yêu cầu để có affected_routes, decision_no, company_change đầy đủ.
  useEffect(() => {
    if (keptResult || !listSelected) return;
    const id = listSelected.id;
    let active = true;
    setDetailState({ id, data: null, loading: true, error: null });
    api
      .getChangeRequest(id)
      .then((data) => {
        if (active) setDetailState({ id, data, loading: false, error: null });
      })
      .catch((error: unknown) => {
        if (active) setDetailState({ id, data: null, loading: false, error });
      });
    return () => {
      active = false;
    };
  }, [api, listSelected?.id, keptResult, detailTick]);

  const detailReady = Boolean(
    keptResult ||
      (listSelected &&
        detailState.id === listSelected.id &&
        detailState.data &&
        !detailState.loading &&
        !detailState.error),
  );

  const selected: ChangeRequestItem | null = keptResult
    ? keptResult
    : listSelected && detailState.id === listSelected.id && detailState.data
      ? detailState.data
      : listSelected;

  const selectItem = useCallback((id: string) => {
    setKeptResult(null);
    setSelectedId(id);
    setConfirmOpen(false);
    setRejecting(false);
    setRejectReason("");
    setNotice(null);
  }, []);

  // Phím J / K hoặc mũi tên để chuyển nhanh giữa các yêu cầu.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (confirmOpen || !list.items.length) return;
      const currentId = keptResult ? null : (listSelected?.id ?? null);
      const idx = currentId ? list.items.findIndex((x) => x.id === currentId) : -1;
      if (e.key === "ArrowDown" || e.key === "j") {
        e.preventDefault();
        const nextIdx = idx < 0 ? 0 : Math.min(list.items.length - 1, idx + 1);
        selectItem(list.items[nextIdx].id);
      } else if (e.key === "ArrowUp" || e.key === "k") {
        e.preventDefault();
        const prevIdx = idx < 0 ? list.items.length - 1 : Math.max(0, idx - 1);
        selectItem(list.items[prevIdx].id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [list.items, listSelected, keptResult, confirmOpen, selectItem]);

  const pendingTotal = attention?.change_requests.total;
  const overdueTotal = attention?.change_requests.overdue ?? 0;

  const tabs = [
    {
      value: "PENDING",
      label: pendingTotal !== undefined ? `Chờ duyệt (${pendingTotal})` : "Chờ duyệt",
    },
    { value: "APPROVED", label: "Đã duyệt" },
    { value: "REJECTED", label: "Từ chối" },
    { value: "", label: "Tất cả" },
  ];

  async function handleApprove(item: ChangeRequestItem) {
    setNotice(null);
    await run(async () => {
      try {
        const updated = await api.approveChangeRequest(item.id);
        setConfirmOpen(false);
        setKeptResult(updated);
        setSelectedId(updated.id);
        setRejecting(false);
        setRejectReason("");
        setNotice({ tone: "ok", text: `Đã duyệt: ${summarizeChangeTitle(updated, routeLookup)}.` });
        await Promise.allSettled([list.reload(), loadAttention()]);
      } catch (err) {
        setConfirmOpen(false);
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
        const updated = await api.rejectChangeRequest(item.id, rejectReason.trim());
        setKeptResult(updated);
        setSelectedId(updated.id);
        setRejecting(false);
        setRejectReason("");
        setNotice({ tone: "ok", text: `Đã từ chối: ${summarizeChangeTitle(updated, routeLookup)}.` });
        await Promise.allSettled([list.reload(), loadAttention()]);
      } catch (err) {
        setNotice({ tone: "error", text: errorText(err, "Không thể từ chối yêu cầu.") });
      }
    });
  }

  const diffRows = selected ? buildComparisonRows(selected) : [];
  const reenabled =
    selected && selected.kind === "ROUTE" ? reenabledMethods(selected.before, selected.after) : [];
  const selectedStatus = selected
    ? (STATUS_META[selected.status] ?? { label: selected.status, tone: "trung-tinh" as BadgeTone })
    : null;
  const selectedOverdue = selected ? isOverdueChangeRequest(selected) : false;
  const currentUserId = adminMe?.session.user_id;
  const selectedSelfCreated = selected ? isSelfCreated(selected, currentUserId) : false;
  const approveCheck = selected
    ? canApproveChangeRequest(selected, currentUserId)
    : { ok: false, reason: null };
  const detailLoading = Boolean(!keptResult && listSelected && detailState.id === listSelected.id && detailState.loading);
  const detailError = !keptResult && listSelected && detailState.id === listSelected.id ? detailState.error : null;

  const hasContent = Boolean(keptResult) || list.items.length > 0;
  const affectedRoutes = selected?.affected_routes ?? [];
  const companyRoutes =
    selected?.kind === "COMPANY"
      ? selected.company_change?.route
        ? [selected.company_change.route]
        : (selected.company_change?.routes ?? [])
      : [];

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
            setKeptResult(null);
            setConfirmOpen(false);
            setNotice(null);
            setRejecting(false);
            setRejectReason("");
          }}
        />
        <Button size="table" variant="secondary" onClick={() => setNoticesOpen(true)}>
          Thông báo đã gửi
        </Button>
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
                  setKeptResult(null);
                  setConfirmOpen(false);
                  setNotice(null);
                }}
              >
                {chip.label}
              </button>
            );
          })}
          {statusFilter === "PENDING" && overdueTotal > 0 ? (
            <span className="tb-badge tb-badge--xau" title="Số yêu cầu đã quá ngày hiệu lực">
              {overdueTotal} quá hạn
            </span>
          ) : null}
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

      {list.loading && !hasContent ? (
        <StateView kind="loading" />
      ) : list.error && !hasContent ? (
        <StateView
          kind="error"
          message={errorText(list.error, "Không tải được danh sách yêu cầu thay đổi.")}
          onRetry={() => void list.reload()}
        />
      ) : !hasContent ? (
        <StateView kind="empty" title="Không có yêu cầu thay đổi nào." />
      ) : (
        <div className="tb-cr-split">
          <div className="tb-cr-queue" role="listbox" aria-label="Danh sách yêu cầu thay đổi">
            {list.items.map((item) => {
              const isSelected = !keptResult && listSelected?.id === item.id;
              const status = STATUS_META[item.status] ?? {
                label: item.status,
                tone: "trung-tinh" as BadgeTone,
              };
              const sensitive = SENSITIVE_KINDS.has(item.kind);
              const overdue = isOverdueChangeRequest(item);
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
                  onClick={() => selectItem(item.id)}
                >
                  <div className="tb-cr-item-top">
                    <span className="tb-cr-kind">{KIND_LABEL[item.kind] ?? item.kind}</span>
                    {sensitive ? <span className="tb-cr-risk">Kiểm tra kỹ</span> : null}
                    <span className="tb-cr-item-status tb-badge-group">
                      {overdue ? <Badge tone="xau">Quá hạn</Badge> : null}
                      <Badge tone={status.tone}>{status.label}</Badge>
                    </span>
                  </div>
                  <div className="tb-cr-item-title">{summarizeChangeTitle(item, routeLookup)}</div>
                  <div className="tb-cr-item-meta">
                    <span>{item.created_by_name || item.created_by.slice(0, 8)}</span>
                    <span>·</span>
                    <span>{effectiveLabel(item)}</span>
                  </div>
                </button>
              );
            })}
            {list.items.length === 0 && keptResult ? (
              <p className="tb-muted tb-cr-queue-empty">Không còn yêu cầu nào trong danh sách.</p>
            ) : null}
            {list.nextCursor ? (
              <div className="tb-load-more">
                <Button variant="secondary" disabled={list.loadingMore} onClick={() => void list.loadMore()}>
                  {list.loadingMore ? "Đang tải..." : "Tải thêm"}
                </Button>
              </div>
            ) : null}
          </div>

          {selected && selectedStatus ? (
            <aside className="tb-cr-detail" aria-label="Chi tiết yêu cầu đang chọn">
              <div className="tb-cr-detail-head">
                <div>
                  <div className="tb-cr-detail-badges">
                    <span className="tb-cr-kind">{KIND_LABEL[selected.kind] ?? selected.kind}</span>
                    <Badge tone={selectedStatus.tone}>{selectedStatus.label}</Badge>
                    {selectedOverdue ? <Badge tone="xau">Quá hạn</Badge> : null}
                    {SENSITIVE_KINDS.has(selected.kind) ? (
                      <span className="tb-cr-risk">Ảnh hưởng tiền</span>
                    ) : null}
                  </div>
                  <h2 className="tb-cr-detail-title">{summarizeChangeTitle(selected, routeLookup)}</h2>
                  <p className="tb-muted">
                    {selected.created_by_name || selected.created_by} gửi{" "}
                    {selected.created_at ? formatDayTime(selected.created_at) : ""} · Hiệu lực:{" "}
                    {effectiveLabel(selected)}
                  </p>
                </div>
                <Button
                  variant="link"
                  onClick={() => onNavigate(`/admin/change-requests/${selected.id}`)}
                >
                  Mở toàn màn
                </Button>
              </div>

              {detailError ? (
                <AlertBanner tone="error">
                  <span>{errorText(detailError, "Không tải được chi tiết yêu cầu.")}</span>{" "}
                  <Button
                    variant="link"
                    onClick={() => setDetailTick((t) => t + 1)}
                  >
                    Thử lại
                  </Button>
                </AlertBanner>
              ) : null}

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
              {selected.status === "PENDING" && !approveCheck.ok && approveCheck.reason ? (
                <AlertBanner tone="warn">{approveCheck.reason}</AlertBanner>
              ) : null}

              <div className="tb-cr-meta-grid">
                <div className="tb-cr-reason">
                  <span className="tb-cr-section-label">Số quyết định &amp; ảnh hưởng</span>
                  {selected.decision_no ? (
                    <p>
                      Số quyết định: <strong>{selected.decision_no}</strong>
                    </p>
                  ) : null}
                  {detailLoading ? (
                    <p className="tb-muted">Đang tải danh sách tuyến bị ảnh hưởng...</p>
                  ) : detailError ? (
                    <p className="tb-muted">Chưa tải được danh sách tuyến bị ảnh hưởng.</p>
                  ) : affectedRoutes.length > 0 ? (
                    <p>
                      {affectedRoutes.length} tuyến:{" "}
                      {affectedRoutes.map((r) => `Tuyến ${r.ref}`).join(", ")}.
                    </p>
                  ) : companyRoutes.length > 0 ? (
                    <p>
                      {companyRoutes.length} tuyến:{" "}
                      {companyRoutes.map((r) => `Tuyến ${r.ref} – ${r.name}`).join(", ")}.
                    </p>
                  ) : (
                    <p className="tb-muted">
                      {selected.kind === "REFUND"
                        ? "Hoàn tiền vào ví hành khách ngay khi duyệt (trừ vào nợ trước nếu có)."
                        : selected.kind === "PAYEE"
                          ? "Cập nhật tài khoản nhận tiền nạp ví VietQR ngay khi duyệt."
                          : selected.kind === "COMPANY"
                            ? "Áp dụng thay đổi trạng thái đơn vị vận tải."
                            : selected.target_key.startsWith("fare_group:new:")
                              ? "Chưa có tuyến nào. Sau khi duyệt, chuyển tuyến sang nhóm này ở màn Tuyến."
                              : "Không ảnh hưởng tuyến hiện hành."}
                    </p>
                  )}
                </div>

                {selected.reason ? (
                  <div className="tb-cr-reason">
                    <span className="tb-cr-section-label">Lý do đề xuất</span>
                    <p>{selected.reason}</p>
                  </div>
                ) : null}
              </div>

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

              {keptResult ? (
                <div className="tb-cr-actions">
                  <div className="tb-cr-action-row">
                    {list.items.length > 0 ? (
                      <Button
                        size="lg"
                        onClick={() => selectItem(list.items[0].id)}
                      >
                        Xem yêu cầu tiếp theo
                      </Button>
                    ) : null}
                    <Button
                      variant="secondary"
                      size="lg"
                      onClick={() => onNavigate(`/admin/change-requests/${selected.id}`)}
                    >
                      Xem chi tiết
                    </Button>
                  </div>
                </div>
              ) : selected.status === "PENDING" ? (
                <div className="tb-cr-actions">
                  {!rejecting ? (
                    <div className="tb-cr-action-row">
                      <Button
                        size="lg"
                        disabled={busy || !detailReady || !approveCheck.ok}
                        onClick={() => setConfirmOpen(true)}
                      >
                        {busy
                          ? "Đang xử lý..."
                          : detailLoading
                            ? "Đang tải chi tiết..."
                            : approveButtonLabel(selected)}
                      </Button>
                      <Button
                        variant="danger"
                        size="lg"
                        disabled={busy || selectedSelfCreated}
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
      )}

      <ConfirmModal
        open={Boolean(confirmOpen && selected && !keptResult)}
        title="Xác nhận duyệt yêu cầu"
        description={selected ? confirmApproveDescription(selected) : ""}
        confirmLabel={selected ? approveButtonLabel(selected) : "Xác nhận duyệt"}
        busy={busy}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => {
          if (selected) void handleApprove(selected);
        }}
      />
      {noticesOpen ? <ChangeNoticesModal onClose={() => setNoticesOpen(false)} /> : null}
    </section>
  );
}

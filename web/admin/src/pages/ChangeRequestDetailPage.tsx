import React, { useCallback, useMemo, useState } from "react";
import type { ChangeRequestItem, RouteSummary } from "@ticketbus/api-client";
import {
  AlertBanner,
  Badge,
  Button,
  ConfirmModal,
  FormField,
  PageHeader,
  StateView,
} from "../components";
import {
  approveButtonLabel,
  buildComparisonRows,
  canApproveChangeRequest,
  confirmApproveDescription,
  effectiveLabel,
  formatDateVn,
  isOverdueChangeRequest,
  isSelfCreated,
  summarizeChangeTitle,
} from "../features/changeRequests";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { formatDayTime } from "../features/format";
import { useResource } from "../features/list/useResource";
import { reenabledMethods } from "../features/routes/routeChange";

export { buildComparisonRows, formatDateVn };

export interface ChangeRequestDetailPageProps {
  requestId: string;
  onNavigate: (path: string) => void;
}

export function ChangeRequestDetailPage({ requestId, onNavigate }: ChangeRequestDetailPageProps) {
  const { api, adminMe } = useAuth();
  const [rejectReason, setRejectReason] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const { busy, run } = useAsyncAction();

  const res = useResource<ChangeRequestItem>(
    useCallback(() => api.getChangeRequest(requestId), [api, requestId]),
  );
  const routesRes = useResource<{ items: RouteSummary[] }>(useCallback(() => api.listPublicRoutes(), [api]));
  const routeLookup = useMemo(() => {
    const map = new Map<string, { ref: string; name?: string | null }>();
    for (const r of routesRes.data?.items ?? []) map.set(r.id, { ref: r.ref, name: r.name });
    return map;
  }, [routesRes.data]);

  if (res.loading && !res.data) return <StateView kind="loading" />;
  if (res.error || !res.data) {
    return (
      <section className="tb-page">
        <StateView kind="error" message={errorText(res.error, "Không tìm thấy yêu cầu thay đổi.")} />
        <div style={{ marginTop: 16 }}>
          <Button variant="secondary" onClick={() => onNavigate("/admin/change-requests")}>
            Quay lại danh sách
          </Button>
        </div>
      </section>
    );
  }

  const item = res.data;
  const rows = buildComparisonRows(item);
  const reenabled = item.kind === "ROUTE" ? reenabledMethods(item.before, item.after) : [];
  const effLabel = effectiveLabel(item);
  const overdue = isOverdueChangeRequest(item);
  const currentUserId = adminMe?.session.user_id;
  const selfCreated = isSelfCreated(item, currentUserId);
  const approveCheck = canApproveChangeRequest(item, currentUserId);
  const companyRoutes =
    item.kind === "COMPANY"
      ? item.company_change?.route
        ? [item.company_change.route]
        : (item.company_change?.routes ?? [])
      : [];

  async function onApprove() {
    setMsg(null);
    await run(async () => {
      try {
        await api.approveChangeRequest(item.id);
        setConfirmOpen(false);
        setMsg({ tone: "ok", text: `Đã duyệt: ${summarizeChangeTitle(item, routeLookup)}.` });
        await res.reload();
      } catch (err) {
        setConfirmOpen(false);
        setMsg({ tone: "error", text: errorText(err, "Không thể duyệt yêu cầu.") });
      }
    });
  }

  async function onReject() {
    if (!rejectReason.trim()) {
      setMsg({ tone: "error", text: "Vui lòng nhập lý do từ chối." });
      return;
    }
    setMsg(null);
    await run(async () => {
      try {
        await api.rejectChangeRequest(item.id, rejectReason.trim());
        setMsg({ tone: "ok", text: `Đã từ chối: ${summarizeChangeTitle(item, routeLookup)}.` });
        await res.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không thể từ chối yêu cầu.") });
      }
    });
  }

  return (
    <section className="tb-page" aria-labelledby="aa3-title">
      <PageHeader
        id="aa3-title"
        title={summarizeChangeTitle(item, routeLookup)}
        subtitle={`${item.created_by_name || item.created_by} gửi ${item.created_at ? formatDayTime(item.created_at) : ""}, hiệu lực ${effLabel}`}
      >
        {overdue ? <Badge tone="xau">Quá hạn</Badge> : null}
        <Badge tone={item.status === "APPROVED" ? "tot" : item.status === "REJECTED" ? "xau" : "cho"}>
          {item.status === "PENDING"
            ? "Chờ duyệt"
            : item.status === "APPROVED"
              ? "Đã duyệt"
              : item.status === "REJECTED"
                ? "Từ chối"
                : item.status}
        </Badge>
        <Button variant="secondary" onClick={() => onNavigate("/admin/change-requests")}>
          Quay lại
        </Button>
      </PageHeader>

      {msg ? (
        <div style={{ marginBottom: 16 }}>
          <AlertBanner tone={msg.tone === "ok" ? "ok" : "error"}>{msg.text}</AlertBanner>
        </div>
      ) : null}

      {item.status === "PENDING" && !approveCheck.ok && approveCheck.reason ? (
        <div style={{ marginBottom: 16 }}>
          <AlertBanner tone="warn">{approveCheck.reason}</AlertBanner>
        </div>
      ) : null}

      {reenabled.length > 0 && (item.status === "PENDING" || item.status === "DRAFT" || item.status === "APPROVED") ? (
        <div style={{ marginBottom: 16 }}>
          <AlertBanner tone="error">
            {item.status === "APPROVED" ? "Yêu cầu này đã bật lại" : "Duyệt yêu cầu này sẽ bật lại"} cách xác nhận xuống
            đang bị tắt khẩn cấp: {reenabled.join(", ")}. Có hiệu lực ngay khi duyệt, không chờ ngày hiệu lực.
          </AlertBanner>
        </div>
      ) : null}

      <div
        style={{
          background: "var(--mau-xanh-dong-co)",
          color: "var(--mau-trang-nga)",
          border: "1.5px solid var(--mau-vang-dong)",
          borderRadius: 20,
          padding: 28,
          marginBottom: 24,
        }}
      >
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1.6fr 1fr 1fr 0.8fr",
            gap: 16,
            paddingBottom: 12,
            borderBottom: "1px solid var(--mau-vang-dong)",
            fontSize: 13,
            opacity: 0.85,
          }}
        >
          <span>Mục thay đổi</span>
          <span style={{ textAlign: "right" }}>Đang chạy</span>
          <span style={{ textAlign: "right" }}>Mới</span>
          <span style={{ textAlign: "right" }}>Chênh lệch</span>
        </div>
        {rows.map((row) => (
          <div
            key={row.label}
            style={{
              display: "grid",
              gridTemplateColumns: "1.6fr 1fr 1fr 0.8fr",
              gap: 16,
              padding: "18px 0",
              borderBottom: "1px solid var(--mau-xanh-xe-buyt)",
              alignItems: "center",
            }}
          >
            <strong style={{ fontSize: 18 }}>{row.label}</strong>
            <span className="tb-num" style={{ textAlign: "right", fontSize: 20, fontWeight: 700 }}>
              {row.before}
            </span>
            <span
              className="tb-num"
              style={{ textAlign: "right", fontSize: 22, fontWeight: 700, color: "var(--mau-vang-dong)" }}
            >
              {row.after}
            </span>
            <span className="tb-num" style={{ textAlign: "right", fontSize: 15, fontWeight: 600 }}>
              {row.diff}
            </span>
          </div>
        ))}
      </div>

      <div className="tb-form-grid-2" style={{ gap: 24, marginBottom: 24 }}>
        <div>
          <h3 style={{ fontSize: 16, marginBottom: 6 }}>Ảnh hưởng</h3>
          {item.affected_routes && item.affected_routes.length > 0 ? (
            <p className="tb-muted">
              {item.affected_routes.length} tuyến:{" "}
              {item.affected_routes.map((r) => `Tuyến ${r.ref}`).join(", ")}.
            </p>
          ) : companyRoutes.length > 0 ? (
            <p className="tb-muted">
              {companyRoutes.length} tuyến:{" "}
              {companyRoutes.map((r) => `Tuyến ${r.ref} – ${r.name}`).join(", ")}.
            </p>
          ) : (
            <p className="tb-muted">
              {item.kind === "REFUND"
                ? "Hoàn tiền vào ví hành khách ngay khi duyệt (trừ vào nợ trước nếu có)."
                : item.kind === "COMPANY"
                  ? "Yêu cầu hồ sơ / hợp đồng / chuyển giao tuyến đơn vị vận tải."
                  : item.target_key.startsWith("fare_group:new:")
                    ? "Chưa có tuyến nào. Sau khi duyệt, chuyển tuyến sang nhóm này ở màn Tuyến."
                    : "Không ảnh hưởng tuyến hiện hành."}
            </p>
          )}
          {item.decision_no ? (
            <p className="tb-muted" style={{ marginTop: 8 }}>
              Số quyết định: <strong>{item.decision_no}</strong>
            </p>
          ) : null}
        </div>
        <div>
          <h3 style={{ fontSize: 16, marginBottom: 6 }}>Lý do của người soạn</h3>
          <p className="tb-muted">{item.reason}</p>
          {item.reject_reason ? (
            <p style={{ marginTop: 8, color: "var(--mau-tu-choi)" }}>
              Lý do từ chối: <strong>{item.reject_reason}</strong>
            </p>
          ) : null}
        </div>
      </div>

      {item.status === "PENDING" ? (
        <>
          <FormField id="aa3-reject-reason" label="Lý do nếu từ chối">
            <textarea
              id="aa3-reject-reason"
              className="tb-input"
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Bắt buộc nhập khi bấm Từ chối..."
            />
          </FormField>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 12, marginTop: 20 }}>
            <Button variant="secondary" disabled={busy || selfCreated} onClick={() => void onReject()}>
              Từ chối
            </Button>
            <Button
              variant="primary"
              disabled={busy || !approveCheck.ok}
              onClick={() => setConfirmOpen(true)}
            >
              {busy ? "Đang xử lý..." : approveButtonLabel(item)}
            </Button>
          </div>
        </>
      ) : null}

      <ConfirmModal
        open={confirmOpen}
        title="Xác nhận duyệt yêu cầu"
        description={confirmApproveDescription(item)}
        confirmLabel={approveButtonLabel(item)}
        busy={busy}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => void onApprove()}
      />
    </section>
  );
}

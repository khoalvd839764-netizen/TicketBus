import React, { useCallback, useMemo, useState } from "react";
import type { ChangeKind, ChangeRequestItem, ChangeStatus, RouteSummary } from "@ticketbus/api-client";
import {
  AlertBanner,
  Badge,
  Button,
  DataTable,
  FilterBar,
  FilterSelect,
  FormField,
  ListState,
  Modal,
  PageHeader,
  Tabs,
  type Column,
} from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import {
  buildComparisonRows,
  effectiveLabel,
  isOverdueChangeRequest,
  summarizeChangeTitle,
} from "../features/changeRequests";
import { errorText } from "../features/errors";
import { formatDayTime, tomorrowIsoLocal } from "../features/format";
import { PAGE_SIZE, usePagedList } from "../features/list/usePagedList";
import { useResource } from "../features/list/useResource";
import { ChangeNoticesModal } from "../features/qaReportModals";

const TABS: Array<{ value: "" | ChangeStatus; label: string }> = [
  { value: "", label: "Tất cả" },
  { value: "PENDING", label: "Chờ duyệt" },
  { value: "DRAFT", label: "Nháp" },
  { value: "REJECTED", label: "Bị từ chối" },
  { value: "APPROVED", label: "Đã duyệt" },
  { value: "CANCELLED", label: "Đã rút" },
];

const KIND_LABEL: Record<string, string> = {
  FARE: "Giá vé",
  POLICY: "Chính sách",
  ROUTE: "Tuyến xe",
  COMPANY: "Đơn vị vận tải",
  PAYEE: "Tài khoản nhận tiền",
};

const STATUS_META: Record<ChangeStatus, { label: string; tone: "tot" | "cho" | "xau" | "trung-tinh" }> = {
  DRAFT: { label: "Nháp", tone: "trung-tinh" },
  PENDING: { label: "Chờ duyệt", tone: "cho" },
  APPROVED: { label: "Đã duyệt", tone: "tot" },
  REJECTED: { label: "Bị từ chối", tone: "xau" },
  CANCELLED: { label: "Đã rút", tone: "trung-tinh" },
};

export function CenterRequestsPage() {
  const { api, adminMe } = useAuth();
  const { busy, run } = useAsyncAction();
  const routesRes = useResource<{ items: RouteSummary[] }>(useCallback(() => api.listPublicRoutes(), [api]));
  const routeLookup = useMemo(() => {
    const map = new Map<string, { ref: string; name?: string | null }>();
    for (const r of routesRes.data?.items ?? []) map.set(r.id, { ref: r.ref, name: r.name });
    return map;
  }, [routesRes.data]);
  const [status, setStatus] = useState<"" | ChangeStatus>("");
  const [kind, setKind] = useState<"" | ChangeKind>("");
  const [viewing, setViewing] = useState<ChangeRequestItem | null>(null);
  const [noticesOpen, setNoticesOpen] = useState(false);
  const [redraft, setRedraft] = useState<ChangeRequestItem | null>(null);
  const [rdReason, setRdReason] = useState("");
  const [rdDecisionNo, setRdDecisionNo] = useState("");
  const [rdEffectiveFrom, setRdEffectiveFrom] = useState("");
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const list = usePagedList<ChangeRequestItem>(
    useCallback(
      (cursor) =>
        api.listChangeRequests({
          status: status || undefined,
          kind: kind || undefined,
          limit: PAGE_SIZE,
          cursor,
        }),
      [api, status, kind],
    ),
  );

  const myId = adminMe?.session.user_id ?? null;
  const rows = list.items.filter((r) => r.kind !== "REFUND");

  const openRedraft = (item: ChangeRequestItem) => {
    setRedraft(item);
    setRdReason(item.reason || "");
    setRdDecisionNo(item.decision_no || "");
    const needsDate = item.kind === "FARE" || item.kind === "POLICY" || item.kind === "ROUTE";
    setRdEffectiveFrom(needsDate ? tomorrowIsoLocal() : "");
    setMsg(null);
  };

  const cols: Column<ChangeRequestItem>[] = [
    {
      key: "title",
      header: "Nội dung thay đổi",
      width: 300,
      render: (r) => (
        <div style={{ display: "grid", gap: 2 }}>
          <strong>{summarizeChangeTitle(r, routeLookup)}</strong>
          <span className="tb-muted" style={{ fontSize: 12 }}>
            {KIND_LABEL[r.kind] ?? r.kind}
            {r.decision_no ? ` · ${r.decision_no}` : ""}
          </span>
        </div>
      ),
    },
    {
      key: "eff",
      header: "Hiệu lực",
      width: 130,
      render: (r) => (
        <div style={{ display: "grid", gap: 4 }}>
          <span>{effectiveLabel(r)}</span>
          {isOverdueChangeRequest(r) ? <Badge tone="xau">Quá ngày hiệu lực</Badge> : null}
        </div>
      ),
    },
    {
      key: "status",
      header: "Trạng thái",
      width: 180,
      render: (r) => {
        const meta = STATUS_META[r.status] ?? { label: r.status, tone: "trung-tinh" as const };
        return (
          <div style={{ display: "grid", gap: 4 }}>
            <Badge tone={meta.tone}>{meta.label}</Badge>
            {r.status === "REJECTED" && r.reject_reason ? (
              <span className="tb-muted" style={{ fontSize: 12 }}>
                Lý do: {r.reject_reason}
              </span>
            ) : null}
          </div>
        );
      },
    },
    {
      key: "at",
      header: "Lúc tạo",
      width: 140,
      render: (r) => (r.created_at ? formatDayTime(r.created_at) : "—"),
    },
    {
      key: "act",
      header: "",
      width: 240,
      align: "right",
      render: (r) => {
        const isMine = Boolean(myId && r.created_by === myId);
        const canRedraft = r.status === "REJECTED" || isOverdueChangeRequest(r);
        return (
          <div className="tb-table-actions">
            <Button size="table" variant="secondary" onClick={() => setViewing(r)}>
              Chi tiết
            </Button>
            {r.status === "DRAFT" && isMine ? (
              <Button
                size="table"
                variant="primary"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    setMsg(null);
                    try {
                      await api.submitChangeRequest(r.id);
                      setMsg({ tone: "ok", text: "Đã gửi yêu cầu lên Admin duyệt." });
                      await list.reload();
                    } catch (err) {
                      setMsg({ tone: "error", text: errorText(err, "Không gửi được bản nháp.") });
                    }
                  })
                }
              >
                Gửi duyệt
              </Button>
            ) : null}
            {(r.status === "DRAFT" || r.status === "PENDING") && isMine ? (
              <Button
                size="table"
                variant="secondary"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    setMsg(null);
                    try {
                      await api.cancelChangeRequest(r.id);
                      setMsg({ tone: "ok", text: "Đã rút lại yêu cầu." });
                      await list.reload();
                    } catch (err) {
                      setMsg({ tone: "error", text: errorText(err, "Không thể rút lại yêu cầu.") });
                    }
                  })
                }
              >
                Rút lại
              </Button>
            ) : null}
            {canRedraft ? (
              <Button size="table" variant="primary" disabled={busy} onClick={() => openRedraft(r)}>
                Soạn lại
              </Button>
            ) : null}
          </div>
        );
      },
    },
  ];

  return (
    <section className="tb-page" aria-labelledby="center-requests-title">
      <PageHeader
        id="center-requests-title"
        title="Yêu cầu đã gửi"
        subtitle="Theo dõi yêu cầu giá, chính sách, tuyến, đơn vị vận tải và tài khoản nhận tiền gửi Admin duyệt"
      >
        <Tabs label="Trạng thái yêu cầu" items={TABS} value={status} onChange={setStatus} />
        <Button size="table" variant="secondary" onClick={() => setNoticesOpen(true)}>
          Thông báo đã gửi
        </Button>
      </PageHeader>

      <FilterBar>
        <FilterSelect
          label="Loại thay đổi"
          value={kind}
          onChange={(v) => setKind(v as "" | ChangeKind)}
          options={[
            ["", "Tất cả loại"],
            ["FARE", "Giá vé"],
            ["POLICY", "Chính sách"],
            ["ROUTE", "Tuyến xe"],
            ["COMPANY", "Đơn vị vận tải"],
            ["PAYEE", "Tài khoản nhận tiền"],
          ]}
        />
      </FilterBar>

      {msg ? (
        <div style={{ marginBottom: 16 }}>
          <AlertBanner tone={msg.tone === "ok" ? "ok" : "error"}>{msg.text}</AlertBanner>
        </div>
      ) : null}

      <ListState
        list={{ ...list, items: rows, loading: list.loading && !list.items.length }}
        emptyTitle="Chưa có yêu cầu nào trong mục này."
      >
        <DataTable className="tb-table--r68" columns={cols} rows={rows} caption="Danh sách yêu cầu đã gửi" />
      </ListState>

      {viewing ? (
        <Modal
          title={summarizeChangeTitle(viewing, routeLookup)}
          description={`${KIND_LABEL[viewing.kind] ?? viewing.kind} · Hiệu lực: ${effectiveLabel(viewing)}`}
          onClose={() => setViewing(null)}
        >
          {viewing.status === "REJECTED" && viewing.reject_reason ? (
            <div style={{ marginBottom: 12 }}>
              <AlertBanner tone="error">
                <strong>Admin từ chối:</strong> {viewing.reject_reason}
              </AlertBanner>
            </div>
          ) : null}
          <p style={{ marginTop: 0 }}>
            <strong>Lý do đề xuất:</strong> {viewing.reason}
          </p>
          <div className="tb-table-wrap">
            <table className="tb-table">
              <thead>
                <tr>
                  <th>Mục</th>
                  <th>Cũ</th>
                  <th>Mới</th>
                  <th>Thay đổi</th>
                </tr>
              </thead>
              <tbody>
                {buildComparisonRows(viewing).map((row) => (
                  <tr key={row.label}>
                    <td><strong>{row.label}</strong></td>
                    <td>{row.before}</td>
                    <td>{row.after}</td>
                    <td>{row.diff}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="tb-modal-actions">
            <Button variant="secondary" onClick={() => setViewing(null)}>
              Đóng
            </Button>
          </div>
        </Modal>
      ) : null}

      {redraft ? (
        <Modal
          title={`Soạn lại: ${summarizeChangeTitle(redraft, routeLookup)}`}
          description="Biểu mẫu điền sẵn dữ liệu từ yêu cầu trước. Chỉnh lý do hoặc ngày hiệu lực rồi gửi lại."
          busy={busy}
          onClose={() => setRedraft(null)}
        >
          {redraft.reject_reason ? (
            <div style={{ marginBottom: 12 }}>
              <AlertBanner tone="warn">Lý do Admin từ chối trước đó: {redraft.reject_reason}</AlertBanner>
            </div>
          ) : null}
          <div style={{ display: "grid", gap: 12 }}>
            {(redraft.kind === "FARE" || redraft.kind === "POLICY" || redraft.kind === "ROUTE") ? (
              <FormField id="rd-eff" label="Ngày hiệu lực mới (sau hôm nay)">
                <input
                  id="rd-eff"
                  type="date"
                  className="tb-input"
                  min={tomorrowIsoLocal()}
                  value={rdEffectiveFrom}
                  onChange={(e) => setRdEffectiveFrom(e.target.value)}
                />
              </FormField>
            ) : null}
            <FormField id="rd-dno" label="Số quyết định (nếu có)">
              <input
                id="rd-dno"
                className="tb-input"
                value={rdDecisionNo}
                onChange={(e) => setRdDecisionNo(e.target.value)}
              />
            </FormField>
            <FormField id="rd-reason" label="Lý do gửi lại (bắt buộc)">
              <input
                id="rd-reason"
                className="tb-input"
                value={rdReason}
                onChange={(e) => setRdReason(e.target.value)}
              />
            </FormField>
          </div>
          <div className="tb-modal-actions">
            <Button variant="secondary" disabled={busy} onClick={() => setRedraft(null)}>
              Hủy
            </Button>
            <Button
              variant="primary"
              disabled={busy || !rdReason.trim()}
              onClick={() =>
                void run(async () => {
                  setMsg(null);
                  try {
                    if (redraft.status === "PENDING" && isOverdueChangeRequest(redraft) && redraft.created_by === myId) {
                      await api.cancelChangeRequest(redraft.id);
                    }
                    await api.createChangeRequest({
                      kind: redraft.kind,
                      target_key: redraft.target_key,
                      company_id: redraft.company_id ?? undefined,
                      after: redraft.after ?? {},
                      reason: rdReason.trim(),
                      decision_no: rdDecisionNo.trim() || null,
                      effective_from: rdEffectiveFrom || null,
                      submit: true,
                    });
                    setRedraft(null);
                    setMsg({ tone: "ok", text: "Đã soạn lại và gửi yêu cầu mới lên Admin duyệt." });
                    await list.reload();
                  } catch (err) {
                    setMsg({ tone: "error", text: errorText(err, "Không thể gửi lại yêu cầu.") });
                  }
                })
              }
            >
              {busy ? "Đang gửi..." : "Gửi duyệt lại"}
            </Button>
          </div>
        </Modal>
      ) : null}
      {noticesOpen ? <ChangeNoticesModal onClose={() => setNoticesOpen(false)} /> : null}
    </section>
  );
}

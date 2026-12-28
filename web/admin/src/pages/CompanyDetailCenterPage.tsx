import React, { useCallback, useState } from "react";
import type {
  CompanyDetailBe10,
  RouteSummary,
  ServiceQualityReport,
  SettledShift,
} from "@ticketbus/api-client";
import {
  AlertBanner,
  Badge,
  Button,
  DataTable,
  LoadError,
  PageHeader,
  StateView,
  Tabs,
  type Column,
} from "../components";
import { CompanyProfile } from "../components/CompanyProfile";
import { useAuth } from "../features/auth/AuthContext";
import { errorText } from "../features/errors";
import { formatDayTime, formatMoney, formatNumber, formatVnDate, todayIsoLocal } from "../features/format";
import { useResource } from "../features/list/useResource";
import { CompanyLifecycleActions } from "./CompaniesPage";
import { DevicesPage } from "./DevicesPage";
import { DispatchPage } from "./DispatchPage";
import { StaffListPage } from "./StaffListPage";
import { VehiclesPage } from "./VehiclesPage";

type CompanyTab =
  | "profile"
  | "contracts"
  | "dispatch"
  | "vehicles"
  | "staff"
  | "devices"
  | "discrepancies"
  | "quality";

const TABS: Array<{ value: CompanyTab; label: string }> = [
  { value: "profile", label: "Hồ sơ" },
  { value: "contracts", label: "Hợp đồng" },
  { value: "dispatch", label: "Điều độ" },
  { value: "vehicles", label: "Xe" },
  { value: "staff", label: "Nhân viên" },
  { value: "devices", label: "Thiết bị" },
  { value: "discrepancies", label: "Ca lệch" },
  { value: "quality", label: "Chất lượng" },
];

function daysAgoIso(days: number): string {
  const d = new Date(Date.now() - days * 86_400_000 + 7 * 3600_000);
  return d.toISOString().slice(0, 10);
}

export function CompanyDetailCenterPage({
  companyId,
  onNavigate,
}: {
  companyId: string;
  onNavigate: (path: string) => void;
}) {
  const { api } = useAuth();
  const [tab, setTab] = useState<CompanyTab>("profile");
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const detailRes = useResource<CompanyDetailBe10>(
    useCallback(() => api.getCompanyDetail(companyId), [api, companyId]),
  );
  const routesRes = useResource<{ items: RouteSummary[] }>(
    useCallback(() => api.listPublicRoutes(), [api]),
  );
  const shiftsRes = useResource<{ items: SettledShift[] } | null>(
    useCallback(
      async () =>
        tab === "discrepancies"
          ? {
              items: (await api.listAdminShifts({ status: "DISCREPANCY", limit: 100 })).items.filter(
                (s): s is SettledShift => s.status === "DISCREPANCY",
              ),
            }
          : null,
      [api, tab],
    ),
  );
  const qualityRes = useResource<ServiceQualityReport | null>(
    useCallback(
      () =>
        tab === "quality"
          ? api.getServiceQualityReport({
              from_date: daysAgoIso(30),
              to_date: todayIsoLocal(),
              company_id: companyId,
            })
          : Promise.resolve(null),
      [api, companyId, tab],
    ),
  );

  if (detailRes.loading && !detailRes.data) return <StateView kind="loading" />;
  if (detailRes.error || !detailRes.data) {
    return (
      <section className="tb-page">
        <LoadError error={detailRes.error} onRetry={() => void detailRes.reload()} />
        <div style={{ marginTop: 16 }}>
          <Button variant="secondary" onClick={() => onNavigate("/center/companies")}>
            Quay lại danh sách đơn vị
          </Button>
        </div>
      </section>
    );
  }

  const detail = detailRes.data;
  const companyShifts = (shiftsRes.data?.items ?? []).filter(
    (s) => !s.company_id || s.company_id === detail.id,
  );
  const shiftCols: Column<SettledShift>[] = [
    { key: "slip", header: "Mã phiếu", width: 120, render: (s) => <strong className="tb-num">{s.slip_code}</strong> },
    { key: "route", header: "Tuyến", width: 110, render: (s) => (s.route ? `Tuyến ${s.route.ref}` : "Quầy") },
    { key: "time", header: "Mở ca", width: 150, render: (s) => formatDayTime(s.opened_at) },
    { key: "collected", header: "Phải nộp", width: 130, align: "right", render: (s) => <span className="tb-fig">{formatMoney(s.expected_cash)}</span> },
    { key: "received", header: "Thực nhận", width: 130, align: "right", render: (s) => <span className="tb-fig">{formatMoney(s.received_cash)}</span> },
    { key: "diff", header: "Chênh lệch", width: 130, align: "right", render: (s) => <span className="tb-fig">{formatMoney(s.difference)}</span> },
  ];

  return (
    <section className="tb-page" aria-labelledby="company-detail-title">
      <PageHeader
        id="company-detail-title"
        title={detail.name}
        subtitle={`Mã DN ${detail.business_code} · ${detail.active_routes_count ?? 0} tuyến đang chạy · ${detail.vehicle_count} xe`}
      >
        <Badge tone={detail.status === "ACTIVE" ? "tot" : detail.status === "PENDING" ? "cho" : "xau"}>
          {detail.status === "ACTIVE"
            ? "Đang hoạt động"
            : detail.status === "PENDING"
              ? "Chờ kích hoạt"
              : detail.status === "SUSPENDED"
                ? "Tạm ngừng"
                : "Đã chấm dứt"}
        </Badge>
        <Button variant="secondary" onClick={() => onNavigate("/center/companies")}>
          Quay lại
        </Button>
      </PageHeader>

      <div className="tb-tabs-scroll" style={{ marginBottom: 16 }}>
        <Tabs label="Mục chi tiết đơn vị" items={TABS} value={tab} onChange={setTab} />
      </div>

      {msg ? (
        <div style={{ marginBottom: 16 }}>
          <AlertBanner tone={msg.tone === "ok" ? "ok" : "error"}>{msg.text}</AlertBanner>
        </div>
      ) : null}

      {tab === "profile" ? (
        <div className="tb-card" style={{ padding: 20 }}>
          <CompanyProfile detail={detail} />
          <CompanyLifecycleActions
            detail={detail}
            routes={routesRes.data?.items ?? []}
            onDone={async (text) => {
              setMsg({ tone: "ok", text });
              await detailRes.reload();
            }}
            onError={(text) => setMsg({ tone: "error", text })}
          />
        </div>
      ) : tab === "contracts" ? (
        <div className="tb-card" style={{ padding: 20 }}>
          <h3 style={{ marginTop: 0 }}>Hợp đồng khai thác ({detail.contracts.length})</h3>
          {detail.contracts.length === 0 ? (
            <p className="tb-muted">Chưa có hợp đồng nào.</p>
          ) : (
            <div className="tb-table-wrap">
              <table className="tb-table">
                <thead>
                  <tr>
                    <th>Số hợp đồng</th>
                    <th>Hình thức</th>
                    <th>Số quyết định</th>
                    <th>Thời hạn</th>
                    <th>Tuyến được giao</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.contracts.map((ct) => (
                    <tr key={ct.id}>
                      <td><strong>{ct.contract_no}</strong></td>
                      <td>{ct.award_type === "TENDER" ? "Đấu thầu" : "Đặt hàng"}</td>
                      <td>{ct.decision_no}</td>
                      <td>{formatVnDate(ct.starts_on)} – {formatVnDate(ct.ends_on)}</td>
                      <td>{ct.routes.map((r) => (r.name ? `Tuyến ${r.ref} — ${r.name}` : `Tuyến ${r.ref}`)).join(", ") || "Chưa có"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <CompanyLifecycleActions
            detail={detail}
            routes={routesRes.data?.items ?? []}
            onDone={async (text) => {
              setMsg({ tone: "ok", text });
              await detailRes.reload();
            }}
            onError={(text) => setMsg({ tone: "error", text })}
          />
        </div>
      ) : tab === "dispatch" ? (
        <DispatchPage readOnly companyId={detail.id} />
      ) : tab === "vehicles" ? (
        <VehiclesPage readOnly companyId={detail.id} />
      ) : tab === "staff" ? (
        <StaffListPage mode="center" companyId={detail.id} onNavigate={onNavigate} />
      ) : tab === "devices" ? (
        <DevicesPage mode="center" companyId={detail.id} onNavigate={onNavigate} />
      ) : tab === "discrepancies" ? (
        <div className="tb-card" style={{ padding: 20 }}>
          <h3 style={{ marginTop: 0 }}>Ca lệch tiền (chỉ xem)</h3>
          {shiftsRes.loading && !shiftsRes.data ? (
            <StateView kind="loading" />
          ) : shiftsRes.error ? (
            <StateView kind="error" message={errorText(shiftsRes.error, "Không tải được danh sách ca lệch.")} />
          ) : companyShifts.length === 0 ? (
            <p className="tb-muted" style={{ margin: 0 }}>Không có ca lệch tiền nào.</p>
          ) : (
            <DataTable className="tb-table--r58" columns={shiftCols} rows={companyShifts} caption="Ca lệch tiền của đơn vị" />
          )}
        </div>
      ) : (
        <div className="tb-card" style={{ padding: 20 }}>
          <h3 style={{ marginTop: 0 }}>Chất lượng phục vụ (30 ngày gần nhất, chỉ số đếm)</h3>
          {qualityRes.loading && !qualityRes.data ? (
            <StateView kind="loading" />
          ) : qualityRes.error ? (
            <StateView kind="error" message={errorText(qualityRes.error, "Không tải được số liệu chất lượng.")} />
          ) : qualityRes.data ? (
            <>
              <div className="tb-kpi-strip" style={{ marginBottom: 16 }}>
                <div className="tb-card tb-kpi-mini">
                  <span className="tb-muted">Tổng phản ánh</span>
                  <strong className="tb-fig" style={{ fontSize: 22 }}>{formatNumber(qualityRes.data.totals.total_feedback)}</strong>
                </div>
                <div className="tb-card tb-kpi-mini">
                  <span className="tb-muted">Chưa trả lời</span>
                  <strong className="tb-fig" style={{ fontSize: 22 }}>{formatNumber(qualityRes.data.totals.open_feedback)}</strong>
                </div>
                <div className="tb-card tb-kpi-mini">
                  <span className="tb-muted">Vi phạm đã kết luận</span>
                  <strong className="tb-fig" style={{ fontSize: 22 }}>{formatNumber(qualityRes.data.totals.confirmed_violations)}</strong>
                </div>
              </div>
              {qualityRes.data.by_route.length === 0 ? (
                <p className="tb-muted" style={{ margin: 0 }}>Chưa có phản ánh hoặc vi phạm nào trong 30 ngày qua.</p>
              ) : (
                <div className="tb-table-wrap">
                  <table className="tb-table">
                    <thead>
                      <tr>
                        <th>Tuyến</th>
                        <th>Thái độ</th>
                        <th>Bỏ trạm</th>
                        <th>Quên đồ</th>
                        <th>Khác</th>
                        <th>Chưa trả lời</th>
                        <th>Vi phạm</th>
                      </tr>
                    </thead>
                    <tbody>
                      {qualityRes.data.by_route.map((r) => (
                        <tr key={r.route_id || "no-route"}>
                          <td>{r.ref ? `Tuyến ${r.ref}` : "Chung đơn vị"}</td>
                          <td className="tb-num">{formatNumber(r.by_kind.ATTITUDE)}</td>
                          <td className="tb-num">{formatNumber(r.by_kind.SKIPPED_STOP)}</td>
                          <td className="tb-num">{formatNumber(r.by_kind.LOST_ITEM)}</td>
                          <td className="tb-num">{formatNumber(r.by_kind.OTHER)}</td>
                          <td className="tb-num">{formatNumber(r.open_feedback)}</td>
                          <td className="tb-num">{formatNumber(r.confirmed_violations)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          ) : null}
        </div>
      )}
    </section>
  );
}

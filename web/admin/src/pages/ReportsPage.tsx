import React, { useCallback, useState } from "react";
import type {
  ComplaintsReport,
  CounterCollectionsReport,
  OfflineSyncReport,
  ReportKind,
  ReportRows,
  ScheduleAdherenceReport,
  ServiceQualityReport,
} from "@ticketbus/api-client";
import {
  AlertBanner,
  Button,
  DataTable,
  LoadError,
  PageHeader,
  RoutePlate,
  StatPanel,
  StateView,
  Tabs,
  type Column,
  type Stat,
} from "../components";
import {
  buildReportSearch,
  resolveReportQuery,
  type ReportTab,
} from "../features/adminDashboard";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { downloadBlob } from "../features/csv";
import { errorText } from "../features/errors";
import {
  formatBigMoney,
  formatMoney,
  formatNumber,
  formatPercent,
  formatSignedMoney,
  todayIsoLocal,
} from "../features/format";
import { useResource } from "../features/list/useResource";
import { reportHeading, routeRefOf } from "../features/views";

export interface ReportsPageProps {
  mode: "admin" | "center" | "company";
  search?: string;
  onNavigate?: (path: string, replace?: boolean) => void;
}

type VisibleReportKind = Exclude<ReportKind, "offline">;
type ExtendedReportTab = ReportTab;
type Row<K extends VisibleReportKind> = ReportRows[K] & {
  id: string;
  label: string;
  route_name?: string | null;
  total?: boolean;
};

const TABS: Array<{ value: ExtendedReportTab; label: string }> = [
  { value: "revenue", label: "Doanh thu, lượt" },
  { value: "debt", label: "Nợ, thất thu" },
  { value: "reconciliation", label: "Đối soát tiền" },
  { value: "adherence", label: "Đúng lịch" },
  { value: "offline_sync", label: "Mất mạng" },
  { value: "counter_collections", label: "Thu hộ tại quầy" },
  { value: "complaints", label: "Khiếu nại, hoàn tiền" },
  { value: "service_quality", label: "Chất lượng phục vụ" },
];

const COMPLAINT_REASON_VI: Record<ComplaintsReport["by_reason"][number]["reason"], string> = {
  DOUBLE_CHARGE: "Trừ tiền 2 lần",
  WRONG_FARE: "Sai giá vé",
  NO_EXIT_REFUND: "Không hoàn chênh khi xuống",
  NOT_MY_TRIP: "Không phải lượt của tôi",
  OTHER: "Khác",
};

const REPORT_BASE: Record<ReportsPageProps["mode"], string> = {
  admin: "/admin/reports",
  center: "/center/reports",
  company: "/company/reports",
};

const fig = (text: string) => <span className="tb-fig">{text}</span>;

export function ReportsPage({ mode, search = "", onNavigate }: ReportsPageProps) {
  const { api, adminMe } = useAuth();
  const parsed = resolveReportQuery(search, mode, adminMe?.session.roles);
  const kind = parsed.tab;
  const groupBy = parsed.group;
  const forbidden = parsed.forbidden;
  const visibleTabs = TABS.filter((t) => parsed.allowed.includes(t.value));
  const today = todayIsoLocal();
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const [showEmptyRoutes, setShowEmptyRoutes] = useState(false);
  const [exportErr, setExportErr] = useState<string | null>(null);
  const { busy: exporting, run: runExport } = useAsyncAction();

  const updateQuery = (nextTab: ExtendedReportTab, nextGroup: "company" | "route") => {
    setExportErr(null);
    onNavigate?.(`${REPORT_BASE[mode]}${buildReportSearch(nextTab, nextGroup, mode)}`, true);
  };

  const isStandardReport = kind === "revenue" || kind === "debt" || kind === "reconciliation";
  const rangeErr = !from || !to ? "Chọn đủ từ ngày và đến ngày." : from > to ? "Từ ngày phải trước hoặc trùng đến ngày." : null;
  const load = useCallback(
    () =>
      forbidden || rangeErr || !isStandardReport
        ? Promise.resolve(null)
        : api.getReport(kind, { from, to, group_by: groupBy }),
    [api, kind, from, to, groupBy, rangeErr, isStandardReport, forbidden],
  );
  const state = useResource(load);
  const adhRes = useResource<ScheduleAdherenceReport | null>(
    useCallback(
      () => (forbidden || rangeErr || kind !== "adherence" ? Promise.resolve(null) : api.getScheduleAdherenceReport({ from_date: from, to_date: to })),
      [api, kind, from, to, rangeErr, forbidden],
    ),
  );
  const offRes = useResource<OfflineSyncReport | null>(
    useCallback(
      () => (forbidden || rangeErr || kind !== "offline_sync" ? Promise.resolve(null) : api.getOfflineSyncReport({ from_date: from, to_date: to })),
      [api, kind, from, to, rangeErr, forbidden],
    ),
  );
  const ccRes = useResource<CounterCollectionsReport | null>(
    useCallback(
      () =>
        forbidden || rangeErr || kind !== "counter_collections"
          ? Promise.resolve(null)
          : api.getCounterCollectionsReport({ from_date: from, to_date: to }),
      [api, kind, from, to, rangeErr, forbidden],
    ),
  );
  const compRes = useResource<ComplaintsReport | null>(
    useCallback(
      () =>
        forbidden || rangeErr || kind !== "complaints"
          ? Promise.resolve(null)
          : api.getComplaintsReport({ from_date: from, to_date: to }),
      [api, kind, from, to, rangeErr, forbidden],
    ),
  );
  const sqRes = useResource<ServiceQualityReport | null>(
    useCallback(
      () =>
        forbidden || rangeErr || kind !== "service_quality"
          ? Promise.resolve(null)
          : api.getServiceQualityReport({ from_date: from, to_date: to }),
      [api, kind, from, to, rangeErr, forbidden],
    ),
  );

  const scope = mode === "company" ? (adminMe?.company?.name ?? "Đơn vị của bạn") : "Toàn hệ thống";
  const heading = rangeErr
    ? { title: "Báo cáo", subtitle: scope }
    : reportHeading(from, to, today, scope);

  const handleExport = () =>
    runExport(async () => {
      if (forbidden) return;
      setExportErr(null);
      try {
        if (kind === "adherence") {
          const blob = await api.downloadScheduleAdherenceReport({ from_date: from, to_date: to });
          downloadBlob(blob, `ticketbus-schedule-adherence-${from}-${to}.xlsx`);
          return;
        }
        if (kind === "offline_sync") {
          const blob = await api.downloadOfflineSyncReport({ from_date: from, to_date: to });
          downloadBlob(blob, `ticketbus-offline-sync-${from}-${to}.xlsx`);
          return;
        }
        if (kind === "counter_collections") {
          const blob = await api.downloadCounterCollectionsReport({ from_date: from, to_date: to });
          downloadBlob(blob, `ticketbus-counter-collections-${from}-${to}.xlsx`);
          return;
        }
        if (kind === "complaints") {
          const blob = await api.downloadComplaintsReport({ from_date: from, to_date: to });
          downloadBlob(blob, `ticketbus-complaints-${from}-${to}.xlsx`);
          return;
        }
        if (kind === "service_quality") {
          const blob = await api.downloadServiceQualityReport({ from_date: from, to_date: to });
          downloadBlob(blob, `ticketbus-service-quality-${from}-${to}.xlsx`);
          return;
        }
        const blob = await api.downloadReport(kind, { from, to, group_by: groupBy });
        downloadBlob(blob, `ticketbus-${kind}-${from}-${to}.xlsx`);
      } catch (err) {
        setExportErr(errorText(err, "Không thể xuất file báo cáo."));
      }
    });

  const totalLabel = mode === "company" ? "Tổng" : "Toàn hệ thống";

  function labelColumn<T extends { label: string; route_name?: string | null; total?: boolean }>(width: number): Column<T> {
    return {
      key: "label",
      header: groupBy === "route" ? "Tuyến" : "Đơn vị",
      width,
      render: (r) =>
        groupBy === "route" && !r.total && r.label !== "Không rõ" ? (
          <span className="tb-route-cell">
            <RoutePlate routeRef={routeRefOf(r.label)} />
            {r.route_name ? <span className="tb-route-full-name">{r.route_name}</span> : null}
          </span>
        ) : (
          <strong>{r.label}</strong>
        ),
    };
  }

  function rowHasData(kindKey: VisibleReportKind, row: ReportRows[VisibleReportKind]): boolean {
    if (kindKey === "revenue") {
      const r = row as ReportRows["revenue"];
      return r.paid_rides !== 0 || r.free_rides !== 0 || r.revenue !== 0 || r.trips !== 0;
    }
    if (kindKey === "debt") {
      const r = row as ReportRows["debt"];
      return r.incurred !== 0 || r.collected !== 0 || r.outstanding !== 0 || r.accounts !== 0;
    }
    const r = row as ReportRows["reconciliation"];
    return r.closed_shifts !== 0 || r.expected_cash !== 0 || r.received_cash !== 0 || r.difference !== 0 || r.discrepancy_shifts !== 0;
  }

  function view<K extends VisibleReportKind>(
    stats: Stat[],
    cols: Column<Row<K>>[],
    rows: Row<K>[],
    caption: string,
    empty: string,
    className = "",
    emptyRouteCount = 0,
  ) {
    return (
      <>
        <StatPanel stats={stats} className={className} />
        {emptyRouteCount > 0 ? (
          <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 10 }}>
            <Button
              size="table"
              variant="secondary"
              aria-expanded={showEmptyRoutes}
              onClick={() => setShowEmptyRoutes((v) => !v)}
            >
              {showEmptyRoutes
                ? `Ẩn ${emptyRouteCount} tuyến không có số liệu`
                : `Hiện cả ${emptyRouteCount} tuyến không có số liệu`}
            </Button>
          </div>
        ) : null}
        {rows.length <= 1 ? (
          <StateView kind="empty" title={empty} />
        ) : (
          <DataTable
            className="tb-table--r58"
            columns={cols}
            rows={rows}
            rowClassName={(r) => (r.total ? "tb-row--total" : "")}
            caption={caption}
          />
        )}
      </>
    );
  }

  function withTotal<K extends VisibleReportKind>(): { rows: Row<K>[]; emptyRouteCount: number } {
    const rep = state.data!;
    const mapped: Row<K>[] = rep.rows.map((r) => ({
      ...(r as unknown as ReportRows[K]),
      id: r.key,
      label: r.label,
      route_name: r.route_name,
    }));
    const filterEmpty = groupBy === "route";
    const nonEmpty = filterEmpty ? mapped.filter((r) => rowHasData(rep.kind as VisibleReportKind, r)) : mapped;
    const emptyRouteCount = filterEmpty ? mapped.length - nonEmpty.length : 0;
    const visibleRows = filterEmpty && !showEmptyRoutes ? nonEmpty : mapped;
    return {
      rows: [
        ...visibleRows,
        { ...(rep.totals as ReportRows[K]), id: "total", label: totalLabel, total: true },
      ],
      emptyRouteCount,
    };
  }

  const renderReport = () => {
    if (rangeErr) return <AlertBanner tone="error">{rangeErr}</AlertBanner>;
    if (state.loading) return <StateView kind="loading" />;
    if (state.error) return <LoadError error={state.error} onRetry={() => void state.reload()} />;
    const rep = state.data;
    if (!rep) return <StateView kind="empty" />;

    if (rep.kind === "revenue") {
      const t = rep.totals as ReportRows["revenue"];
      const rides = t.paid_rides + t.free_rides;
      const revData = withTotal<"revenue">();
      return view<"revenue">(
        [
          { label: "Doanh thu", value: formatBigMoney(t.revenue), accent: true, main: true },
          { label: "Lượt khách", value: formatNumber(rides), sub: "Căn cứ tính trợ giá" },
          { label: "Chuyến đã chạy", value: formatNumber(t.trips) },
          {
            label: "Lượt miễn vé",
            value: rides ? `${Math.round((t.free_rides / rides) * 100)}%` : "—",
            sub: `${formatNumber(t.free_rides)} lượt`,
          },
        ],
        [
          labelColumn(260),
          { key: "paid", header: "Lượt trả tiền", width: 150, align: "right", render: (r) => fig(formatNumber(r.paid_rides)) },
          { key: "free", header: "Lượt miễn vé", width: 150, align: "right", render: (r) => fig(formatNumber(r.free_rides)) },
          { key: "rev", header: "Doanh thu", width: 214, align: "right", render: (r) => fig(formatMoney(r.revenue)) },
          { key: "trips", header: "Chuyến đã chạy", width: 176, align: "right", render: (r) => fig(formatNumber(r.trips)) },
          { key: "off", header: "Lượt mất mạng", width: 170, align: "right", render: (r) => fig(formatPercent(r.offline_ratio)) },
        ],
        revData.rows,
        "Báo cáo doanh thu",
        "Chưa có dữ liệu trong khoảng ngày này.",
        "tb-stats--revenue",
        revData.emptyRouteCount,
      );
    }

    if (rep.kind === "debt") {
      const t = rep.totals as ReportRows["debt"];
      const aging = rep.aging ?? [];
      const debtData = withTotal<"debt">();
      return (
        <>
          {view<"debt">(
            [
              { label: "Nợ phát sinh", value: formatMoney(t.incurred) },
              { label: "Đã thu lại", value: formatMoney(t.collected) },
              { label: "Còn nợ", value: formatMoney(t.outstanding), accent: true },
            ],
            [
              labelColumn(260),
              { key: "inc", header: "Phát sinh", width: 162, align: "right", render: (r) => fig(formatMoney(r.incurred)) },
              { key: "col", header: "Đã thu", width: 162, align: "right", render: (r) => fig(formatMoney(r.collected)) },
              { key: "out", header: "Còn nợ", width: 162, align: "right", render: (r) => fig(formatMoney(r.outstanding)) },
              { key: "acc", header: "Tài khoản", width: 128, align: "right", render: (r) => fig(formatNumber(r.accounts)) },
              { key: "ratio", header: "Tỷ lệ thu", width: 246, render: (r) => <CollectRate incurred={r.incurred} collected={r.collected} /> },
            ],
            debtData.rows,
            "Báo cáo nợ và thất thu",
            "Chưa có dữ liệu nợ trong khoảng ngày này.",
            "",
            debtData.emptyRouteCount,
          )}
          {aging.length > 0 ? (
            <div style={{ marginTop: 20 }}>
              <h3 style={{ margin: "0 0 8px", fontSize: 15 }}>Phân tích tuổi nợ</h3>
              <DataTable
                className="tb-table--r58"
                caption="Phân tích tuổi nợ"
                columns={[
                  { key: "label", header: "Khoảng tuổi nợ", width: 220, render: (b) => <strong>{b.label}</strong> },
                  { key: "accounts", header: "Tài khoản còn nợ", width: 180, align: "right", render: (b) => fig(formatNumber(b.accounts)) },
                  { key: "outstanding", header: "Số tiền còn nợ", width: 200, align: "right", render: (b) => fig(formatMoney(b.outstanding)) },
                ]}
                rows={aging.map((b) => ({ ...b, id: b.bucket }))}
              />
            </div>
          ) : null}
        </>
      );
    }

    const t = rep.totals as ReportRows["reconciliation"];
    const recData = withTotal<"reconciliation">();
    return view<"reconciliation">(
      [
        { label: "Ca đã nhận tiền", value: formatNumber(t.closed_shifts) },
        { label: "Phải nộp", value: formatMoney(t.expected_cash) },
        { label: "Lệch", value: formatSignedMoney(t.difference), accent: true },
        { label: "Ca lệch", value: formatNumber(t.discrepancy_shifts), accent: true },
      ],
      [
        labelColumn(260),
        { key: "closed", header: "Ca đã nhận tiền", width: 178, align: "right", render: (r) => fig(formatNumber(r.closed_shifts)) },
        { key: "exp", header: "Phải nộp", width: 196, align: "right", render: (r) => fig(formatMoney(r.expected_cash)) },
        { key: "rec", header: "Thực nhận", width: 196, align: "right", render: (r) => fig(formatMoney(r.received_cash)) },
        { key: "diff", header: "Lệch", width: 162, align: "right", render: (r) => fig(formatSignedMoney(r.difference)) },
        { key: "disc", header: "Ca lệch", width: 128, align: "right", render: (r) => fig(formatNumber(r.discrepancy_shifts)) },
      ],
      recData.rows,
      "Báo cáo đối soát tiền",
      "Chưa có ca đã nhận tiền trong khoảng ngày này.",
      "",
      recData.emptyRouteCount,
    );
  };

  return (
    <section className="tb-page" aria-labelledby="reports-title">
      <PageHeader id="reports-title" title={heading.title} subtitle={heading.subtitle}>
        <Button
          variant="secondary"
          className="tb-btn--w150"
          disabled={exporting || !!rangeErr || forbidden}
          onClick={() => void handleExport()}
        >
          {exporting ? "Đang xuất..." : "Xuất Excel"}
        </Button>
      </PageHeader>

      {exportErr ? <AlertBanner tone="error">{exportErr}</AlertBanner> : null}

      <div className="tb-filter-row">
        <div className="tb-tabs-scroll tb-tabs-scroll--wrap">
          {mode === "center" &&
          visibleTabs.some((t) => ["revenue", "reconciliation", "adherence", "offline_sync", "service_quality"].includes(t.value)) &&
          visibleTabs.some((t) => ["debt", "counter_collections", "complaints"].includes(t.value)) ? (
            <div style={{ display: "grid", gap: 8 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span className="tb-muted" style={{ fontSize: 12, fontWeight: 700, minWidth: 112 }}>Khai thác</span>
                <Tabs
                  label="Báo cáo Khai thác"
                  items={visibleTabs.filter((t) =>
                    ["revenue", "reconciliation", "adherence", "offline_sync", "service_quality"].includes(t.value),
                  )}
                  value={kind}
                  onChange={(next) => updateQuery(next, groupBy)}
                />
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span className="tb-muted" style={{ fontSize: 12, fontWeight: 700, minWidth: 112 }}>Vé và khách hàng</span>
                <Tabs
                  label="Báo cáo Vé và khách hàng"
                  items={visibleTabs.filter((t) =>
                    ["debt", "counter_collections", "complaints"].includes(t.value),
                  )}
                  value={kind}
                  onChange={(next) => updateQuery(next, groupBy)}
                />
              </div>
            </div>
          ) : (
            <Tabs
              label="Loại báo cáo"
              items={visibleTabs}
              value={kind}
              onChange={(next) => updateQuery(next, groupBy)}
            />
          )}
        </div>
        <div className="tb-date-filters">
          <label className="tb-inline-label">
            Từ ngày
            <input type="date" className="tb-input tb-input--compact" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="tb-inline-label">
            Đến ngày
            <input type="date" className="tb-input tb-input--compact" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
          </label>
          {mode !== "company" && isStandardReport ? (
            <label className="tb-inline-label">
              Nhóm theo
              <select
                className="tb-input tb-input--compact"
                value={groupBy}
                onChange={(e) => updateQuery(kind, e.target.value as "company" | "route")}
              >
                <option value="company">Đơn vị</option>
                <option value="route">Tuyến</option>
              </select>
            </label>
          ) : null}
        </div>
      </div>

      {forbidden ? (
        <StateView
          kind="error"
          title="Không có quyền"
          message="Tài khoản của bạn không có quyền xem loại báo cáo này."
        />
      ) : kind === "adherence" ? (
        adhRes.loading && !adhRes.data ? (
          <StateView kind="loading" />
        ) : adhRes.error ? (
          <StateView kind="error" message={errorText(adhRes.error, "Không tải được báo cáo đúng lịch.")} />
        ) : adhRes.data ? (
          <div>
            <StatPanel
              stats={[
                { label: "Tỷ lệ thực hiện", value: adhRes.data.total_planned > 0 ? `${adhRes.data.adherence_pct}%` : "—" },
                { label: "Đúng giờ", value: formatNumber(adhRes.data.on_time) },
                { label: "Trễ", value: formatNumber(adhRes.data.late) },
                { label: "Bỏ chuyến / Ngoài lịch", value: `${adhRes.data.missed} / ${adhRes.data.unscheduled}` },
              ]}
            />
            {adhRes.data.by_route.length === 0 ? (
              <StateView kind="empty" title="Chưa có dữ liệu lịch chạy trong khoảng ngày này." />
            ) : (
              <table className="tb-table" style={{ marginTop: 16 }}>
                <thead>
                  <tr>
                    <th>Tuyến</th>
                    <th>Kế hoạch</th>
                    <th>Đúng giờ</th>
                    <th>Trễ</th>
                    <th>Bỏ chuyến</th>
                    <th>Ngoài lịch</th>
                  </tr>
                </thead>
                <tbody>
                  {adhRes.data.by_route.map((r) => (
                    <tr key={r.route_id}>
                      <td>
                        <RoutePlate routeRef={r.ref} /> {r.name}
                      </td>
                      <td className="tb-num">{r.planned}</td>
                      <td className="tb-num">{r.on_time}</td>
                      <td className="tb-num">{r.late}</td>
                      <td className="tb-num">{r.missed}</td>
                      <td className="tb-num">{r.unscheduled}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ) : null
      ) : kind === "offline_sync" ? (
        offRes.loading && !offRes.data ? (
          <StateView kind="loading" />
        ) : offRes.error ? (
          <StateView kind="error" message={errorText(offRes.error, "Không tải được báo cáo mất mạng.")} />
        ) : offRes.data ? (
          <div>
            <StatPanel
              stats={[
                { label: "Tổng lượt", value: formatNumber(offRes.data.total_scans) },
                { label: "Lượt mất mạng", value: formatNumber(offRes.data.offline_scans) },
                { label: "Tỷ lệ mất mạng", value: `${offRes.data.offline_pct}%` },
              ]}
            />
            {offRes.data.by_device.length === 0 ? (
              <StateView kind="empty" title="Chưa có dữ liệu đồng bộ trong khoảng ngày này." />
            ) : (
              <table className="tb-table" style={{ marginTop: 16 }}>
                <thead>
                  <tr>
                    <th>Thiết bị POS</th>
                    <th>Tổng lượt</th>
                    <th>Lượt mất mạng</th>
                    <th>Trễ đồng bộ TB (giây)</th>
                  </tr>
                </thead>
                <tbody>
                  {offRes.data.by_device.map((d) => (
                    <tr key={d.device_id}>
                      <td>{d.device_name}</td>
                      <td className="tb-num">{d.total_scans}</td>
                      <td className="tb-num">{d.offline_scans}</td>
                      <td className="tb-num">{d.avg_delay_s}s</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ) : null
      ) : kind === "counter_collections" ? (
        rangeErr ? (
          <AlertBanner tone="error">{rangeErr}</AlertBanner>
        ) : ccRes.loading && !ccRes.data ? (
          <StateView kind="loading" />
        ) : ccRes.error ? (
          <LoadError error={ccRes.error} onRetry={() => void ccRes.reload()} />
        ) : ccRes.data ? (
          <CounterCollectionsView report={ccRes.data} totalLabel={totalLabel} />
        ) : null
      ) : kind === "complaints" ? (
        rangeErr ? (
          <AlertBanner tone="error">{rangeErr}</AlertBanner>
        ) : compRes.loading && !compRes.data ? (
          <StateView kind="loading" />
        ) : compRes.error ? (
          <LoadError error={compRes.error} onRetry={() => void compRes.reload()} />
        ) : compRes.data ? (
          <ComplaintsReportView report={compRes.data} />
        ) : null
      ) : kind === "service_quality" ? (
        rangeErr ? (
          <AlertBanner tone="error">{rangeErr}</AlertBanner>
        ) : sqRes.loading && !sqRes.data ? (
          <StateView kind="loading" />
        ) : sqRes.error ? (
          <LoadError error={sqRes.error} onRetry={() => void sqRes.reload()} />
        ) : sqRes.data ? (
          <ServiceQualityReportView report={sqRes.data} />
        ) : null
      ) : (
        renderReport()
      )}
    </section>
  );
}

function CounterCollectionsView({
  report,
  totalLabel,
}: {
  report: CounterCollectionsReport;
  totalLabel: string;
}) {
  const cashTopup = report.items.reduce((s, r) => s + r.cash_topup, 0);
  const cardDeposit = report.items.reduce((s, r) => s + r.card_deposit, 0);
  const cardRefund = report.items.reduce((s, r) => s + r.card_refund, 0);
  const netCollected = report.items.reduce((s, r) => s + r.net_collected, 0);

  type CounterRow = CounterCollectionsReport["items"][number] & { id: string; total?: boolean };
  const rows: CounterRow[] = [
    ...report.items.map((r) => ({ ...r, id: r.company_id })),
    {
      id: "total",
      company_id: "total",
      company_name: totalLabel,
      cash_topup: cashTopup,
      card_deposit: cardDeposit,
      card_refund: cardRefund,
      net_collected: netCollected,
      total: true,
    },
  ];

  const cols: Column<CounterRow>[] = [
    {
      key: "company",
      header: "Đơn vị vận tải",
      width: 300,
      render: (r) => <strong>{r.company_name}</strong>,
    },
    { key: "topup", header: "Nạp tiền mặt", width: 170, align: "right", render: (r) => fig(formatMoney(r.cash_topup)) },
    { key: "deposit", header: "Cọc thẻ", width: 160, align: "right", render: (r) => fig(formatMoney(r.card_deposit)) },
    { key: "refund", header: "Hoàn cọc / trả thẻ", width: 180, align: "right", render: (r) => fig(formatMoney(r.card_refund)) },
    { key: "net", header: "Thực thu ròng", width: 180, align: "right", render: (r) => fig(formatMoney(r.net_collected)) },
  ];

  return (
    <>
      <StatPanel
        stats={[
          { label: "Thực thu ròng", value: formatBigMoney(netCollected), accent: true, main: true },
          { label: "Nạp tiền mặt", value: formatMoney(cashTopup) },
          { label: "Cọc thẻ", value: formatMoney(cardDeposit) },
          { label: "Hoàn cọc / trả thẻ", value: formatMoney(cardRefund) },
        ]}
      />
      {report.items.length === 0 ? (
        <StateView kind="empty" title="Chưa có giao dịch thu hộ tại quầy trong khoảng ngày này." />
      ) : (
        <DataTable
          className="tb-table--r58"
          columns={cols}
          rows={rows}
          rowClassName={(r) => (r.total ? "tb-row--total" : "")}
          caption="Báo cáo thu hộ tại quầy"
        />
      )}
    </>
  );
}

function ComplaintsReportView({ report }: { report: ComplaintsReport }) {
  type RowItem = {
    id: string;
    label: string;
    total: number;
    open: number;
    waiting_admin: number;
    accepted: number;
    rejected: number;
    overdue: number;
    refunded_amount: number;
    totalRow?: boolean;
  };
  const rows: RowItem[] = [
    ...report.by_reason.map((r) => ({
      id: r.reason,
      label: COMPLAINT_REASON_VI[r.reason] ?? r.reason,
      total: r.total,
      open: r.open,
      waiting_admin: r.waiting_admin,
      accepted: r.accepted,
      rejected: r.rejected,
      overdue: r.overdue,
      refunded_amount: r.refunded_amount,
    })),
    {
      id: "total",
      label: "Tổng cộng",
      ...report.totals,
      totalRow: true,
    },
  ];
  const cols: Column<RowItem>[] = [
    { key: "label", header: "Lý do khiếu nại", width: 240, render: (r) => <strong>{r.label}</strong> },
    { key: "total", header: "Tổng số", width: 100, align: "right", render: (r) => fig(formatNumber(r.total)) },
    { key: "open", header: "Đang mở", width: 100, align: "right", render: (r) => fig(formatNumber(r.open)) },
    { key: "wait", header: "Chờ Admin", width: 110, align: "right", render: (r) => fig(formatNumber(r.waiting_admin)) },
    { key: "acc", header: "Chấp nhận", width: 110, align: "right", render: (r) => fig(formatNumber(r.accepted)) },
    { key: "rej", header: "Từ chối", width: 100, align: "right", render: (r) => fig(formatNumber(r.rejected)) },
    { key: "over", header: "Quá hạn", width: 100, align: "right", render: (r) => fig(formatNumber(r.overdue)) },
    { key: "ref", header: "Tiền hoàn", width: 160, align: "right", render: (r) => fig(formatMoney(r.refunded_amount)) },
  ];
  return (
    <>
      <StatPanel
        stats={[
          { label: "Tổng tiền hoàn", value: formatBigMoney(report.totals.refunded_amount), accent: true, main: true },
          { label: "Tổng khiếu nại", value: formatNumber(report.totals.total) },
          {
            label: "Tỷ lệ khiếu nại",
            value:
              report.totals.complaint_rate != null
                ? formatPercent(report.totals.complaint_rate)
                : "—",
          },
          {
            label: "Tỷ lệ chấp nhận",
            value:
              report.totals.acceptance_rate != null
                ? formatPercent(report.totals.acceptance_rate)
                : "—",
          },
          {
            label: "Tiền hoàn TB / vụ",
            value: formatMoney(report.totals.avg_refund_amount ?? 0),
          },
          { label: "Quá hạn", value: formatNumber(report.totals.overdue), accent: report.totals.overdue > 0 },
        ]}
      />
      {report.by_reason.length === 0 ? (
        <StateView kind="empty" title="Chưa có khiếu nại nào trong khoảng ngày này." />
      ) : (
        <DataTable
          className="tb-table--r58"
          columns={cols}
          rows={rows}
          rowClassName={(r) => (r.totalRow ? "tb-row--total" : "")}
          caption="Báo cáo khiếu nại và hoàn tiền"
        />
      )}
    </>
  );
}

function ServiceQualityReportView({ report }: { report: ServiceQualityReport }) {
  type RowItem = {
    id: string;
    company_name: string;
    ref: string;
    name: string;
    total_feedback: number;
    open_feedback: number;
    attitude: number;
    skipped_stop: number;
    lost_item: number;
    other: number;
    confirmed_violations: number;
    totalRow?: boolean;
  };
  const rows: RowItem[] = [
    ...report.by_route.map((r) => ({
      id: `${r.company_id}:${r.route_id}`,
      company_name: r.company_name,
      ref: r.ref,
      name: r.name,
      total_feedback: r.total_feedback,
      open_feedback: r.open_feedback,
      attitude: r.by_kind.ATTITUDE,
      skipped_stop: r.by_kind.SKIPPED_STOP,
      lost_item: r.by_kind.LOST_ITEM,
      other: r.by_kind.OTHER,
      confirmed_violations: r.confirmed_violations,
    })),
    {
      id: "total",
      company_name: "Tổng cộng",
      ref: "",
      name: "",
      total_feedback: report.totals.total_feedback,
      open_feedback: report.totals.open_feedback,
      attitude: report.totals.by_kind.ATTITUDE,
      skipped_stop: report.totals.by_kind.SKIPPED_STOP,
      lost_item: report.totals.by_kind.LOST_ITEM,
      other: report.totals.by_kind.OTHER,
      confirmed_violations: report.totals.confirmed_violations,
      totalRow: true,
    },
  ];
  const cols: Column<RowItem>[] = [
    { key: "company", header: "Đơn vị", width: 220, render: (r) => <strong>{r.company_name}</strong> },
    {
      key: "route",
      header: "Tuyến",
      width: 220,
      render: (r) =>
        r.ref ? (
          <span className="tb-route-cell">
            <RoutePlate routeRef={r.ref} />
            {r.name ? <span className="tb-route-full-name">{r.name}</span> : null}
          </span>
        ) : (
          <span className="tb-muted">{r.totalRow ? "" : "Không gắn tuyến"}</span>
        ),
    },
    { key: "fb", header: "Phản ánh", width: 100, align: "right", render: (r) => fig(formatNumber(r.total_feedback)) },
    { key: "open", header: "Chưa trả lời", width: 110, align: "right", render: (r) => fig(formatNumber(r.open_feedback)) },
    { key: "att", header: "Thái độ", width: 90, align: "right", render: (r) => fig(formatNumber(r.attitude)) },
    { key: "skip", header: "Bỏ trạm", width: 90, align: "right", render: (r) => fig(formatNumber(r.skipped_stop)) },
    { key: "lost", header: "Quên đồ", width: 90, align: "right", render: (r) => fig(formatNumber(r.lost_item)) },
    { key: "oth", header: "Khác", width: 80, align: "right", render: (r) => fig(formatNumber(r.other)) },
    { key: "viol", header: "Vi phạm", width: 100, align: "right", render: (r) => fig(formatNumber(r.confirmed_violations)) },
  ];
  return (
    <>
      <StatPanel
        stats={[
          { label: "Tổng phản ánh", value: formatNumber(report.totals.total_feedback), accent: true, main: true },
          { label: "Chưa trả lời", value: formatNumber(report.totals.open_feedback) },
          { label: "Lượt nghi vấn vi phạm", value: formatNumber(report.totals.confirmed_violations) },
        ]}
      />
      {report.by_route.length === 0 ? (
        <StateView kind="empty" title="Chưa có số liệu chất lượng phục vụ trong khoảng ngày này." />
      ) : (
        <DataTable
          className="tb-table--r58"
          columns={cols}
          rows={rows}
          rowClassName={(r) => (r.totalRow ? "tb-row--total" : "")}
          caption="Báo cáo chất lượng phục vụ"
        />
      )}
    </>
  );
}

function CollectRate({ incurred, collected }: { incurred: number; collected: number }) {
  if (incurred <= 0) return <span className="tb-muted">—</span>;
  const percent = Math.round((collected / incurred) * 100);
  return (
    <div className="tb-rate">
      <span className="tb-rate-track" aria-hidden="true">
        <span style={{ width: `${Math.min(100, percent)}%` }} />
      </span>
      <span className="tb-fig tb-fig--sm">{percent}%</span>
    </div>
  );
}

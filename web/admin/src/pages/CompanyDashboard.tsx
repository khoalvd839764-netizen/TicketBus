import React, { useCallback, useMemo, useState } from "react";
import type { Dashboard, DispatchShiftItem } from "@ticketbus/api-client";
import {
  AlertBanner,
  Badge,
  Button,
  DataTable,
  LoadError,
  RoutePlate,
  StateView,
  type Column,
} from "../components";
import { useAttention } from "../features/attention/AttentionContext";
import { useAuth } from "../features/auth/AuthContext";
import {
  formatClock,
  formatMoney,
  formatNumber,
  formatWeekdayDate,
  todayIsoLocal,
} from "../features/format";
import { useResource } from "../features/list/useResource";
import {
  computeBarGeometry,
  computeNowLinePct,
  computeTimelineWindow,
  formatTickHour,
  groupTimelineRows,
} from "../features/schedule/timeline";
import { routeRefOf } from "../features/views";

type BreakdownRow = Dashboard["breakdown"][number] & { id: string };

const MAX_ATTENTION_PREVIEW = 8;

const STATUS_TEXT: Record<string, string> = {
  OPEN: "Đang chạy",
  PUBLISHED: "Chưa mở",
  DRAFT: "Chưa gán",
  DONE: "Đã kết",
  NEEDS_REPLACEMENT: "Cần người thay",
};

const barToneClass = (status: string) =>
  status === "OPEN"
    ? "tb-tl-bar--open"
    : status === "DONE"
      ? "tb-tl-bar--done"
      : status === "NEEDS_REPLACEMENT"
        ? "tb-tl-bar--missing"
        : "tb-tl-bar--waiting";

export function CompanyDashboard({ onNavigate }: { onNavigate?: (path: string) => void }) {
  const { api } = useAuth();
  const {
    companyData: attention,
    companyError: attentionError,
    companyLoading: attentionLoading,
    reloadCompany,
  } = useAttention();
  const today = todayIsoLocal();
  const [showAllAttention, setShowAllAttention] = useState(false);
  const [showEmptyRoutes, setShowEmptyRoutes] = useState(false);
  const [seenBusyId, setSeenBusyId] = useState<string | null>(null);

  const dashRes = useResource<Dashboard>(useCallback(() => api.getDashboard(), [api]));
  const dispatchRes = useResource<{ date: string; items: DispatchShiftItem[] }>(
    useCallback(() => api.getDispatchToday({ date: today }), [api, today]),
  );

  const reloadAll = async () => {
    await Promise.all([dashRes.reload(), dispatchRes.reload(), reloadCompany()]);
  };

  const dash = dashRes.data;
  const dispatchItems = dispatchRes.data?.items ?? [];
  const plannedTrips = dispatchItems.reduce((sum, x) => sum + x.planned_trips, 0);
  const actualTrips = dispatchItems.reduce((sum, x) => sum + x.actual_trips, 0);
  const runningCount = dash?.open_shifts ?? dispatchItems.filter((x) => x.status === "OPEN").length;

  const timelineWin = useMemo(() => computeTimelineWindow(dispatchItems, today), [dispatchItems, today]);
  const timelineRows = useMemo(() => groupTimelineRows(dispatchItems).slice(0, 6), [dispatchItems]);
  const nowPct = computeNowLinePct(Date.now(), today, timelineWin);

  const attentionItems = attention?.items ?? [];
  const visibleAttention = showAllAttention
    ? attentionItems
    : attentionItems.slice(0, MAX_ATTENTION_PREVIEW);
  const hiddenCount = Math.max(0, attentionItems.length - MAX_ATTENTION_PREVIEW);

  const updatedAt = attention?.as_of ?? dash?.as_of ?? null;
  const allBreakdownRows: BreakdownRow[] = (dash?.breakdown ?? []).map((b) => ({ ...b, id: b.key }));
  const nonEmptyBreakdownRows = allBreakdownRows.filter((b) => b.rides > 0 || (b.revenue ?? 0) > 0);
  const emptyRouteCount = allBreakdownRows.length - nonEmptyBreakdownRows.length;
  const breakdownRows = showEmptyRoutes ? allBreakdownRows : nonEmptyBreakdownRows;

  const routeCols: Column<BreakdownRow>[] = [
    {
      key: "label",
      header: "Tuyến",
      width: 480,
      render: (r) => (
        <span className="tb-route-cell">
          <RoutePlate routeRef={routeRefOf(r.label)} />
          {r.route_name ? <span className="tb-route-full-name">{r.route_name}</span> : null}
        </span>
      ),
    },
    {
      key: "rides",
      header: "Lượt khách",
      width: 180,
      align: "right",
      render: (r) => <span className="tb-fig">{formatNumber(r.rides)}</span>,
    },
    {
      key: "revenue",
      header: "Doanh thu",
      width: 200,
      align: "right",
      render: (r) => <span className="tb-fig">{formatMoney(r.revenue)}</span>,
    },
  ];

  return (
    <section className="tb-page tb-dv-today" aria-labelledby="company-today-title">
      <header className="tb-dv-topbar">
        <div>
          <h1 id="company-today-title" className="tb-page-title">
            Hôm nay, {formatWeekdayDate(dash?.date ?? today)}
          </h1>
        </div>
        <div className="tb-dv-topbar-right">
          {updatedAt ? (
            <span className="tb-muted">cập nhật {formatClock(updatedAt)}</span>
          ) : null}
          <Button
            variant="secondary"
            disabled={dashRes.loading || attentionLoading}
            onClick={() => void reloadAll()}
          >
            Tải lại
          </Button>
        </div>
      </header>

      {/* 1. Cần xử lý — chỉ khối này báo lỗi nếu API company-attention lỗi */}
      <section className="tb-card tb-dv-section" aria-labelledby="dv-att-title">
        <div className="tb-dv-section-head">
          <h2 id="dv-att-title" className="tb-dv-section-title">
            Cần xử lý
          </h2>
          {attentionItems.length > 0 ? (
            <Badge tone="cho">{attentionItems.length} việc</Badge>
          ) : null}
        </div>
        {attentionError ? (
          <AlertBanner tone="error">
            Không tải được danh sách việc cần xử lý.{" "}
            <button type="button" className="tb-link-btn" onClick={() => void reloadCompany()}>
              Thử lại
            </button>
          </AlertBanner>
        ) : attentionLoading && !attention ? (
          <p className="tb-muted">Đang kiểm tra các việc đang chờ...</p>
        ) : attentionItems.length === 0 ? (
          <p className="tb-muted" style={{ margin: 0 }}>
            Không có việc nào đang chờ.
          </p>
        ) : (
          <>
            <ul className="tb-dv-att-list">
              {visibleAttention.map((item) => (
                <li
                  key={item.id}
                  className={`tb-dv-att-row${item.urgent ? " tb-dv-att-row--urgent" : ""}`}
                >
                  <span className="tb-dv-att-time">
                    {item.urgent ? (
                      <Badge tone="xau">{item.time_label}</Badge>
                    ) : (
                      <span className="tb-num tb-muted">{item.time_label}</span>
                    )}
                  </span>
                  <span className="tb-dv-att-title">{item.title}</span>
                  <span className="tb-dv-att-act">
                    {item.kind === "SHIFT_VIOLATION" && item.flag_id ? (
                      <Button
                        size="table"
                        variant="secondary"
                        disabled={seenBusyId === item.flag_id}
                        onClick={() => {
                          const fid = item.flag_id!;
                          setSeenBusyId(fid);
                          void api
                            .markReviewFlagCompanySeen(fid)
                            .then(() => reloadCompany())
                            .finally(() => setSeenBusyId(null));
                        }}
                      >
                        {seenBusyId === item.flag_id ? "Đang lưu..." : item.action_label ?? "Đã xem"}
                      </Button>
                    ) : item.waiting_other_manager || !item.action_path ? (
                      <span className="tb-muted">Chờ Quản lý khác</span>
                    ) : (
                      <Button
                        size="table"
                        variant="secondary"
                        onClick={() => onNavigate?.(item.action_path!)}
                      >
                        {item.action_label ?? "Mở"}
                      </Button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
            {hiddenCount > 0 ? (
              <div style={{ marginTop: 10 }}>
                <button
                  type="button"
                  className="tb-link-btn"
                  onClick={() => setShowAllAttention((v) => !v)}
                >
                  {showAllAttention ? "Thu gọn" : `Xem thêm (${hiddenCount} việc)`}
                </button>
              </div>
            ) : null}
          </>
        )}
      </section>

      {/* 2. Xe đang chạy (bảng giờ rút gọn, bấm mở Điều độ) */}
      <section className="tb-card tb-dv-section" aria-labelledby="dv-running-title">
        <div className="tb-dv-section-head">
          <h2 id="dv-running-title" className="tb-dv-section-title">
            Xe đang chạy
          </h2>
          <Button variant="secondary" size="table" onClick={() => onNavigate?.("/company/dispatch")}>
            Mở điều độ
          </Button>
        </div>
        {dispatchRes.loading && !dispatchRes.data ? (
          <p className="tb-muted">Đang tải bảng giờ trong ngày...</p>
        ) : dispatchRes.error ? (
          <LoadError error={dispatchRes.error} onRetry={() => void dispatchRes.reload()} />
        ) : timelineRows.length === 0 ? (
          <p className="tb-muted" style={{ margin: 0 }}>
            Chưa có ca phân công nào trong hôm nay.
          </p>
        ) : (
          <div className="tb-timeline-wrap tb-timeline-wrap--compact">
            <div className="tb-timeline" role="region" aria-label="Bảng giờ xe đang chạy rút gọn">
              <div className="tb-tl-header">
                <div className="tb-tl-row-label">Xe / Quầy</div>
                <div className="tb-tl-track tb-tl-ticks">
                  {timelineWin.ticks.map((h) => {
                    const pct = ((h - timelineWin.startHour) * 60 / timelineWin.totalMinutes) * 100;
                    return (
                      <span key={h} className="tb-tl-tick" style={{ left: `${pct}%` }}>
                        {formatTickHour(h)}
                      </span>
                    );
                  })}
                </div>
              </div>
              {timelineRows.map((row) => (
                <div key={row.key} className="tb-tl-row">
                  <div className="tb-tl-row-label tb-num">{row.label}</div>
                  <div className="tb-tl-lanes">
                    {nowPct !== null ? (
                      <span className="tb-tl-now" style={{ left: `${nowPct}%` }} aria-hidden="true" />
                    ) : null}
                    {row.lanes.map((lane, lIdx) => (
                      <div key={lIdx} className="tb-tl-track">
                        {lane.map((shift) => {
                          const geom = computeBarGeometry(shift.start_at, shift.end_at, today, timelineWin);
                          const stLabel = STATUS_TEXT[shift.status] ?? shift.status;
                          return (
                            <button
                              key={shift.id}
                              type="button"
                              className={`tb-tl-bar ${barToneClass(shift.status)}`}
                              style={{ left: `${geom.leftPct}%`, width: `${geom.widthPct}%` }}
                              onClick={() => onNavigate?.(`/company/dispatch?date=${today}&shift=${shift.id}`)}
                              aria-label={`${row.label}, ${shift.route ? `tuyến ${shift.route.ref}` : "quầy"}, ${shift.user_name ?? "chưa gán"}, ${stLabel}`}
                            >
                              <span className="tb-tl-bar-main">
                                {shift.route ? `${shift.route.ref} ` : ""}
                                {shift.status === "NEEDS_REPLACEMENT"
                                  ? "cần người thay"
                                  : shift.user_name ?? "Chưa gán"}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* 3. Số liệu trong ngày */}
      {dashRes.loading && !dash ? (
        <StateView kind="loading" />
      ) : dashRes.error ? (
        <LoadError error={dashRes.error} onRetry={() => void dashRes.reload()} />
      ) : dash ? (
        <>
          <div className="tb-kpi-strip" style={{ marginBottom: 20 }}>
            <div className="tb-card tb-kpi-mini">
              <span className="tb-muted">Doanh thu</span>
              <strong className="tb-fig" style={{ fontSize: 22 }}>
                {formatMoney(dash.revenue)}
              </strong>
            </div>
            <div className="tb-card tb-kpi-mini">
              <span className="tb-muted">Lượt khách</span>
              <strong className="tb-fig" style={{ fontSize: 22 }}>
                {formatNumber(dash.rides)}
              </strong>
            </div>
            <div className="tb-card tb-kpi-mini">
              <span className="tb-muted">Ca đang chạy</span>
              <strong className="tb-fig" style={{ fontSize: 22 }}>
                {formatNumber(runningCount)}
              </strong>
            </div>
            <div className="tb-card tb-kpi-mini">
              <span className="tb-muted">Chuyến đã chạy / kế hoạch</span>
              <strong className="tb-fig" style={{ fontSize: 22 }}>
                {formatNumber(actualTrips)} / {formatNumber(plannedTrips)}
              </strong>
            </div>
          </div>

          {/* 4. Theo tuyến */}
          <div className="tb-dv-section-head" style={{ marginBottom: 10 }}>
            <h2 className="tb-block-title" style={{ margin: 0 }}>Theo tuyến</h2>
            {emptyRouteCount > 0 ? (
              <Button
                variant="secondary"
                size="table"
                aria-expanded={showEmptyRoutes}
                onClick={() => setShowEmptyRoutes((v) => !v)}
              >
                {showEmptyRoutes
                  ? `Ẩn ${emptyRouteCount} tuyến không có số liệu`
                  : `Hiện cả ${emptyRouteCount} tuyến không có số liệu`}
              </Button>
            ) : null}
          </div>
          {allBreakdownRows.length === 0 ? (
            <StateView kind="empty" title="Chưa có dữ liệu theo tuyến trong ngày." />
          ) : breakdownRows.length === 0 ? (
            <StateView kind="empty" title="Chưa có tuyến nào phát sinh số liệu hôm nay." />
          ) : (
            <DataTable
              className="tb-table--r58"
              columns={routeCols}
              rows={breakdownRows}
              caption="Thống kê theo tuyến hôm nay"
            />
          )}
        </>
      ) : null}
    </section>
  );
}

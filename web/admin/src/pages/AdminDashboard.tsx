import React, { useCallback } from "react";
import type { Dashboard } from "@ticketbus/api-client";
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
import { CROWDING_META, walletComparePercent } from "../features/adminDashboard";
import { useAttention } from "../features/attention/AttentionContext";
import { useAuth } from "../features/auth/AuthContext";
import { errorText } from "../features/errors";
import {
  formatMoney,
  formatNumber,
  formatPercent,
  formatTime,
  formatVnDate,
  formatWeekdayDate,
  weekdayName,
} from "../features/format";
import { useResource } from "../features/list/useResource";
import { fillHours } from "../features/views";
import { HourlyRidesChart } from "./DashboardPage";

type BreakdownRow = Dashboard["breakdown"][number] & { id: string };
type TopRouteRow = NonNullable<Dashboard["top_routes"]>[number] & { id: string };

const num = (value: number) => <span className="tb-fig">{formatNumber(value)}</span>;
const money = (value: number | null) => <span className="tb-fig">{formatMoney(value)}</span>;

export function AdminDashboard({ onNavigate }: { onNavigate?: (path: string) => void }) {
  const { api } = useAuth();
  const attention = useAttention();
  const loadDashboard = useCallback(() => api.getDashboard(), [api]);
  const state = useResource(loadDashboard);

  const reloadAll = () => {
    void state.reload();
    void attention.reload();
  };

  const att = attention.data;
  const pendingAccountTotal = att ? att.pending_users + att.pending_phone_changes : null;

  const attentionBlock = (
    <section className="tb-attention" aria-labelledby="admin-att-title">
      <div className="tb-attention-head">
        <h2 id="admin-att-title" className="tb-block-title">
          Cần xử lý
        </h2>
      </div>

      {attention.error ? (
        <AlertBanner tone="error">
          <div className="tb-inline-alert-row">
            <span>{errorText(attention.error, "Không tải được danh sách việc cần xử lý.")}</span>
            <Button size="table" variant="secondary" onClick={() => void attention.reload()}>
              Thử lại
            </Button>
          </div>
        </AlertBanner>
      ) : null}

      <div className="tb-attention-grid">
        <button
          type="button"
          className={[
            "tb-att-tile",
            att && att.open_sos > 0 ? "tb-att-tile--danger" : "tb-att-tile--zero",
          ].join(" ")}
          onClick={() => onNavigate?.("/admin/sos")}
        >
          <span className="tb-att-label">Báo động SOS</span>
          <span className="tb-att-value">{att ? formatNumber(att.open_sos) : "—"}</span>
          <span className="tb-att-sub">
            {att
              ? att.open_sos > 0
                ? "Cần xử lý ngay"
                : "Không có báo động mở"
              : "Đang tải..."}
          </span>
        </button>

        <button
          type="button"
          className={[
            "tb-att-tile",
            att && att.change_requests.total > 0 ? "" : "tb-att-tile--zero",
          ]
            .filter(Boolean)
            .join(" ")}
          onClick={() => onNavigate?.("/admin/change-requests")}
        >
          <span className="tb-att-label">Chờ duyệt</span>
          <span className="tb-att-value">
            {att ? formatNumber(att.change_requests.total) : "—"}
          </span>
          <span className="tb-att-sub">
            {att
              ? att.change_requests.overdue > 0
                ? `${formatNumber(att.change_requests.overdue)} quá hạn`
                : att.change_requests.nearest_effective_from
                  ? `Gần nhất: ${formatVnDate(att.change_requests.nearest_effective_from)}`
                  : att.change_requests.total > 0
                    ? "Áp dụng ngay khi duyệt"
                    : "Không có yêu cầu chờ"
              : "Đang tải..."}
          </span>
        </button>

        <button
          type="button"
          className={[
            "tb-att-tile",
            pendingAccountTotal && pendingAccountTotal > 0 ? "" : "tb-att-tile--zero",
          ]
            .filter(Boolean)
            .join(" ")}
          onClick={() => onNavigate?.("/admin/users")}
        >
          <span className="tb-att-label">Tài khoản chờ xác nhận</span>
          <span className="tb-att-value">
            {pendingAccountTotal !== null ? formatNumber(pendingAccountTotal) : "—"}
          </span>
          <span className="tb-att-sub">
            {att
              ? `${formatNumber(att.pending_users)} tài khoản · ${formatNumber(att.pending_phone_changes)} đổi số`
              : "Đang tải..."}
          </span>
        </button>

        <button
          type="button"
          className={[
            "tb-att-tile",
            att && att.discrepancy_shifts > 0 ? "tb-att-tile--warn" : "tb-att-tile--zero",
          ].join(" ")}
          onClick={() => onNavigate?.("/admin/reports?tab=reconciliation")}
        >
          <span className="tb-att-label">Ca lệch tiền</span>
          <span className="tb-att-value">
            {att ? formatNumber(att.discrepancy_shifts) : "—"}
          </span>
          <span className="tb-att-sub">
            {att
              ? att.discrepancy_shifts > 0
                ? "Xem báo cáo đối soát"
                : "Không có ca lệch"
              : "Đang tải..."}
          </span>
        </button>

        <div
          className={[
            "tb-att-tile tb-att-tile--static",
            att && att.open_review_flags > 0 ? "" : "tb-att-tile--zero",
          ]
            .filter(Boolean)
            .join(" ")}
        >
          <span className="tb-att-label">Lượt nghi vấn</span>
          <span className="tb-att-value">
            {att ? formatNumber(att.open_review_flags) : "—"}
          </span>
          <span className="tb-att-sub">Trung tâm xử lý</span>
        </div>
      </div>
    </section>
  );

  if (state.loading && !state.data) {
    return (
      <section className="tb-page" aria-labelledby="dash-title">
        <h1 id="dash-title" className="tb-page-title">
          Tổng quan
        </h1>
        {attentionBlock}
        <StateView kind="loading" />
      </section>
    );
  }

  if (state.error && !state.data) {
    return (
      <section className="tb-page" aria-labelledby="dash-title">
        <h1 id="dash-title" className="tb-page-title">
          Tổng quan
        </h1>
        {attentionBlock}
        <LoadError error={state.error} onRetry={reloadAll} />
      </section>
    );
  }

  const data = state.data;
  if (!data) {
    return (
      <section className="tb-page" aria-labelledby="dash-title">
        <h1 id="dash-title" className="tb-page-title">
          Tổng quan
        </h1>
        {attentionBlock}
        <StateView kind="empty" />
      </section>
    );
  }

  const rows: BreakdownRow[] = data.breakdown.map((b) => ({ ...b, id: b.key }));
  const topRoutes: TopRouteRow[] = (data.top_routes ?? []).map((r) => ({ ...r, id: r.route_id }));
  const comparePct = data.compare
    ? walletComparePercent(data.compare.wallet_today, data.compare.wallet_prev_week)
    : null;
  const hours = fillHours(data.rides_by_hour);
  const weekday = weekdayName(data.date);

  const companyCols: Column<BreakdownRow>[] = [
    {
      key: "label",
      header: "Đơn vị",
      width: 210,
      render: (r) => (
        <button
          type="button"
          className="tb-row-btn"
          onClick={() => onNavigate?.("/admin/reports?tab=revenue&group=company")}
        >
          {r.label}
        </button>
      ),
    },
    { key: "rides", header: "Lượt", width: 88, align: "right", render: (r) => num(r.rides) },
    { key: "revenue", header: "Doanh thu", width: 140, align: "right", render: (r) => money(r.revenue) },
  ];

  const topRouteCols: Column<TopRouteRow>[] = [
    {
      key: "route",
      header: "Tuyến",
      width: 180,
      render: (r) => (
        <button
          type="button"
          className="tb-row-btn"
          onClick={() => onNavigate?.("/admin/reports?tab=revenue&group=route")}
        >
          <RoutePlate routeRef={r.ref} />
        </button>
      ),
    },
    { key: "rides", header: "Lượt", width: 80, align: "right", render: (r) => num(r.rides) },
    { key: "revenue", header: "Doanh thu", width: 120, align: "right", render: (r) => money(r.revenue) },
    {
      key: "crowding",
      header: "Độ đông",
      width: 140,
      align: "right",
      render: (r) => {
        const meta = CROWDING_META[r.crowding];
        return <Badge tone={meta.tone}>{meta.label}</Badge>;
      },
    },
  ];

  return (
    <section className="tb-page" aria-labelledby="dash-title">
      <div className="tb-admin-top-bar">
        <div>
          <h1 id="dash-title" className="tb-page-title">
            Tổng quan
          </h1>
          <p className="tb-muted">
            {formatWeekdayDate(data.date)} · Cập nhật lúc {formatTime(data.as_of)}
          </p>
        </div>
        <Button variant="secondary" disabled={state.loading} onClick={reloadAll}>
          {state.loading ? "Đang tải..." : "Tải lại"}
        </Button>
      </div>

      {attentionBlock}

      <div className="tb-today-grid">
        <div className="tb-glass tb-hero tb-hero--compact">
          <img src="/assets/trong-dong-chim-xanh.png" alt="" />
          <div className="tb-hero-label">Hôm nay · Doanh thu</div>
          <div className="tb-hero-main">
            <span className="tb-hero-amount">{formatMoney(data.revenue)}</span>
            {comparePct !== null ? (
              <span className="tb-hero-compare">
                {comparePct >= 0 ? "Tăng" : "Giảm"} {Math.abs(comparePct)}% (thu qua ví, cùng giờ{" "}
                {weekday} trước)
              </span>
            ) : null}
          </div>
          <p className="tb-hero-note">Chưa gồm vé lẻ của ca chưa nhận tiền</p>
          <div className="tb-hero-kpis tb-hero-kpis--two">
            <div>
              <div className="tb-kpi-label">Lượt khách</div>
              <div className="tb-kpi-value">{formatNumber(data.rides)}</div>
              <div className="tb-kpi-sub">Gồm {formatNumber(data.free_rides)} lượt miễn vé</div>
            </div>
            <div>
              <div className="tb-kpi-label">Lượt mất mạng</div>
              <div className="tb-kpi-value">{formatPercent(data.offline_ratio)}</div>
              {data.top_offline_route ? (
                <div className="tb-kpi-sub">Cao nhất: tuyến {data.top_offline_route.ref}</div>
              ) : null}
            </div>
          </div>
        </div>

        {data.debt ? (
          <div className="tb-debt-card">
            <div className="tb-debt-label">Nợ chưa thu</div>
            <div className="tb-debt-tag">Cộng dồn đến nay</div>
            <div className="tb-debt-amount">{formatMoney(data.debt.total)}</div>
            <div className="tb-debt-sub">{formatNumber(data.debt.accounts)} tài khoản</div>
          </div>
        ) : null}
      </div>

      <div className="tb-admin-chart-block">
        <HourlyRidesChart hours={hours} />
      </div>

      <div className="tb-admin-tables-grid">
        <div>
          <h2 className="tb-block-title">Theo đơn vị vận tải</h2>
          {rows.length === 0 ? (
            <StateView kind="empty" title="Chưa có dữ liệu trong ngày." />
          ) : (
            <DataTable
              className="tb-table--mini"
              base={438}
              columns={companyCols}
              rows={rows}
              caption="Thống kê theo đơn vị vận tải"
            />
          )}
        </div>
        <div>
          <h2 className="tb-block-title">5 tuyến nhiều lượt nhất</h2>
          {topRoutes.length === 0 ? (
            <StateView kind="empty" title="Chưa có lượt khách nào trên các tuyến hôm nay." />
          ) : (
            <DataTable
              className="tb-table--mini"
              base={520}
              columns={topRouteCols}
              rows={topRoutes}
              caption="5 tuyến nhiều lượt nhất hôm nay"
            />
          )}
        </div>
      </div>
    </section>
  );
}

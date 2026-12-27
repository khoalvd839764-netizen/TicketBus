import React, { useCallback, useEffect, useState } from "react";
import type {
  AdminShift,
  AwaitingCashShift,
  Resolution,
  SettledShift,
} from "@ticketbus/api-client";
import {
  AlertBanner,
  Badge,
  Button,
  ConfirmModal,
  DataTable,
  FormField,
  ListState,
  PageHeader,
  RadioCards,
  Tabs,
  type Column,
} from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { clearFlash, peekFlash } from "../features/flash";
import {
  formatClock,
  formatDayTime,
  formatMoney,
  formatNumber,
  formatSignedMoney,
  formatVnDate,
  formatWaited,
} from "../features/format";
import { PAGE_SIZE, usePagedList } from "../features/list/usePagedList";
import { useResource } from "../features/list/useResource";
import { diffHeadline, unresolvedFirst } from "../features/views";

export interface ShiftReconciliationPageProps {
  onNavigate: (path: string) => void;
}

type TabStatus = "DISCREPANCY" | "CLOSED" | "RECONCILED";

const RESOLUTIONS: Array<{ value: Resolution; title: string }> = [
  { value: "PAID_BACK", title: "Nhân viên nộp bù" },
  { value: "MISCOUNT", title: "Đếm nhầm, đã đếm lại" },
  { value: "COMPANY_BEARS", title: "Đơn vị chịu" },
];

const shiftName = (s: AdminShift) =>
  s.route ? `${s.user_name}, tuyến ${s.route.ref}` : s.user_name;

const fig = (text: string) => <span className="tb-fig">{text}</span>;

export function ShiftReconciliationPage({ onNavigate }: ShiftReconciliationPageProps) {
  const { api } = useAuth();
  const [tab, setTab] = useState<TabStatus>("DISCREPANCY");
  const [date, setDate] = useState<string>("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [actionOk, setActionOk] = useState<string | null>(() => peekFlash("/company/shifts"));

  useEffect(() => {
    clearFlash("/company/shifts");
  }, []);

  const loadCounts = useCallback(
    () => api.getAdminShiftCounts(date ? { date } : undefined),
    [api, date],
  );
  const counts = useResource(loadCounts);
  const list = usePagedList<AdminShift>(
    useCallback(
      (cursor) =>
        api.listAdminShifts({ status: tab, date: date || undefined, limit: PAGE_SIZE, cursor }),
      [api, tab, date],
    ),
  );

  const settled = tab === "DISCREPANCY" ? unresolvedFirst(list.items as SettledShift[]) : [];
  const selected = settled.find((s) => s.id === selectedId) ?? settled[0] ?? null;

  const total =
    tab === "CLOSED" ? counts.data?.awaiting_cash : counts.data?.reconciled;

  const select = (id: string) => {
    setSelectedId(id);
    setActionOk(null);
  };

  const renderTable = () => {
    if (tab === "CLOSED") {
      const rows = [...(list.items as AwaitingCashShift[])].sort(
        (a, b) => Number(b.overdue) - Number(a.overdue),
      );
      const cols: Column<AwaitingCashShift>[] = [
        { key: "shift", header: "Ca", width: 388, render: (s) => <strong>{shiftName(s)}</strong> },
        { key: "closed", header: "Kết ca lúc", width: 178, render: (s) => formatDayTime(s.closed_at) },
        { key: "wait", header: "Đã chờ", width: 168, render: (s) => formatWaited(s.closed_at) },
        {
          key: "state",
          header: "Tình trạng",
          width: 178,
          render: (s) => (
            <div className="tb-badge-group">
              <Badge tone={s.overdue ? "xau" : "cho"}>{s.overdue ? "Quá hạn" : "Chờ nộp"}</Badge>
              {s.force_closed ? <Badge tone="xau">Cưỡng bức</Badge> : null}
            </div>
          ),
        },
        {
          key: "act",
          header: "",
          width: 208,
          align: "right",
          render: (s) => (
            <Button
              size="table"
              variant="secondary"
              className="tb-btn--w170"
              onClick={() => onNavigate(`/company/shifts/${s.id}/receive-cash`)}
            >
              Nhập tiền nhận
            </Button>
          ),
        },
      ];
      return (
        <DataTable
          className="tb-table--r68"
          columns={cols}
          rows={rows}
          rowClassName={(s) => (s.overdue ? "tb-row--active" : "")}
          caption="Danh sách ca chờ nộp tiền"
        />
      );
    }

    if (tab === "RECONCILED") {
      const cols: Column<SettledShift>[] = [
        { key: "shift", header: "Ca", width: 280, render: (s) => <strong>{shiftName(s)}</strong> },
        { key: "tickets", header: "Vé lẻ", width: 110, align: "right", render: (s) => fig(formatNumber(s.ticket_count)) },
        { key: "exp", header: "Phải nộp", width: 178, align: "right", render: (s) => fig(formatMoney(s.expected_cash)) },
        { key: "rec", header: "Thực nhận", width: 178, align: "right", render: (s) => fig(formatMoney(s.received_cash)) },
        { key: "by", header: "Người nhận", width: 128, render: (s) => s.received_by_name },
        { key: "at", header: "Nhận lúc", width: 108, render: (s) => formatClock(s.received_at) },
        {
          key: "state",
          header: "Tình trạng",
          width: 138,
          render: (s) => (
            <div className="tb-badge-group">
              <Badge tone="tot">Đã khớp</Badge>
              {s.force_closed ? <Badge tone="xau">Cưỡng bức</Badge> : null}
            </div>
          ),
        },
      ];
      return (
        <DataTable
          className="tb-table--r58"
          columns={cols}
          rows={list.items as SettledShift[]}
          caption="Danh sách ca đã khớp"
        />
      );
    }

    const cols: Column<SettledShift>[] = [
      {
        key: "shift",
        header: "Ca",
        width: 244,
        render: (s) => (
          <button type="button" className="tb-row-btn" aria-pressed={selected?.id === s.id}>
            {shiftName(s)}
            {s.resolution ? <Badge tone="tot">Đã xử lý</Badge> : null}
          </button>
        ),
      },
      { key: "exp", header: "Phải nộp", width: 138, align: "right", render: (s) => fig(formatMoney(s.expected_cash)) },
      { key: "rec", header: "Thực nhận", width: 138, align: "right", render: (s) => fig(formatMoney(s.received_cash)) },
      {
        key: "diff",
        header: "Lệch",
        width: 128,
        align: "right",
        render: (s) => (
          <span
            className={`tb-fig ${s.difference < 0 ? "tb-text-danger" : s.difference > 0 ? "tb-text-warn" : ""}`}
          >
            {formatSignedMoney(s.difference)}
          </span>
        ),
      },
    ];
    return (
      <DataTable
        className="tb-table--r68"
        base={648}
        columns={cols}
        rows={settled}
        rowClassName={(s) => (selected?.id === s.id ? "tb-row--active" : "")}
        onRowClick={(s) => select(s.id)}
        caption="Danh sách ca lệch tiền"
      />
    );
  };

  const count = (value: number | undefined) => (value === undefined ? "…" : value);

  return (
    <section className="tb-page" aria-labelledby="shifts-title">
      <PageHeader
        id="shifts-title"
        title="Đối soát ca"
        subtitle={
          <span className="tb-date-sub">
            {date ? formatVnDate(date) : "Mọi ngày"}
            <input
              type="date"
              aria-label="Ngày mở ca"
              className="tb-date-mini"
              value={date}
              onChange={(e) => {
                setDate(e.target.value);
                setSelectedId(null);
              }}
            />
            {date ? (
              <button type="button" className="tb-link-btn" onClick={() => setDate("")}>
                Mọi ngày
              </button>
            ) : null}
          </span>
        }
      >
        <Tabs
          label="Trạng thái ca"
          value={tab}
          onChange={(value) => {
            setTab(value);
            setSelectedId(null);
            setActionOk(null);
          }}
          items={[
            { value: "DISCREPANCY", label: `Lệch tiền (${count(counts.data?.discrepancy)})` },
            { value: "CLOSED", label: `Chờ nộp (${count(counts.data?.awaiting_cash)})` },
            { value: "RECONCILED", label: `Đã khớp (${count(counts.data?.reconciled)})` },
          ]}
        />
        {tab === "DISCREPANCY" ? (
          <Button
            variant="danger"
            className="tb-btn--w210"
            onClick={() => onNavigate("/company/shifts/force-close")}
          >
            Đóng ca cưỡng bức
          </Button>
        ) : null}
      </PageHeader>

      {actionOk ? <AlertBanner tone="ok">{actionOk}</AlertBanner> : null}

      <div className={selected ? "tb-split-layout" : ""}>
        <div>
          <ListState
            list={{ ...list, loading: list.loading && !list.items.length }}
            emptyTitle={
              tab === "DISCREPANCY"
                ? "Không có ca lệch tiền."
                : tab === "CLOSED"
                  ? "Không có ca nào đang chờ nộp tiền."
                  : "Chưa có ca đã khớp."
            }
          >
            {renderTable()}
            {tab === "CLOSED" ? (
              <p className="tb-note">
                Chỉ nhập hộ khi quầy không có thu ngân. Nhập số đếm được trước, hệ thống mới so với
                số phải nộp.
              </p>
            ) : null}
            {tab !== "DISCREPANCY" && list.nextCursor && total !== undefined ? (
              <p className="tb-note">
                Đang hiện {list.items.length} trên {total} ca
              </p>
            ) : null}
          </ListState>
        </div>

        {selected ? (
          // key: đổi ca thì bỏ lựa chọn, lý do đang gõ dở của ca trước
          <ResolvePanel
            key={selected.id}
            shift={selected}
            onStart={() => setActionOk(null)}
            onResolved={async () => {
              setSelectedId(null);
              setActionOk(`Đã ghi nhận xử lý cho ca ${selected.slip_code}.`);
              await Promise.all([list.reload(), counts.reload()]);
            }}
          />
        ) : null}
      </div>
    </section>
  );
}

function ResolvePanel({
  shift,
  onStart,
  onResolved,
}: {
  shift: SettledShift;
  onStart: () => void;
  onResolved: () => Promise<void>;
}) {
  const { api, adminMe } = useAuth();
  const [resolution, setResolution] = useState<Resolution | "">("");
  const [reason, setReason] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const { busy, run } = useAsyncAction();
  const locked = !shift.can_resolve;
  const receivedByMe = locked && shift.received_by_name === adminMe?.session.full_name;
  const resolutionTitle = RESOLUTIONS.find((r) => r.value === resolution)?.title ?? "";

  const requestResolve = () => {
    if (!resolution) {
      setErr("Vui lòng chọn cách xử lý lệch tiền.");
      return;
    }
    if (!reason.trim()) {
      setErr("Bắt buộc nhập lý do xử lý.");
      return;
    }
    setErr(null);
    setConfirming(true);
  };

  const resolve = () => {
    if (!resolution || !reason.trim()) return;
    return run(async () => {
      setErr(null);
      onStart();
      try {
        await api.resolveAdminShift(shift.id, { resolution, reason: reason.trim() });
        setConfirming(false);
        await onResolved();
      } catch (e) {
        setConfirming(false);
        setErr(errorText(e, "Không thể ghi nhận xử lý."));
      }
    });
  };

  return (
    <aside className="tb-side-panel" aria-label="Xử lý ca lệch">
      <div className="tb-glass tb-diff">
        <div
          className={`tb-diff-amount ${shift.difference === 0 ? "tb-diff-amount--text" : ""}`}
        >
          {diffHeadline(shift)}
        </div>
        <p>
          {shift.user_name} nộp, {receivedByMe ? "bạn" : shift.received_by_name} nhận lúc{" "}
          {formatClock(shift.received_at)}
        </p>
        <p>
          {shift.ticket_count} vé lẻ
          {shift.reprint_count !== null ? `, ${shift.reprint_count} vé in lại` : ""}
          {shift.force_closed ? ", đóng cưỡng bức" : ""}
        </p>
      </div>

      {shift.resolution ? (
        <div className="tb-info-box">
          <Badge tone="tot">Đã xử lý</Badge>
          <p>{RESOLUTIONS.find((r) => r.value === shift.resolution)?.title}</p>
          <p>Người xử lý: {shift.resolved_by_name ?? "—"}</p>
          <p>Lý do: {shift.discrepancy_reason ?? "—"}</p>
        </div>
      ) : (
        <>
          <div>
            <RadioCards
              name="shift-resolution"
              legend={locked ? "Quản lý khác của đơn vị phải xử lý ca này" : "Cách xử lý"}
              value={resolution}
              onChange={setResolution}
              options={RESOLUTIONS}
              disabled={locked}
            />
            <FormField id="resolve-reason" label="Lý do, bắt buộc">
              <input
                id="resolve-reason"
                className="tb-input"
                value={reason}
                disabled={locked}
                onChange={(e) => setReason(e.target.value)}
                placeholder={locked ? undefined : "Ví dụ: Thối nhầm tiền cho khách"}
              />
            </FormField>
            {err ? <AlertBanner tone="error">{err}</AlertBanner> : null}
          </div>
          <div className="tb-bottom">
            <Button
              size="lg"
              fullWidth
              disabled={locked || busy || !resolution || !reason.trim()}
              onClick={requestResolve}
            >
              {locked ? "Chờ Quản lý khác xử lý" : busy ? "Đang lưu..." : "Ghi nhận và đóng"}
            </Button>
          </div>
          <ConfirmModal
            open={confirming}
            title="Xác nhận ghi nhận xử lý lệch tiền?"
            description={`Ca ${shift.slip_code} (${shift.user_name}, ${diffHeadline(shift)}): ${resolutionTitle}. Lý do: ${reason.trim()}.`}
            confirmLabel="Xác nhận ghi nhận"
            busy={busy}
            onCancel={() => setConfirming(false)}
            onConfirm={() => void resolve()}
          />
        </>
      )}
    </aside>
  );
}

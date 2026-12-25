import React, { useCallback, useState } from "react";
import type { AwaitingCashShift, SettledShift } from "@ticketbus/api-client";
import {
  AlertBanner,
  Button,
  DataTable,
  FormField,
  LoadError,
  PageHeader,
  StateView,
} from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import {
  formatDayAt,
  formatMoney,
  formatSignedMoney,
  parseMoneyInput,
  groupDigits,
} from "../features/format";
import { findInPages } from "../features/list/pagedList";
import { useResource } from "../features/list/useResource";
import { diffHeadline } from "../features/views";

export interface ReceiveCashPageProps {
  shiftId: string;
  onNavigate: (path: string) => void;
}

const subtitleOf = (s: AwaitingCashShift | SettledShift) =>
  `${s.route ? `Tuyến ${s.route.ref}, kết ca ` : "Kết ca "}${formatDayAt(s.closed_at)}`;

const payerRole = (s: AwaitingCashShift) =>
  s.role === "CASHIER"
    ? "thu ngân"
    : s.duty === "DRIVER"
      ? "tài xế"
      : s.duty === "ATTENDANT"
        ? "tiếp viên"
        : "nhân viên xe";

function InfoTable({ rows, caption }: { rows: Array<[string, string]>; caption: string }) {
  return (
    <DataTable
      className="tb-table--kv"
      caption={caption}
      rows={rows.map(([name, value]) => ({ id: name, name, value }))}
      columns={[
        { key: "name", header: "Mục", width: 652, render: (r) => r.name },
        { key: "value", header: "Nội dung", width: 468, render: (r) => <strong>{r.value}</strong> },
      ]}
    />
  );
}

export function ReceiveCashPage({ shiftId, onNavigate }: ReceiveCashPageProps) {
  const { api, adminMe } = useAuth();
  const load = useCallback(
    () =>
      findInPages(
        (cursor) => api.listAdminShifts({ status: "CLOSED", limit: 100, cursor }),
        (s) => s.id === shiftId,
      ) as Promise<AwaitingCashShift | null>,
    [api, shiftId],
  );
  const state = useResource(load);

  const [cashText, setCashText] = useState("");
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<SettledShift | null>(null);
  const { busy, run } = useAsyncAction();

  if (result) {
    return (
      <section className="tb-page" aria-labelledby="rec-done-title">
        <PageHeader
          id="rec-done-title"
          title={`Đã nhận tiền từ ${result.user_name}`}
          subtitle={subtitleOf(result)}
        />

        <div className="tb-glass tb-diff tb-diff--wide">
          <div className="tb-diff-amount">{diffHeadline(result)}</div>
          {result.status === "DISCREPANCY" ? (
            <>
              <p>Đã chuyển cho Quản lý khác của đơn vị xử lý</p>
              <p>Bạn nhận tiền nên không tự xử lý ca này</p>
            </>
          ) : (
            <p>Ca đã đối soát hoàn tất</p>
          )}
        </div>

        <InfoTable
          caption="Kết quả nhận tiền"
          rows={[
            ["Số phải nộp", formatMoney(result.expected_cash)],
            ["Bạn đếm được", formatMoney(result.received_cash)],
            ["Lệch", formatSignedMoney(result.difference)],
          ]}
        />

        <div className="tb-bottom tb-action-end">
          <Button size="lg" variant="secondary" className="tb-btn--w180" onClick={() => window.print()}>
            In giấy nhận
          </Button>
          <Button size="lg" className="tb-btn--w180" onClick={() => onNavigate("/company/shifts")}>
            Nhận ca khác
          </Button>
        </div>
      </section>
    );
  }

  if (state.loading) return <StateView kind="loading" />;
  if (state.error) return <LoadError error={state.error} onRetry={() => void state.reload()} />;
  const shift = state.data;
  if (!shift) {
    return (
      <section className="tb-page" aria-labelledby="rec-missing-title">
        <PageHeader id="rec-missing-title" title="Không tìm thấy ca chờ nộp tiền" />
        <AlertBanner tone="warn">
          Ca này có thể đã được nhận tiền trước đó hoặc không thuộc đơn vị của bạn.
        </AlertBanner>
        <div className="tb-action-bar">
          <Button onClick={() => onNavigate("/company/shifts")}>Quay lại đối soát ca</Button>
        </div>
      </section>
    );
  }

  const cash = parseMoneyInput(cashText);
  const cashErr =
    cashText.trim() && cash === null
      ? "Chỉ nhập số tiền, ví dụ 100000 hoặc 100.000, tối đa 1.000.000.000đ."
      : null;

  const submit = () => {
    if (cash === null) return;
    return run(async () => {
      setErr(null);
      try {
        setResult(
          await api.receiveAdminShiftCash(shift.id, {
            received_cash: cash,
            note: note.trim() || undefined,
          }),
        );
      } catch (e) {
        setErr(errorText(e, "Không thể ghi nhận tiền mặt."));
      }
    });
  };

  return (
    <section className="tb-page" aria-labelledby="rec-title">
      <PageHeader
        id="rec-title"
        title={`Nhận tiền ca của ${shift.user_name}`}
        subtitle={subtitleOf(shift)}
      />

      <InfoTable
        caption="Thông tin ca"
        rows={[
          ["Mã phiếu kết ca", shift.slip_code],
          ["Người nộp", `${shift.user_name}, ${payerRole(shift)}`],
          [
            "Người nhận",
            `${adminMe?.session.full_name || adminMe?.session.phone_masked}, Quản lý đơn vị`,
          ],
        ]}
      />

      <div className="tb-form-row tb-form-row--cash">
        <FormField id="cash-counted" label="Tiền đếm được" error={cashErr}>
          <input
            id="cash-counted"
            type="text"
            inputMode="numeric"
            autoComplete="off"
            className="tb-input"
            aria-invalid={!!cashErr}
            aria-describedby={cashErr ? "cash-counted-error" : undefined}
            value={cashText}
            onChange={(e) => setCashText(groupDigits(e.target.value))}
            onBlur={() => {
              if (cash !== null) setCashText(formatMoney(cash));
            }}
            placeholder="Ví dụ: 100.000đ"
          />
        </FormField>
        <FormField id="cash-note" label="Ghi chú">
          <input
            id="cash-note"
            type="text"
            className="tb-input"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Không có"
          />
        </FormField>
      </div>

      <AlertBanner tone="warn">
        Đếm xong mới nhập. Xác nhận rồi thì không sửa được, sau đó hệ thống mới hiện số phải nộp.
      </AlertBanner>

      {err ? <AlertBanner tone="error">{err}</AlertBanner> : null}

      <div className="tb-bottom tb-action-end">
        <Button
          size="lg"
          variant="secondary"
          className="tb-btn--w140"
          onClick={() => onNavigate("/company/shifts")}
        >
          Hủy
        </Button>
        <Button
          size="lg"
          className="tb-btn--w230"
          disabled={busy || cash === null}
          onClick={() => void submit()}
        >
          {busy ? "Đang xác nhận..." : cash !== null ? `Xác nhận ${formatMoney(cash)}` : "Xác nhận"}
        </Button>
      </div>
    </section>
  );
}

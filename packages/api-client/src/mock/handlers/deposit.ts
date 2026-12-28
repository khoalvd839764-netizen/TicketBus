import type { BankDeposit, CreateBankDepositRequest, DepositableShift } from "../../types";
import { created, fail, notFound, type Endpoint } from "../core";

const COMPANY = ["MANAGER:COMPANY"];
const deposits: BankDeposit[] = [];
let waiting: DepositableShift[] = [
  { shift_id: "dep-shift-1", role: "CASHIER", slip_code: "CQ-0001", staff_name: "Thu ngân SaigonBus", opened_at: new Date(Date.now() - 86400_000).toISOString(), amount: 450_000 },
];

export const depositEndpoints: Endpoint[] = [
  { method: "GET", pattern: "/api/v1/admin/bank-deposits", roles: COMPANY, handle: () => ({ items: deposits, next_cursor: null }) },
  { method: "GET", pattern: "/api/v1/admin/bank-deposits/eligible-shifts", roles: COMPANY, handle: () => ({ items: waiting }) },
  {
    method: "POST",
    pattern: "/api/v1/admin/bank-deposits",
    roles: COMPANY,
    handle: ({ body, auth }) => {
      const b = body as unknown as CreateBankDepositRequest;
      const shifts = waiting.filter((s) => b.shift_ids.includes(s.shift_id));
      if (shifts.length !== b.shift_ids.length) fail(409, "SHIFT_NOT_DEPOSITABLE", "Có ca không nộp được.");
      const expected = shifts.reduce((sum, s) => sum + s.amount, 0);
      if (b.amount !== expected && !b.note) fail(422, "REASON_REQUIRED", "Số nộp khác tổng tiền các ca thì phải ghi rõ lý do.");
      const row: BankDeposit = {
        id: `dep-${deposits.length + 1}`,
        amount: b.amount,
        expected_amount: expected,
        deposited_on: b.deposited_on,
        note: b.note ?? null,
        recorded_by: auth.user.id,
        recorded_by_name: auth.user.full_name,
        voided: null,
        created_at: new Date().toISOString(),
        shifts,
      };
      waiting = waiting.filter((s) => !b.shift_ids.includes(s.shift_id));
      deposits.unshift(row);
      return created(row);
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/bank-deposits/{id}/void",
    roles: COMPANY,
    handle: ({ params, body, auth }) => {
      const row = deposits.find((d) => d.id === params.id) ?? notFound("Phiếu nộp");
      if (row.recorded_by === auth.user.id) fail(403, "SELF_APPROVAL_FORBIDDEN", "Người hủy phải khác người ghi.");
      if (row.voided) fail(409, "ALREADY_VOIDED", "Phiếu này đã được hủy.");
      row.voided = { at: new Date().toISOString(), by_name: auth.user.full_name, reason: String(body.reason) };
      waiting = [...waiting, ...row.shifts];
      return row;
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/bank-deposits/{id}/proof",
    roles: COMPANY,
    handle: ({ params }) => (deposits.some((d) => d.id === params.id) ? {} : notFound("Chứng từ")),
  },
];

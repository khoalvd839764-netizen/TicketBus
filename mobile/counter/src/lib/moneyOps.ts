/**
 * MỘT chỗ xử lý mọi thao tác tiền ở quầy: lưu khóa + nội dung xuống máy TRƯỚC khi gửi,
 * không rõ kết quả thì giữ nguyên, gửi lại cùng khóa và cùng nội dung.
 */
import {
  ApiError,
  type CounterCardReturnResponse,
  type CounterCashTopupResponse,
  type CounterIssueCardResponse,
  type CounterReceiveCashResponse,
  type CounterReissueCardResponse,
  type CounterReplaceCardResponse,
} from "@ticketbus/api-client";
import { formatVnd, IdempotencyTracker } from "./counterLogic";

/** Không có chỗ nào chứa mã OTP hay chuỗi CCCD: chỉ có mã yêu cầu OTP (challenge id). */
export type MoneyOp =
  | { kind: "TOPUP"; body: { user_id: string; card_uid?: string; otp_challenge_id?: string; amount: number } }
  | {
      kind: "ISSUE";
      body: { phone: string; otp_challenge_id: string; card_uid: string; initial_topup: number; managed_by_phone?: string };
    }
  | { kind: "REISSUE"; cardId: string; body: { new_card_uid: string; otp_challenge_id: string } }
  | { kind: "REPLACE"; cardId: string; body: { new_card_uid: string; otp_challenge_id: string; reason: string } }
  | {
      kind: "RETURN";
      cardId: string;
      body: {
        customer_consent: boolean;
        card_damaged: boolean;
        expected_total_paid_out: number;
        expected_kept_in_wallet: number;
      };
    }
  | { kind: "RECEIVE"; shiftId: string; body: { received_cash: number } };

export type MoneyResults = {
  TOPUP: CounterCashTopupResponse;
  ISSUE: CounterIssueCardResponse;
  REISSUE: CounterReissueCardResponse;
  REPLACE: CounterReplaceCardResponse;
  RETURN: CounterCardReturnResponse;
  RECEIVE: CounterReceiveCashResponse;
};
export type MoneyResult = MoneyResults[MoneyOp["kind"]];

export interface PendingRecord {
  key: string;
  userId: string;
  /** Tên thao tác hiện cho thu ngân, vd "Nạp 50.000đ cho N. Văn E". */
  title: string;
  op: MoneyOp;
  createdAt: string;
}

export interface PendingStore {
  load(userId: string): Promise<PendingRecord | null>;
  save(record: PendingRecord): Promise<void>;
  remove(userId: string): Promise<void>;
}

export type MoneyOutcome<R = MoneyResult> =
  | { status: "done"; result: R }
  | { status: "failed"; error: unknown }
  | { status: "unknown"; error: unknown };

export class PendingOpError extends Error {
  constructor() {
    super("Còn một giao dịch chưa rõ kết quả. Hỏi lại server trước khi làm việc khác.");
  }
}

/**
 * Lỗi do phiên hoặc máy chặn trước khi tới phần chống trùng: không cho biết lần gửi trước ra sao.
 * SHIFT_NOT_OPEN không nằm đây: server tìm kết quả cũ trước khi đòi ca, nên mã này là chắc chắn chưa ghi.
 */
const GUARD_CODES = new Set(["DEVICE_REVOKED", "DEVICE_SUSPENDED", "DEVICE_NOT_ACTIVE", "FORBIDDEN"]);

/** true: server chắc chắn chưa ghi thao tác này, bỏ khóa được. */
export function isDefinitiveError(err: unknown, wasUncertain: boolean): boolean {
  if (!(err instanceof ApiError)) return false;
  const { status, code } = err.problem;
  if (status < 400 || status >= 500 || status === 408 || status === 429) return false;
  if (wasUncertain && (status === 401 || GUARD_CODES.has(code ?? ""))) return false;
  return true;
}

export class MoneyOpRunner {
  private record: PendingRecord | null = null;
  private uncertain = false;
  private sending = false;
  private readonly keys: IdempotencyTracker;

  constructor(
    private readonly store: PendingStore,
    private readonly send: (record: PendingRecord) => Promise<MoneyResult>,
    makeKey?: () => string,
  ) {
    this.keys = new IdempotencyTracker(makeKey);
  }

  current(): PendingRecord | null {
    return this.record;
  }

  /** Mở lại app hoặc đăng nhập lại: thao tác còn trên máy là thao tác chưa rõ kết quả. */
  async restore(userId: string): Promise<PendingRecord | null> {
    if (this.sending) return this.record;
    this.record = await this.store.load(userId);
    this.uncertain = this.record !== null;
    return this.record;
  }

  /** Quên trong bộ nhớ (đăng xuất, hết phiên); bản lưu trên máy giữ nguyên. */
  reset(): void {
    this.record = null;
    this.uncertain = false;
    this.keys.clear();
  }

  async run<K extends MoneyOp["kind"]>(
    userId: string,
    title: string,
    op: Extract<MoneyOp, { kind: K }>,
  ): Promise<MoneyOutcome<MoneyResults[K]>> {
    if (this.sending || this.record || (await this.restore(userId))) throw new PendingOpError();
    this.sending = true;
    try {
      const record: PendingRecord = {
        key: this.keys.getOrCreate(JSON.stringify(op)),
        userId,
        title,
        op,
        createdAt: new Date().toISOString(),
      };
      await this.store.save(record); // không lưu được thì không gửi
      this.record = record;
    } catch (error) {
      this.sending = false;
      return { status: "failed", error };
    }
    return (await this.attempt()) as MoneyOutcome<MoneyResults[K]>;
  }

  async retry(): Promise<MoneyOutcome> {
    if (this.sending || !this.record) throw new PendingOpError();
    this.sending = true;
    return this.attempt();
  }

  private async attempt(): Promise<MoneyOutcome> {
    const record = this.record as PendingRecord;
    try {
      const result = await this.send(record);
      await this.finish(record);
      return { status: "done", result };
    } catch (error) {
      if (isDefinitiveError(error, this.uncertain)) {
        await this.finish(record);
        return { status: "failed", error };
      }
      this.uncertain = true;
      return { status: "unknown", error };
    } finally {
      this.sending = false;
    }
  }

  private async finish(record: PendingRecord): Promise<void> {
    this.record = null;
    this.uncertain = false;
    this.keys.clear();
    // Xóa hỏng thì lần mở sau hỏi lại cùng khóa, server trả đúng kết quả cũ
    await this.store.remove(record.userId).catch(() => undefined);
  }
}

/** Dặn thu ngân làm gì khi chưa rõ kết quả. */
export const UNKNOWN_HINTS: Record<MoneyOp["kind"], string> = {
  TOPUP: "Giữ tiền của khách, chưa thu lại lần nữa.",
  ISSUE: "Giữ tiền và thẻ mới, chưa giao thẻ cho khách.",
  REISSUE: "Giữ tiền và thẻ mới, chưa giao thẻ cho khách.",
  REPLACE: "Giữ lại cả thẻ cũ và thẻ mới.",
  RETURN: "Chưa chi tiền cho khách tới khi có kết quả.",
  RECEIVE: "Để riêng số tiền đã đếm, chưa trộn vào quỹ.",
};

export interface ResultSummary {
  title: string;
  lines: string[];
}

export function diffHeadline(difference: number): string {
  if (difference === 0) return "Khớp";
  return difference < 0 ? `Thiếu ${formatVnd(-difference)}` : `Thừa ${formatVnd(difference)}`;
}

/** Số cần thu/chi lấy nguyên từ phản hồi server, lần đầu hay lần gửi lại đều như nhau. */
export function describeResult(kind: MoneyOp["kind"], result: MoneyResult): ResultSummary {
  switch (kind) {
    case "TOPUP": {
      const r = result as CounterCashTopupResponse;
      return {
        title: `Đã nạp ${formatVnd(r.amount)}`,
        lines: [
          ...(r.debt_repaid ? [`Đã trừ nợ ${formatVnd(r.debt_repaid)}`] : []),
          ...(r.balance !== undefined ? [`Số dư mới ${formatVnd(r.balance)}`] : []),
        ],
      };
    }
    case "ISSUE": {
      const r = result as CounterIssueCardResponse;
      return {
        title: `Đã làm thẻ ${r.card_uid}`,
        lines: [
          ...(r.total_collected !== undefined ? [`Thu của khách ${formatVnd(r.total_collected)}`] : []),
          `Tiền cọc ${formatVnd(r.deposit_amount)}`,
          `Nạp ban đầu ${formatVnd(r.initial_topup ?? 0)}`,
        ],
      };
    }
    case "REISSUE": {
      const r = result as CounterReissueCardResponse;
      return { title: `Đã làm lại thẻ ${r.new_card_uid}`, lines: [`Thu tiền cọc ${formatVnd(r.deposit_amount)}`] };
    }
    case "REPLACE": {
      const r = result as CounterReplaceCardResponse;
      return {
        title: `Đã đổi sang thẻ ${r.new_card_uid}`,
        lines: [`Miễn phí, chuyển cọc ${formatVnd(r.deposit_amount)}, không thu chi tiền mặt`],
      };
    }
    case "RETURN": {
      const r = result as CounterCardReturnResponse;
      return {
        title: `Chi cho khách ${formatVnd(r.total_paid_out)}`,
        lines: [
          ...(r.deposit_refunded !== undefined ? [`Hoàn cọc ${formatVnd(r.deposit_refunded)}`] : []),
          ...(r.balance_refunded !== undefined ? [`Hoàn số dư ${formatVnd(r.balance_refunded)}`] : []),
          ...(r.kept_in_wallet ? [`Giữ lại trong ví ${formatVnd(r.kept_in_wallet)}`] : []),
        ],
      };
    }
    case "RECEIVE": {
      const r = result as CounterReceiveCashResponse;
      return {
        title: diffHeadline(r.difference),
        lines: [`Số phải nộp ${formatVnd(r.expected_cash)}`, `Bạn đếm được ${formatVnd(r.received_cash)}`],
      };
    }
  }
}

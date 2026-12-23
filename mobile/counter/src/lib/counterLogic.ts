import type { CounterLookupReason } from "@ticketbus/api-client";

export const LOOKUP_REASON_LABELS: Record<CounterLookupReason, string> = {
  TOPUP: "Nạp tiền",
  CARD_ISSUE_REPLACE: "Làm / đổi thẻ",
  REPORT_LOST: "Báo mất thẻ",
  CARD_RETURN: "Trả thẻ",
  CONCESSION: "Hồ sơ ưu đãi",
  COMPLAINT: "Khiếu nại",
};

export interface CardReturnCalcInput {
  depositAmount: number;
  walletBalance: number;
  debtBalance: number;
  cardDamaged: boolean;
  shiftCash: number;
  refundLimit: number;
}

export interface CardReturnCalcResult {
  allowed: boolean;
  blockedReason: string | null;
  depositRefunded: number;
  balanceRefunded: number;
  totalPaidOut: number;
  keptInWallet: number;
}

/** Tính số tiền chi trả khi trả thẻ: ưu tiên cọc trước, không vượt hạn mức và quỹ ca. */
export function calculateCardReturnPayout(input: CardReturnCalcInput): CardReturnCalcResult {
  const deposit = input.cardDamaged ? 0 : Math.max(0, input.depositAmount);
  if (deposit > 0 && input.shiftCash < deposit) {
    return {
      allowed: false,
      blockedReason: "Quỹ ca không đủ hoàn tiền cọc thẻ; chưa nhận lại thẻ.",
      depositRefunded: 0,
      balanceRefunded: 0,
      totalPaidOut: 0,
      keptInWallet: Math.max(0, input.walletBalance - input.debtBalance),
    };
  }
  const refundableTotal = Math.max(0, deposit + input.walletBalance - input.debtBalance);
  const payout = Math.min(refundableTotal, Math.max(0, input.refundLimit), Math.max(0, input.shiftCash));
  const depositRefunded = Math.min(deposit, payout);
  const balanceRefunded = Math.max(0, payout - depositRefunded);
  const keptInWallet = Math.max(0, input.walletBalance - input.debtBalance - balanceRefunded);
  return {
    allowed: true,
    blockedReason: null,
    depositRefunded,
    balanceRefunded,
    totalPaidOut: payout,
    keptInWallet,
  };
}

/** Mọi thao tác dính tới tiền đều khóa khi mất mạng. */
export function isMoneyActionEnabled(online: boolean, hasOpenShift: boolean): boolean {
  return online && hasOpenShift;
}

export function formatVnd(amount: number): string {
  return `${Math.round(amount).toLocaleString("vi-VN")}đ`;
}

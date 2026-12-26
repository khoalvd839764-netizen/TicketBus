import type { PassengerTrip, ScanMethod, WalletTransaction } from "@ticketbus/api-client";
import { formatMoney } from "../features/home/money";
import { timeOf } from "./time";

export type Tone = "normal" | "good" | "bad" | "wait" | "muted";
export type TxIcon = "plus" | "money" | "bus" | "redo" | "price" | "doc" | "check";

const TX: Record<string, { title: string; icon: TxIcon }> = {
  TOPUP: { title: "Nạp tiền", icon: "plus" },
  CASH_TOPUP: { title: "Nạp tiền mặt", icon: "money" },
  FARE: { title: "Trừ lượt", icon: "bus" },
  FARE_ADJUST_REFUND: { title: "Hoàn khi xuống sớm", icon: "redo" },
  FARE_ADJUST_CHARGE: { title: "Thu thêm", icon: "price" },
  DEBT: { title: "Ghi nợ", icon: "doc" },
  DEBT_REPAY: { title: "Trả nợ", icon: "check" },
};

export const gatewayName = (g: string) => (g === "MOMO" ? "MoMo" : g === "VNPAY" ? "VNPay" : g === "VIETQR" ? "Chuyển khoản VietQR" : g);

export function describeTx(tx: WalletTransaction) {
  const meta = TX[tx.type] ?? { title: "Giao dịch khác", icon: "money" as TxIcon };
  const time = timeOf(tx.created_at);
  let note = time;
  if (tx.type === "DEBT_REPAY") note = `Tự trừ khi nạp, ${time}`;
  else if (tx.scan) {
    const shortRef = tx.scan.id ? ` #${tx.scan.id.slice(0, 8)}` : "";
    const routeLabel = tx.scan.route?.ref ? `Tuyến ${tx.scan.route.ref}` : "Chuyến đi";
    note = `${routeLabel}${shortRef}, ${timeOf(tx.scan.scanned_at)}${tx.type === "DEBT" ? ", xe mất mạng" : ""}`;
  } else if (tx.gateway) note = `${gatewayName(tx.gateway)}, ${time}`;

  const balanceAfter =
    typeof tx.balance_after === "number" ? `Số dư sau: ${formatMoney(tx.balance_after)}` : null;

  // DEBT là số nợ phát sinh, không trừ số dư nên không ghi dấu trừ
  const amount = tx.type === "DEBT" ? formatMoney(Math.abs(tx.amount)) : `${tx.amount > 0 ? "+" : ""}${formatMoney(tx.amount)}`;
  const tone: Tone = tx.type === "DEBT" ? "bad" : tx.amount > 0 ? "good" : "normal";
  return { title: meta.title, icon: meta.icon, note, balanceAfter, amount, tone };
}

const FREE_REASONS: Record<string, string> = {
  TRANSFER: " do chuyển tuyến",
  AGE_FREE: " theo độ tuổi",
  PASS: " theo vé tháng",
};

export function describeTrip(trip: PassengerTrip) {
  const title = trip.board_stop?.name ? `Lên tại ${trip.board_stop.name}` : trip.route.name || `Tuyến ${trip.route.ref}`;
  const amount = trip.status === "PENDING" || trip.fare_charged == null ? "Chờ tính" : formatMoney(trip.fare_charged);
  let note: string | null = null;
  let tone: Tone = "muted";
  if (trip.status === "PENDING") {
    note = "Xe mất mạng, đang chờ tính";
    tone = "wait";
  } else if (trip.status === "DEBT") {
    note = "Ghi nợ, chưa trả";
    tone = "bad";
  } else if (trip.status === "DEBT_PAID") {
    note = "Ghi nợ, đã trả";
  } else if (trip.status === "FREE") {
    note = `Miễn phí${FREE_REASONS[trip.fare_rule_applied ?? ""] ?? ""}`;
    tone = "good";
  }
  return { title, amount, note, tone };
}

const METHODS: Partial<Record<ScanMethod, string>> = {
  QR: "bằng QR",
  NFC: "bằng thẻ NFC",
  CCCD: "bằng CCCD",
  CASH: "trả tiền mặt",
};

export const methodLabel = (m: ScanMethod) => METHODS[m] ?? "";

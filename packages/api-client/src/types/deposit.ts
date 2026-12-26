/** Nộp tiền ca vào ngân hàng: docs/04-functions/shift-reconciliation.md. */
export interface DepositableShift {
  shift_id: string;
  role: "CREW" | "CASHIER";
  slip_code: string | null;
  staff_name: string | null;
  opened_at: string;
  amount: number;
}

export interface BankDeposit {
  id: string;
  amount: number;
  /** Tổng tiền các ca lúc ghi. */
  expected_amount: number;
  deposited_on: string;
  note: string | null;
  recorded_by: string;
  recorded_by_name: string | null;
  /** Phiếu đã hủy thì không còn hiệu lực, các ca được ghi lại ở phiếu khác. */
  voided: { at: string; by_name: string | null; reason: string } | null;
  created_at: string;
  shifts: DepositableShift[];
}

export interface CreateBankDepositRequest {
  amount: number;
  deposited_on: string;
  shift_ids: string[];
  /** Ảnh JPEG hoặc PNG, base64. */
  proof_base64: string;
  note?: string;
}

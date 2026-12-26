/**
 * Một ý định nạp = (số tiền, cổng, nạp hộ thẻ nào). Giữ nguyên Idempotency-Key cho tới khi lệnh được tạo xong,
 * kể cả khi người dùng đổi qua số khác rồi quay lại, để gửi lại không sinh lệnh trùng.
 */
export function createIntentKeys(makeKey: () => string) {
  const keys = new Map<string, string>();
  const id = (amount: number, gateway: string, cardId = "") => `${cardId}|${amount}|${gateway}`;
  return {
    keyFor(amount: number, gateway: string, cardId?: string): string {
      const existing = keys.get(id(amount, gateway, cardId));
      if (existing) return existing;
      const created = makeKey();
      keys.set(id(amount, gateway, cardId), created);
      return created;
    },
    done(amount: number, gateway: string, cardId?: string) {
      keys.delete(id(amount, gateway, cardId));
    },
    clear() {
      keys.clear();
    },
  };
}

export type IntentKeys = ReturnType<typeof createIntentKeys>;

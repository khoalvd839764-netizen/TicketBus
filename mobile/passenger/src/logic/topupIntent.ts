/**
 * Một ý định nạp = (số tiền, cổng). Giữ nguyên Idempotency-Key cho tới khi lệnh được tạo xong,
 * kể cả khi người dùng đổi qua số khác rồi quay lại, để gửi lại không sinh lệnh trùng.
 */
export function createIntentKeys(makeKey: () => string) {
  const keys = new Map<string, string>();
  const id = (amount: number, gateway: string) => `${amount}|${gateway}`;
  return {
    keyFor(amount: number, gateway: string): string {
      const existing = keys.get(id(amount, gateway));
      if (existing) return existing;
      const created = makeKey();
      keys.set(id(amount, gateway), created);
      return created;
    },
    done(amount: number, gateway: string) {
      keys.delete(id(amount, gateway));
    },
    clear() {
      keys.clear();
    },
  };
}

export type IntentKeys = ReturnType<typeof createIntentKeys>;

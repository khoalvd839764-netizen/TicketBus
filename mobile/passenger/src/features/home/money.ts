/** 48000 → "48.000đ". Tiền luôn là số nguyên đồng. */
export function formatMoney(amount: number): string {
  const digits = Math.abs(amount).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${amount < 0 ? "−" : ""}${digits}đ`;
}

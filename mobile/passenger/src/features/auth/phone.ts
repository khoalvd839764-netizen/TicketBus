export function normalizePhone(value: string): string {
  return value.replace(/[\s.-]/g, "").replace(/^\+84/, "0");
}

export function isValidPhone(value: string): boolean {
  return /^0\d{9}$/.test(normalizePhone(value));
}

/** "0910000001" → "0910 000 001". */
export function formatPhone(phone: string): string {
  return phone.replace(/^(\d{4})(\d{3})(\d{3})$/, "$1 $2 $3");
}

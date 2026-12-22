export function normalizePhone(value: string): string {
  return value.replace(/[\s.-]/g, "").replace(/^\+84/, "0");
}

export function isValidPhone(value: string): boolean {
  return /^0\d{9}$/.test(normalizePhone(value));
}

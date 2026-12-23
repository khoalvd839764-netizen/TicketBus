import type { CircuitBreaker } from "./circuitBreaker";

/** Một lượt health check; trả true nếu đủ nhanh. */
export async function checkHealth(breaker: CircuitBreaker, health: () => Promise<unknown>): Promise<boolean> {
  const t0 = Date.now();
  try {
    await health();
  } catch {
    breaker.recordHealthCheck(false, Date.now() - t0);
    return false;
  }
  breaker.recordHealthCheck(true, Date.now() - t0);
  return true;
}

/** Vừa có mạng lại: kiểm ngay, không chờ nhịp 10 giây. Đủ 2 lần nhanh thì cầu dao tự đóng. */
export async function probeHealth(opts: { breaker: CircuitBreaker; health: () => Promise<unknown>; gapMs?: number }): Promise<void> {
  if (!(await checkHealth(opts.breaker, opts.health)) || !opts.breaker.isOffline) return;
  await new Promise((r) => setTimeout(r, opts.gapMs ?? 1000));
  await checkHealth(opts.breaker, opts.health);
}

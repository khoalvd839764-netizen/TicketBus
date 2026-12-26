/** Tham số chuyển chế độ Online/Offline theo docs/00-architecture/online-offline.md. */
export const CIRCUIT_DEFAULTS = {
  showLocalAfterMs: 700,
  bgTimeoutMs: 2000,
  failureThreshold: 3,
  healthIntervalMs: 10_000,
  healthMaxMs: 300,
  healthOkThreshold: 2,
} as const;

export interface CircuitConfig {
  showLocalAfterMs: number;
  bgTimeoutMs: number;
  failureThreshold: number;
  healthIntervalMs: number;
  healthMaxMs: number;
  healthOkThreshold: number;
}

/**
 * Cầu dao chuyển Online/Offline trên POS:
 * - 3 lỗi liên tiếp (quá 700 ms, lỗi mạng, HTTP 5xx) => Offline.
 * - OS báo mất kết nối => Offline ngay, không cần đếm.
 * - Health check mỗi 10 giây; 2 lần liên tiếp trả lời < 300 ms => Online.
 */
export class CircuitBreaker {
  private offline = false;
  private consecutiveFailures = 0;
  private consecutiveFastHealth = 0;

  constructor(private readonly cfg: CircuitConfig = CIRCUIT_DEFAULTS) {}

  get isOffline(): boolean {
    return this.offline;
  }

  get failureCount(): number {
    return this.consecutiveFailures;
  }

  /** Gửi thành công chỉ xóa đếm lỗi; đang Offline thì chỉ health check mới đưa về Online. */
  onSuccess(): void {
    this.consecutiveFailures = 0;
  }

  onFailure(): void {
    this.consecutiveFailures += 1;
    this.consecutiveFastHealth = 0;
    if (this.consecutiveFailures >= this.cfg.failureThreshold) {
      this.offline = true;
    }
  }

  onOsOffline(): void {
    this.offline = true;
    this.consecutiveFailures = this.cfg.failureThreshold;
    this.consecutiveFastHealth = 0;
  }

  recordHealthCheck(ok: boolean, latencyMs: number): void {
    if (!ok || latencyMs >= this.cfg.healthMaxMs) {
      this.consecutiveFastHealth = 0;
      return;
    }
    this.consecutiveFastHealth += 1;
    if (this.consecutiveFastHealth >= this.cfg.healthOkThreshold) {
      this.offline = false;
      this.consecutiveFailures = 0;
      this.consecutiveFastHealth = 0;
    }
  }
}

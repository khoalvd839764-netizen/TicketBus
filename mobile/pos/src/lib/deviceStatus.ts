import { ApiError, type DeviceStatusReport } from "@ticketbus/api-client";

export const DEVICE_SUSPENDED_MESSAGE = "Máy đang tạm khóa, liên hệ IT.";

export function isDeviceSuspendedError(err: unknown): boolean {
  if (!(err instanceof ApiError)) return false;
  return (
    err.problem.code === "DEVICE_SUSPENDED" ||
    (err.problem as { device_status?: string }).device_status === "SUSPENDED"
  );
}

export function buildDeviceStatusReport(input: {
  appVersion: string;
  pendingCount: number;
  blacklistVersion?: number;
  deviceTimeMs?: number;
  /** 0 đến 1; Android trả -1 khi không đọc được. */
  batteryLevel?: number;
}): DeviceStatusReport {
  const report: DeviceStatusReport = {
    app_version: input.appVersion,
    pending_count: input.pendingCount,
    device_time_ms: input.deviceTimeMs ?? Date.now(),
  };
  if (typeof input.blacklistVersion === "number" && Number.isFinite(input.blacklistVersion) && input.blacklistVersion >= 0) {
    report.blacklist_version = input.blacklistVersion;
  }
  if (typeof input.batteryLevel === "number" && input.batteryLevel >= 0 && input.batteryLevel <= 1) {
    report.battery_pct = Math.round(input.batteryLevel * 100);
  }
  return report;
}

/** Đọc mức pin an toàn (0..1); lỗi đồng bộ hoặc bất đồng bộ đều trả undefined để không mất cả báo cáo. */
export async function safeReadBatteryLevel(read: () => Promise<number>): Promise<number | undefined> {
  try {
    const level = await read();
    return typeof level === "number" && Number.isFinite(level) && level >= 0 && level <= 1 ? level : undefined;
  } catch {
    return undefined;
  }
}

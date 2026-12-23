import type { ExitSignalRequest, ExitSignalResponse, PosExitSignalsResponse } from "../../types";
import { fail, type Endpoint } from "../core";

const mockSignals = new Map<string, { id: string; scanOnId: string; stop: { seq: number; name: string } | null; createdAt: string; delivered: boolean }>();

export const m4Endpoints: Endpoint[] = [
  {
    method: "POST",
    pattern: "/api/v1/passenger/exit-signals",
    roles: ["PASSENGER"],
    handle: ({ body }) => {
      const b = (body ?? {}) as Partial<ExitSignalRequest>;
      if (!b.signal_id || !b.scan_on_id) fail(422, "VALIDATION_ERROR", "Thiếu signal_id hoặc scan_on_id.");
      for (const s of mockSignals.values()) {
        if (s.scanOnId === b.scan_on_id) {
          return { signal_id: s.id, stop: s.stop, delivered: s.delivered } satisfies ExitSignalResponse;
        }
      }
      if (mockSignals.has(b.signal_id!)) {
        fail(422, "VALIDATION_ERROR", "signal_id đã thuộc lượt khác.");
      }
      const row = {
        id: b.signal_id!,
        scanOnId: b.scan_on_id!,
        stop: b.lat != null && b.lng != null && b.accuracy_m != null && b.accuracy_m <= 50 ? { seq: 3, name: "Trạm mẫu" } : null,
        createdAt: new Date().toISOString(),
        delivered: false,
      };
      mockSignals.set(row.id, row);
      return { signal_id: row.id, stop: row.stop, delivered: row.delivered } satisfies ExitSignalResponse;
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/passenger/exit-signals/:signalId",
    roles: ["PASSENGER"],
    handle: ({ params }) => {
      const row = mockSignals.get(params.signalId);
      if (!row) fail(404, "NOT_FOUND", "Không tìm thấy tín hiệu.");
      return { signal_id: row!.id, stop: row!.stop, delivered: row!.delivered } satisfies ExitSignalResponse;
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/pos/exit-signals",
    roles: ["CREW"],
    handle: () => {
      const now = Date.now();
      const items = [...mockSignals.values()]
        .filter((s) => now - Date.parse(s.createdAt) <= 60_000)
        .map((s) => {
          s.delivered = true;
          return { id: s.id, stop: s.stop, created_at: s.createdAt };
        });
      return { items } satisfies PosExitSignalsResponse;
    },
  },
];

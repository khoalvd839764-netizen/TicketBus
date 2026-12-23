import type {
  Direction,
  ExitMethod,
  FareMode,
  PosShift,
  ReferenceData,
  ReferenceItem,
  ReferenceKind,
  ScanColor,
  ScanMethod,
  ShiftAssignment,
  SignedEvent,
  SyncResponse,
} from "@ticketbus/api-client";
import type { SqliteDb } from "./db";
import { base64ToBytes, bytesToBase64, hmacSha256Base64 } from "./hmac";
import { delLong, getLong, type KV } from "./kv";
import type { RefBundle } from "./reference";
import type { SalePlan } from "./sale";
import { confirmEvent, countEvent, newLog, type ShiftLog } from "./shiftLog";

export const MAX_OFFLINE_QUEUE = 50_000;

type Ack = SyncResponse["acks"][number];

export interface DeviceStateRow {
  lastSeq: number;
  lastHmac: string | null;
  clockOffsetMs: number;
  clockSyncedAt: number | null;
}

export interface StoredEventRow {
  seq: number;
  event_id: string;
  kind: "SCAN" | "TRIP_START" | "TRIP_END";
  trip_id: string | null;
  tap: "ON" | "OFF" | null;
  method: string | null;
  subject_key: string | null;
  occurred_at: number;
  payload: string;
  prev_hmac: string | null;
  hmac: string;
  pos_result: ScanColor | null;
  cash_amount: number;
  receipt_no: string | null;
  printed: number;
  send_state: "SENDING" | "QUEUED" | "ACKED";
  attempts: number;
  acked_at: number | null;
  server_result: string | null;
  shift_id: string | null;
  user_id: string;
  shown: number;
  comp_of: string | null;
}

export interface Compensation {
  newId: () => string;
  hmacKey: string;
}

export interface AppendEventInput {
  eventId: string;
  kind: "SCAN" | "TRIP_START" | "TRIP_END";
  tripId: string | null;
  tap: "ON" | "OFF" | null;
  method: string | null;
  subjectKey: string | null;
  occurredAt: number;
  buildPayload: (seq: number) => string;
  hmacKey: string;
  posResult: ScanColor | null;
  cashAmount: number;
  receiptNo: string | null;
  sendState: "SENDING" | "QUEUED";
  shiftId?: string | null;
  userId?: string;
  /** Máy đã hiện Xanh cho lượt này. */
  shown?: boolean;
  compOf?: string | null;
  /** TRIP_START, TRIP_END: ghi luôn bảng trips trong cùng giao dịch. */
  direction?: Direction | null;
  incident?: boolean;
}

function blobToB64(val: unknown): string | null {
  if (!val) return null;
  if (val instanceof Uint8Array) return bytesToBase64(val);
  if (ArrayBuffer.isView(val)) {
    return bytesToBase64(new Uint8Array(val.buffer, val.byteOffset, val.byteLength));
  }
  return null;
}

function mapEventRow(r: Record<string, unknown>): StoredEventRow {
  return {
    seq: Number(r.seq),
    event_id: String(r.event_id),
    kind: r.kind as StoredEventRow["kind"],
    trip_id: r.trip_id ? String(r.trip_id) : null,
    tap: (r.tap as "ON" | "OFF" | null) ?? null,
    method: r.method ? String(r.method) : null,
    subject_key: r.subject_key ? String(r.subject_key) : null,
    occurred_at: Number(r.occurred_at),
    payload: String(r.payload),
    prev_hmac: blobToB64(r.prev_hmac),
    hmac: blobToB64(r.hmac) ?? "",
    pos_result: (r.pos_result as ScanColor | null) ?? null,
    cash_amount: Number(r.cash_amount ?? 0),
    receipt_no: r.receipt_no ? String(r.receipt_no) : null,
    printed: Number(r.printed ?? 1),
    send_state: r.send_state as StoredEventRow["send_state"],
    attempts: Number(r.attempts ?? 0),
    acked_at: r.acked_at != null ? Number(r.acked_at) : null,
    server_result: r.server_result ? String(r.server_result) : null,
    shift_id: r.shift_id ? String(r.shift_id) : null,
    user_id: String(r.user_id ?? ""),
    shown: Number(r.shown ?? 0),
    comp_of: r.comp_of ? String(r.comp_of) : null,
  };
}

export class PosSqliteStore {
  constructor(private readonly db: SqliteDb) {}

  getDeviceState(): Promise<DeviceStateRow> {
    return readState(this.db);
  }

  async syncClockOffset(clockOffsetMs: number, syncedAt: number = Date.now()): Promise<void> {
    await this.db.run(
      "UPDATE device_state SET clock_offset_ms = ?, clock_synced_at = ? WHERE id = 1",
      [Math.round(clockOffsetMs), syncedAt],
    );
  }

  async syncChainFromServerIfEmpty(lastSeq: number, lastHmacB64: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const pending = await tx.get<{ cnt: number }>("SELECT COUNT(*) as cnt FROM events WHERE send_state <> 'ACKED'");
      if (Number(pending?.cnt ?? 0) > 0) return;
      const st = await readState(tx);
      if (lastSeq > st.lastSeq) {
        await tx.run("UPDATE device_state SET last_seq = ?, last_hmac = ? WHERE id = 1", [lastSeq, base64ToBytes(lastHmacB64)]);
      }
    });
  }

  /** Ghi sự kiện + tăng last_seq + cập nhật last_hmac (+ chuyến) trong MỘT giao dịch. */
  async appendEventTx(input: AppendEventInput): Promise<StoredEventRow & { existed?: boolean }> {
    return this.db.transaction((tx) => insertEvent(tx, input));
  }

  /**
   * Đánh dấu đã có trả lời. Lượt đã hiện Xanh mà server trả Đỏ vì thiếu tiền hay đang nợ thì ghi thêm
   * một lượt PENDING trong cùng giao dịch để server ghi nợ (scan-ticket, Trường hợp lỗi).
   */
  async ackEvent(eventId: string, ack: Ack, comp: Compensation | null): Promise<StoredEventRow | null> {
    return this.db.transaction(async (tx) => {
      const found = await tx.get<Record<string, unknown>>("SELECT * FROM events WHERE event_id = ?", [eventId]);
      if (!found || found.send_state === "ACKED") return null;
      const row = mapEventRow(found);
      const result = ack.status === "REJECTED" ? (ack.reject_code ?? "REJECTED") : (ack.scan?.result ?? ack.reject_code ?? "GREEN");
      await tx.run("UPDATE events SET send_state = 'ACKED', acked_at = ?, server_result = ? WHERE event_id = ?", [
        Date.now(),
        result,
        eventId,
      ]);
      const owes = ack.scan?.result === "RED" && (ack.scan.code === "INSUFFICIENT_BALANCE" || ack.scan.code === "IN_DEBT");
      if (!owes || !row.shown || row.comp_of || row.kind !== "SCAN" || !comp) return null;
      if (await tx.get("SELECT 1 as ok FROM events WHERE comp_of = ?", [eventId])) return null;
      const old = JSON.parse(row.payload) as Record<string, unknown>;
      const id = comp.newId();
      return insertEvent(tx, {
        eventId: id,
        kind: "SCAN",
        tripId: row.trip_id,
        tap: row.tap,
        method: row.method,
        subjectKey: row.subject_key,
        occurredAt: row.occurred_at,
        buildPayload: (seq) => JSON.stringify({ ...old, event_id: id, seq, mode: "PENDING", pos_result: "GREEN" }),
        hmacKey: comp.hmacKey,
        posResult: "GREEN",
        cashAmount: 0,
        receiptNo: null,
        sendState: "QUEUED",
        shiftId: row.shift_id,
        userId: row.user_id,
        shown: true,
        compOf: eventId,
      });
    });
  }

  async markShown(eventId: string): Promise<void> {
    await this.db.run("UPDATE events SET shown = 1 WHERE event_id = ?", [eventId]);
  }

  async getEvent(eventId: string): Promise<StoredEventRow | null> {
    const row = await this.db.get<Record<string, unknown>>("SELECT * FROM events WHERE event_id = ?", [eventId]);
    return row ? mapEventRow(row) : null;
  }

  /** Mở lại app: mọi dòng SENDING chuyển thành QUEUED. */
  async recoverSendingEvents(): Promise<number> {
    const res = await this.db.run("UPDATE events SET send_state = 'QUEUED' WHERE send_state = 'SENDING'");
    return res.changes;
  }

  async countQueuedEvents(): Promise<number> {
    const row = await this.db.get<{ cnt: number }>("SELECT COUNT(*) as cnt FROM events WHERE send_state <> 'ACKED'");
    return Number(row?.cnt ?? 0);
  }

  async oldestQueuedAt(): Promise<number | null> {
    const row = await this.db.get<{ occurred_at: number }>(
      "SELECT occurred_at FROM events WHERE send_state <> 'ACKED' ORDER BY seq ASC LIMIT 1",
    );
    return row ? Number(row.occurred_at) : null;
  }

  async getQueuedEvents(limit: number = 10): Promise<StoredEventRow[]> {
    const rows = await this.db.all<Record<string, unknown>>(
      "SELECT * FROM events WHERE send_state <> 'ACKED' ORDER BY seq ASC LIMIT ?",
      [limit],
    );
    return rows.map(mapEventRow);
  }

  toSignedEvent(row: StoredEventRow): SignedEvent {
    return {
      payload: row.payload,
      prev_hmac: row.prev_hmac,
      hmac: row.hmac,
    };
  }

  async markEventQueued(eventId: string): Promise<void> {
    await this.db.run(
      "UPDATE events SET send_state = 'QUEUED', attempts = attempts + 1 WHERE event_id = ? AND send_state <> 'ACKED'",
      [eventId],
    );
  }

  /** Lượt còn tính là đã lên: server cho Xanh, hoặc server chưa trả lời. */
  async hasDuplicateInTrip(tripId: string, subjectKey: string, tap: "ON" | "OFF" = "ON"): Promise<boolean> {
    return (await this.getLastScanAtInTrip(tripId, subjectKey, tap)) !== null;
  }

  async getLastScanAtInTrip(tripId: string, subjectKey: string, tap: "ON" | "OFF" = "ON"): Promise<number | null> {
    const row = await this.db.get<{ occurred_at: number }>(
      `SELECT occurred_at FROM events WHERE trip_id = ? AND subject_key = ? AND tap = ?
       AND (server_result = 'GREEN' OR (server_result IS NULL AND COALESCE(pos_result, 'GREEN') = 'GREEN'))
       ORDER BY seq DESC LIMIT 1`,
      [tripId, subjectKey, tap],
    );
    return row ? Number(row.occurred_at) : null;
  }

  async anySubjectKey(tripId: string): Promise<string | null> {
    const row = await this.db.get<{ subject_key: string }>(
      "SELECT subject_key FROM events WHERE trip_id = ? AND subject_key IS NOT NULL LIMIT 1",
      [tripId],
    );
    return row?.subject_key ?? null;
  }

  /** Cập nhật một loại dữ liệu tham chiếu và version của nó trong MỘT giao dịch. */
  async applyReferenceItem(item: ReferenceItem, downloadedAt: number = Date.now()): Promise<void> {
    await this.db.transaction(async (tx) => {
      switch (item.kind) {
        case "BLACKLIST": {
          const data = item.data;
          if (data.full) await tx.run("DELETE FROM blacklist");
          for (const rem of data.removals) {
            await tx.run("DELETE FROM blacklist WHERE target_type = ? AND match_key = ?", [rem.target_type, rem.match_key]);
          }
          for (const u of data.upserts) {
            await tx.run(
              `INSERT INTO blacklist (target_type, match_key, reason, child_qr_version)
               VALUES (?, ?, ?, ?)
               ON CONFLICT(target_type, match_key) DO UPDATE SET reason = excluded.reason, child_qr_version = excluded.child_qr_version`,
              [u.target_type, u.match_key, u.reason, u.child_qr_version],
            );
          }
          break;
        }
        case "REVOKED_CERTS": {
          await tx.run("DELETE FROM revoked_certs");
          for (const c of item.data) {
            await tx.run(
              "INSERT OR REPLACE INTO revoked_certs (device_id, revoked_at) VALUES (?, ?)",
              [c.device_id, Date.parse(c.revoked_at)],
            );
          }
          break;
        }
        case "SERVER_KEYS": {
          await tx.run("DELETE FROM server_keys");
          for (const k of item.data) {
            await tx.run(
              "INSERT OR REPLACE INTO server_keys (key_id, public_key, valid_to) VALUES (?, ?, ?)",
              [k.key_id, base64ToBytes(k.public_key), k.valid_to ? Date.parse(k.valid_to) : null],
            );
          }
          break;
        }
        case "POLICY": {
          await tx.run("DELETE FROM policy");
          for (const [key, value] of Object.entries(item.data)) {
            await tx.run("INSERT OR REPLACE INTO policy (key, value) VALUES (?, ?)", [key, String(value)]);
          }
          break;
        }
        case "ROUTE": {
          const r = item.data;
          await tx.run(
            `INSERT INTO routes (id, ref, name, fare_mode, exit_methods, ticket_price, ticket_price_out, ticket_price_back)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET ref=excluded.ref, name=excluded.name, fare_mode=excluded.fare_mode, exit_methods=excluded.exit_methods, ticket_price=excluded.ticket_price, ticket_price_out=excluded.ticket_price_out, ticket_price_back=excluded.ticket_price_back`,
            [
              r.id,
              r.ref,
              r.name,
              r.fare_mode,
              JSON.stringify(r.exit_methods),
              r.ticket_price,
              r.ticket_price_by_direction?.OUT ?? null,
              r.ticket_price_by_direction?.BACK ?? null,
            ],
          );
          await tx.run("DELETE FROM route_stops WHERE route_id = ?", [r.id]);
          for (const s of r.stops) {
            await tx.run(
              `INSERT INTO route_stops (route_id, direction, seq, stop_id, name, lat, lng)
               VALUES (?, ?, ?, ?, ?, ?, ?)`,
              [r.id, s.direction, s.seq, s.stop_id, s.name, s.lat, s.lng],
            );
          }
          break;
        }
        case "PLANNED_TRIPS": {
          await tx.run("DELETE FROM planned_trips");
          for (const pt of item.data) {
            await tx.run(
              "INSERT OR REPLACE INTO planned_trips (id, direction, departure_at, arrival_at) VALUES (?, ?, ?, ?)",
              [pt.id, pt.direction, Date.parse(pt.departure_at), pt.arrival_at ? Date.parse(pt.arrival_at) : null],
            );
          }
          break;
        }
      }
      await tx.run(
        `INSERT INTO ref_versions (kind, version, downloaded_at)
         VALUES (?, ?, ?)
         ON CONFLICT(kind) DO UPDATE SET version = excluded.version, downloaded_at = excluded.downloaded_at`,
        [item.kind, item.version, downloadedAt],
      );
    });
  }

  async getRefVersions(): Promise<Partial<Record<ReferenceKind, number>>> {
    const rows = await this.db.all<{ kind: ReferenceKind; version: number }>("SELECT kind, version FROM ref_versions");
    const out: Partial<Record<ReferenceKind, number>> = {};
    for (const r of rows) out[r.kind] = Number(r.version);
    return out;
  }

  async getBlacklistEntry(
    targetType: "CARD" | "USER" | "DEVICE" | "CHILD_PASS",
    matchKey: string,
  ): Promise<{ reason: string; child_qr_version: number | null } | null> {
    return this.db.get("SELECT reason, child_qr_version FROM blacklist WHERE target_type = ? AND match_key = ?", [
      targetType,
      matchKey,
    ]);
  }

  async isCertRevoked(deviceId: string): Promise<boolean> {
    const row = await this.db.get("SELECT 1 as ok FROM revoked_certs WHERE device_id = ?", [deviceId]);
    return !!row;
  }

  async getServerKeys(): Promise<Array<{ key_id: string; public_key: string; valid_to: number | null }>> {
    const rows = await this.db.all<Record<string, unknown>>("SELECT key_id, public_key, valid_to FROM server_keys");
    return rows.map((r) => ({
      key_id: String(r.key_id),
      public_key: blobToB64(r.public_key) ?? "",
      valid_to: r.valid_to != null ? Number(r.valid_to) : null,
    }));
  }

  async getPolicy(): Promise<Record<string, string>> {
    const rows = await this.db.all<{ key: string; value: string }>("SELECT key, value FROM policy");
    const out: Record<string, string> = {};
    for (const r of rows) out[r.key] = r.value;
    return out;
  }

  async getBlacklistAll(): Promise<ReferenceData["BLACKLIST"]["upserts"]> {
    return this.db.all("SELECT target_type, match_key, reason, child_qr_version FROM blacklist");
  }

  async getRouteWithStops(routeId: string): Promise<{
    id: string;
    ref: string;
    name: string;
    fare_mode: FareMode;
    exit_methods: ExitMethod[];
    ticket_price: number;
    ticket_price_by_direction?: Record<Direction, number>;
    stops: Array<{ direction: Direction; seq: number; stop_id: string; name: string; lat: number; lng: number }>;
  } | null> {
    const r = await this.db.get<Record<string, unknown>>("SELECT * FROM routes WHERE id = ?", [routeId]);
    if (!r) return null;
    const stops = await this.db.all<Record<string, unknown>>(
      "SELECT direction, seq, stop_id, name, lat, lng FROM route_stops WHERE route_id = ? ORDER BY direction, seq",
      [routeId],
    );
    return {
      id: String(r.id),
      ref: String(r.ref),
      name: String(r.name),
      fare_mode: r.fare_mode as FareMode,
      exit_methods: JSON.parse(String(r.exit_methods || "[]")) as ExitMethod[],
      ticket_price: Number(r.ticket_price ?? 0),
      ...(r.ticket_price_out != null && r.ticket_price_back != null
        ? { ticket_price_by_direction: { OUT: Number(r.ticket_price_out), BACK: Number(r.ticket_price_back) } }
        : {}),
      stops: stops.map((s) => ({
        direction: s.direction as Direction,
        seq: Number(s.seq),
        stop_id: String(s.stop_id),
        name: String(s.name),
        lat: Number(s.lat),
        lng: Number(s.lng),
      })),
    };
  }

  // ---------- Ca, chuyến, sổ ca ----------

  async saveShift(shift: PosShift, userId: string, complete: boolean): Promise<void> {
    await this.db.transaction((tx) => writeShift(tx, shift, userId, complete));
  }

  async getShift(): Promise<{ userId: string; shift: PosShift } | null> {
    const row = await this.db.get<{ user_id: string; shift_json: string }>("SELECT user_id, shift_json FROM current_shift WHERE id = 1");
    return row ? { userId: row.user_id, shift: JSON.parse(row.shift_json) as PosShift } : null;
  }

  async saveSale(shiftId: string, sale: SalePlan | null): Promise<void> {
    await this.db.run("UPDATE current_shift SET sale_json = ? WHERE shift_id = ?", [sale ? JSON.stringify(sale) : null, shiftId]);
  }

  async setTripStop(tripId: string, stopIndex: number, adjusted: boolean): Promise<void> {
    await this.db.run("UPDATE trips SET current_seq = ?, stop_source = ? WHERE id = ?", [
      stopIndex + 1,
      adjusted ? "MANUAL" : "GPS",
      tripId,
    ]);
  }

  /** Server biết chuyến khác bản trên máy (chỉ gọi khi máy không còn lượt chờ). */
  async adoptServerTrip(shiftId: string, trip: { id: string; direction: Direction; started_at: string } | null): Promise<void> {
    await this.db.transaction(async (tx) => {
      const open = await tx.get<{ id: string }>("SELECT id FROM trips WHERE shift_id = ? AND ended_at IS NULL", [shiftId]);
      if ((open?.id ?? null) === (trip?.id ?? null)) return;
      if (open) await tx.run("UPDATE trips SET ended_at = ? WHERE id = ?", [Date.now(), open.id]);
      if (trip) await openTrip(tx, shiftId, trip.id, trip.direction, Date.parse(trip.started_at) || Date.now());
      await tx.run("UPDATE current_shift SET complete = 0, sale_json = NULL WHERE shift_id = ?", [shiftId]);
    });
  }

  /** Sổ ca dựng từ trips + events, nên tắt app lúc nào số cũng khớp với sự kiện đã ghi. */
  async buildShiftLog(shiftId: string): Promise<ShiftLog> {
    return this.db.transaction(async (tx) => {
      const current = await tx.get<{ complete: number; base_json: string | null; sale_json: string | null }>(
        "SELECT complete, base_json, sale_json FROM current_shift WHERE shift_id = ?",
        [shiftId],
      );
      // base: số của bản cũ (secure-store), gồm cả lượt đã gửi không còn trong hàng đợi.
      const base = current?.base_json ? (JSON.parse(current.base_json) as ShiftLog) : null;
      const trips = await tx.all<{ id: string; direction: Direction; started_at: number; ended_at: number | null; current_seq: number; stop_source: string }>(
        "SELECT * FROM trips WHERE shift_id = ? ORDER BY started_at, rowid",
        [shiftId],
      );
      const open = trips.find((t) => t.ended_at === null);
      let log: ShiftLog = base ?? newLog(shiftId, false);
      log = {
        ...log,
        complete: current?.complete === 1,
        trips: (base?.trips ?? 0) + trips.filter((t) => t.id !== base?.trip?.id).length,
        trip: open
          ? {
              ...(base?.trip?.id === open.id
                ? base.trip
                : { id: open.id, direction: open.direction, startedAt: new Date(open.started_at).toISOString(), count: 0, subjects: {} }),
              stopIndex: Math.max(0, open.current_seq - 1),
              adjusted: open.stop_source === "MANUAL",
            }
          : null,
        sale: current?.sale_json ? (JSON.parse(current.sale_json) as SalePlan) : null,
      };
      const events = await tx.all<{
        event_id: string;
        method: ScanMethod;
        trip_id: string;
        subject_key: string | null;
        occurred_at: number;
        cash_amount: number;
        send_state: string;
        server_result: string | null;
        shown: number;
        comp_of: string | null;
        in_base: number;
        compensated: number;
      }>(
        `SELECT e.event_id, e.method, e.trip_id, e.subject_key, e.occurred_at, e.cash_amount, e.send_state,
                e.server_result, e.shown, e.comp_of, e.in_base,
                EXISTS (SELECT 1 FROM events c WHERE c.comp_of = e.event_id) as compensated
         FROM events e WHERE e.shift_id = ? AND e.kind = 'SCAN' ORDER BY e.seq`,
        [shiftId],
      );
      for (const e of events) {
        if (e.comp_of) continue; // lượt bù: đã tính ở lượt gốc
        const refused = !e.compensated && e.server_result !== null && e.server_result !== "GREEN";
        if (e.in_base) {
          if (refused) log = confirmEvent(log, e.event_id, false);
          continue;
        }
        if (refused || (e.server_result === null && !e.shown)) continue;
        log = countEvent(
          log,
          e.event_id,
          { method: e.method, cash: e.cash_amount, tripId: e.trip_id },
          e.send_state === "ACKED",
        );
        if (e.subject_key && log.trip?.id === e.trip_id) {
          log = { ...log, trip: { ...log.trip, subjects: { ...log.trip.subjects, [e.subject_key]: e.occurred_at } } };
        }
      }
      return log;
    });
  }

  /** Hết dùng ca trên máy (kết ca, server đóng): sự kiện chỉ xóa khi đã gửi hết. */
  async clearShift(shiftId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.run("DELETE FROM current_shift WHERE shift_id = ?", [shiftId]);
      await purge(tx, shiftId);
    });
  }

  /** Dọn mọi ca không còn lượt chờ (máy đã thu hồi, gửi bù xong). */
  async purgeSentShifts(): Promise<void> {
    await this.db.transaction(async (tx) => {
      const rows = await tx.all<{ shift_id: string }>(
        `SELECT shift_id FROM trips UNION SELECT shift_id FROM events WHERE shift_id IS NOT NULL
         UNION SELECT shift_id FROM current_shift`,
      );
      for (const { shift_id } of rows) {
        if (!(await purge(tx, shift_id))) continue;
        await tx.run("DELETE FROM current_shift WHERE shift_id = ?", [shift_id]);
      }
    });
  }

  // ---------- Dữ liệu tham chiếu ----------

  /** Server chưa có API tham chiếu: giữ giá và trạm lấy từ tuyến công khai. */
  async saveRoute(assignment: ShiftAssignment, data: RefBundle): Promise<void> {
    await this.db.transaction(async (tx) => {
      const { id, ref, name } = assignment.route;
      await tx.run(
        `INSERT INTO routes (id, ref, name, fare_mode, exit_methods, ticket_price, ticket_price_out, ticket_price_back)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET exit_methods = excluded.exit_methods, ticket_price = excluded.ticket_price,
           ticket_price_out = excluded.ticket_price_out, ticket_price_back = excluded.ticket_price_back`,
        [
          id,
          ref,
          name,
          assignment.fare_mode,
          JSON.stringify(data.exitMethods),
          data.ticketPrice,
          data.ticketPriceByDirection?.OUT ?? null,
          data.ticketPriceByDirection?.BACK ?? null,
        ],
      );
      await tx.run("DELETE FROM route_stops WHERE route_id = ?", [id]);
      for (const direction of ["OUT", "BACK"] as const) {
        for (const s of data.stops[direction]) {
          await tx.run("INSERT INTO route_stops (route_id, direction, seq, stop_id, name, lat, lng) VALUES (?, ?, ?, '', ?, ?, ?)", [
            id,
            direction,
            s.seq,
            s.name,
            s.lat ?? 0,
            s.lng ?? 0,
          ]);
        }
      }
    });
  }

  /** Gói tham chiếu của ca đọc từ SQLite; chưa từng tải tuyến thì null. */
  async loadRefBundle(assignment: ShiftAssignment): Promise<RefBundle | null> {
    const route = await this.getRouteWithStops(assignment.route.id);
    if (!route || route.ticket_price <= 0) return null;
    const versions = await this.db.all<{ kind: ReferenceKind; downloaded_at: number }>("SELECT kind, downloaded_at FROM ref_versions");
    const at = new Map(versions.map((v) => [v.kind, v.downloaded_at]));
    const iso = (ms: number) => new Date(ms).toISOString();
    const policy = await this.getPolicy();
    const revoked = await this.db.all<{ device_id: string; revoked_at: number }>("SELECT device_id, revoked_at FROM revoked_certs");
    const planned = await this.db.all<{ id: string; direction: Direction; departure_at: number; arrival_at: number | null }>(
      "SELECT * FROM planned_trips ORDER BY departure_at",
    );
    const stops = (d: Direction) =>
      route.stops.filter((s) => s.direction === d).map((s) => ({ seq: s.seq, name: s.name, lat: s.lat, lng: s.lng }));
    return {
      assignmentId: assignment.id,
      ticketPrice: route.ticket_price,
      ticketPriceByDirection: route.ticket_price_by_direction,
      exitMethods: route.exit_methods,
      stops: { OUT: stops("OUT"), BACK: stops("BACK") },
      policy: Object.keys(policy).length ? policy : null,
      blacklist: at.has("BLACKLIST") ? await this.getBlacklistAll() : null,
      revokedCerts: at.has("REVOKED_CERTS") ? revoked.map((r) => ({ device_id: r.device_id, revoked_at: iso(r.revoked_at) })) : null,
      serverKeys: at.has("SERVER_KEYS")
        ? (await this.getServerKeys()).map((k) => ({ ...k, valid_to: k.valid_to === null ? null : iso(k.valid_to) }))
        : null,
      plannedTrips: at.has("PLANNED_TRIPS")
        ? planned.map((p) => ({
            id: p.id,
            direction: p.direction,
            departure_at: iso(p.departure_at),
            arrival_at: p.arrival_at === null ? null : iso(p.arrival_at),
          }))
        : null,
      loadedAt: at.get("BLACKLIST") ?? at.get("ROUTE") ?? 0,
    } as RefBundle;
  }

  // ---------- Di trú ----------

  /**
   * Chuyển hàng đợi, chuỗi HMAC, ca và sổ ca của bản cũ (expo-secure-store) sang SQLite, đúng một lần.
   * Đọc lỗi thì ném ra để thử lại; khóa cũ chỉ xóa sau khi đã commit.
   */
  async migrateFromSecureStore(kv: KV): Promise<{ events: number; lastSeq: number }> {
    interface OldMeta {
      seq: number;
      lastHmac: string | null;
      head: number;
    }
    interface OldEntry {
      seq: number;
      eventId: string;
      userId: string;
      at: number;
      signed: SignedEvent;
    }
    const read = async <T>(key: string): Promise<T | null> => {
      const raw = await getLong(kv, key); // lỗi đọc kho khóa phải ném ra
      if (!raw) return null;
      try {
        return JSON.parse(raw) as T;
      } catch {
        return null;
      }
    };

    const meta = await read<OldMeta>("tb_pos_chain");
    const saved = await read<{ userId: string; shift: PosShift }>("tb_pos_shift");
    const log = await read<ShiftLog>("tb_pos_shiftlog");
    const entries: OldEntry[] = [];
    if (meta) {
      // seq + 1: sự kiện đã ghi nhưng app tắt trước khi kịp ghi meta
      for (let seq = meta.head; seq <= meta.seq + 1; seq += 1) {
        const e = await read<OldEntry>(`tb_pos_q_${seq}`);
        if (e) entries.push(e);
      }
    }

    let inserted = 0;
    const done = await this.db.get<{ migrated_at: number | null }>("SELECT migrated_at FROM device_state WHERE id = 1");
    if (!done?.migrated_at && (meta || saved)) {
      await this.db.transaction(async (tx) => {
        const base = saved && log?.shiftId === saved.shift.id ? log : null;
        if (saved) {
          await writeShift(tx, saved.shift, saved.userId, base?.complete ?? false);
          if (base) {
            await tx.run("UPDATE current_shift SET base_json = ?, sale_json = ? WHERE id = 1", [
              JSON.stringify({ ...base, sale: null }),
              base.sale ? JSON.stringify(base.sale) : null,
            ]);
            if (base.trip) {
              await openTrip(tx, saved.shift.id, base.trip.id, base.trip.direction, Date.parse(base.trip.startedAt) || Date.now());
              await tx.run("UPDATE trips SET current_seq = ?, stop_source = ? WHERE id = ?", [
                base.trip.stopIndex + 1,
                base.trip.adjusted ? "MANUAL" : "GPS",
                base.trip.id,
              ]);
            }
          }
          await tx.run("UPDATE device_state SET clock_offset_ms = ?, clock_synced_at = ? WHERE id = 1", [
            Math.round(saved.shift.clock_offset_ms || 0),
            Date.now(),
          ]);
        }
        let lastSeq = meta?.seq ?? 0;
        let lastHmac = meta?.lastHmac ?? null;
        for (const e of entries) {
          let p: Record<string, unknown> = {};
          try {
            p = JSON.parse(e.signed.payload) as Record<string, unknown>;
          } catch {
            p = {};
          }
          const kind = p.kind === "TRIP_START" || p.kind === "TRIP_END" ? p.kind : "SCAN";
          const posResult = p.pos_result === "GREEN" || p.pos_result === "RED" || p.pos_result === "YELLOW" ? p.pos_result : null;
          const counted = !!base?.unconfirmed[e.eventId];
          const res = await tx.run(
            `INSERT OR IGNORE INTO events (
              seq, event_id, kind, trip_id, tap, method, occurred_at, payload, prev_hmac, hmac, pos_result,
              cash_amount, receipt_no, send_state, shift_id, user_id, shown, in_base
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'QUEUED', ?, ?, ?, ?)`,
            [
              e.seq,
              e.eventId,
              kind,
              p.trip_id ? String(p.trip_id) : null,
              p.tap === "ON" || p.tap === "OFF" ? p.tap : null,
              p.method ? String(p.method) : null,
              Number(p.occurred_at ?? e.at),
              e.signed.payload,
              e.signed.prev_hmac ? base64ToBytes(e.signed.prev_hmac) : null,
              base64ToBytes(e.signed.hmac),
              posResult,
              Number(p.cash_amount ?? 0),
              p.receipt_no ? String(p.receipt_no) : null,
              p.shift_id ? String(p.shift_id) : null,
              e.userId,
              counted || posResult === "GREEN" ? 1 : 0,
              base ? 1 : 0,
            ],
          );
          inserted += res.changes;
          if (e.seq > lastSeq) {
            lastSeq = e.seq;
            lastHmac = e.signed.hmac;
          }
        }
        const cur = await readState(tx);
        if (meta && lastSeq >= cur.lastSeq) {
          const hmac = lastHmac ?? cur.lastHmac;
          await tx.run("UPDATE device_state SET last_seq = ?, last_hmac = ? WHERE id = 1", [lastSeq, hmac ? base64ToBytes(hmac) : null]);
        }
        await tx.run("UPDATE device_state SET migrated_at = ? WHERE id = 1", [Date.now()]);
      });
    }

    // Đã commit mới xóa khóa cũ; meta xóa sau cùng để lần sau còn tìm ra các lượt chưa xóa.
    for (const e of entries) await delLong(kv, `tb_pos_q_${e.seq}`);
    for (const key of ["tb_pos_shiftlog", "tb_pos_shift", "tb_pos_chain"]) await delLong(kv, key);
    return { events: inserted, lastSeq: (await this.getDeviceState()).lastSeq };
  }
}

async function readState(db: SqliteDb): Promise<DeviceStateRow> {
  const row = await db.get<Record<string, unknown>>("SELECT * FROM device_state WHERE id = 1");
  if (!row) return { lastSeq: 0, lastHmac: null, clockOffsetMs: 0, clockSyncedAt: null };
  return {
    lastSeq: Number(row.last_seq ?? 0),
    lastHmac: blobToB64(row.last_hmac),
    clockOffsetMs: Number(row.clock_offset_ms ?? 0),
    clockSyncedAt: row.clock_synced_at != null ? Number(row.clock_synced_at) : null,
  };
}

async function openTrip(tx: SqliteDb, shiftId: string, id: string, direction: Direction, at: number): Promise<void> {
  await tx.run("UPDATE trips SET ended_at = ? WHERE shift_id = ? AND ended_at IS NULL AND id <> ?", [at, shiftId, id]);
  await tx.run("INSERT OR IGNORE INTO trips (id, shift_id, direction, started_at) VALUES (?, ?, ?, ?)", [id, shiftId, direction, at]);
}

/** Phải chạy trong giao dịch. */
async function insertEvent(tx: SqliteDb, input: AppendEventInput): Promise<StoredEventRow & { existed?: boolean }> {
  const existing = await tx.get<Record<string, unknown>>("SELECT * FROM events WHERE event_id = ?", [input.eventId]);
  if (existing) return { ...mapEventRow(existing), existed: true };

  const st = await readState(tx);
  const seq = st.lastSeq + 1;
  const payload = input.buildPayload(seq);
  const hmacB64 = hmacSha256Base64(input.hmacKey, st.lastHmac, payload);
  const hmac = base64ToBytes(hmacB64);
  await tx.run(
    `INSERT INTO events (
      seq, event_id, kind, trip_id, tap, method, subject_key, occurred_at, payload, prev_hmac, hmac,
      pos_result, cash_amount, receipt_no, send_state, shift_id, user_id, shown, comp_of
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      seq,
      input.eventId,
      input.kind,
      input.tripId,
      input.tap,
      input.method,
      input.subjectKey,
      input.occurredAt,
      payload,
      st.lastHmac ? base64ToBytes(st.lastHmac) : null,
      hmac,
      input.posResult,
      input.cashAmount,
      input.receiptNo,
      input.sendState,
      input.shiftId ?? null,
      input.userId ?? "",
      input.shown ? 1 : 0,
      input.compOf ?? null,
    ],
  );
  await tx.run("UPDATE device_state SET last_seq = ?, last_hmac = ? WHERE id = 1", [seq, hmac]);

  const shiftId = input.shiftId;
  if (shiftId && input.tripId && input.kind === "TRIP_START") {
    await openTrip(tx, shiftId, input.tripId, input.direction ?? "OUT", input.occurredAt);
    await tx.run("UPDATE current_shift SET sale_json = NULL WHERE shift_id = ?", [shiftId]);
  } else if (shiftId && input.tripId && input.kind === "TRIP_END") {
    await tx.run("UPDATE trips SET ended_at = ?, incident = ? WHERE id = ?", [input.occurredAt, input.incident ? 1 : 0, input.tripId]);
    await tx.run("UPDATE current_shift SET sale_json = NULL WHERE shift_id = ?", [shiftId]);
  }
  return mapEventRow((await tx.get<Record<string, unknown>>("SELECT * FROM events WHERE seq = ?", [seq]))!);
}

async function writeShift(tx: SqliteDb, shift: PosShift, userId: string, complete: boolean): Promise<void> {
  const a = shift.assignment;
  await tx.run(
    "INSERT OR IGNORE INTO routes (id, ref, name, fare_mode, exit_methods, ticket_price) VALUES (?, ?, ?, ?, '[]', NULL)",
    [a.route.id, a.route.ref, a.route.name, a.fare_mode],
  );
  const same = await tx.get("SELECT 1 as ok FROM current_shift WHERE shift_id = ? AND user_id = ?", [shift.id, userId]);
  if (same) {
    await tx.run("UPDATE current_shift SET shift_json = ? WHERE id = 1", [JSON.stringify(shift)]);
    return;
  }
  await tx.run("DELETE FROM current_shift");
  await tx.run(
    `INSERT INTO current_shift (id, shift_id, user_id, user_name, route_id, vehicle_plate, opened_at, shift_json, complete)
     VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [shift.id, userId, userId, a.route.id, a.vehicle_plate, Date.parse(shift.opened_at) || Date.now(), JSON.stringify(shift), complete ? 1 : 0],
  );
}

/** Xóa sự kiện, chuyến của ca khi không còn lượt chờ. Trả false nếu còn. */
async function purge(tx: SqliteDb, shiftId: string): Promise<boolean> {
  const left = await tx.get("SELECT 1 as ok FROM events WHERE shift_id = ? AND send_state <> 'ACKED' LIMIT 1", [shiftId]);
  if (left) return false;
  await tx.run("DELETE FROM events WHERE shift_id = ?", [shiftId]);
  await tx.run("DELETE FROM trips WHERE shift_id = ?", [shiftId]);
  return true;
}

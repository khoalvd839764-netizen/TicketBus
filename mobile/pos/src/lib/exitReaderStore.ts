import type { ExitReaderScheduleResponse, ExitReaderSyncResult } from "@ticketbus/api-client";
import { createSqliteDb, type SqliteConnection } from "./db";
import { evaluateOfflineExitTap, signExitEvent, type OfflineExitEvent, type SignedExitEvent } from "./exitReader";
import { sha256Hex } from "./hmac";

export interface QueuedExitRow extends SignedExitEvent {
  status: "PENDING" | "REJECTED";
  reject_code: string | null;
  created_at: string;
}

export interface ExitReaderChainState {
  lastSeq: number;
  lastHmacHex: string | null;
}

export async function initExitReaderSchema(db: SqliteConnection): Promise<void> {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS exit_reader_queue (
      event_id TEXT PRIMARY KEY,
      device_seq INTEGER NOT NULL,
      method TEXT NOT NULL,
      card_uid TEXT,
      qr_token TEXT,
      stop_seq INTEGER,
      scanned_at TEXT NOT NULL,
      lat REAL,
      lng REAL,
      prev_hmac_hex TEXT,
      hmac_hex TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING',
      confirmed INTEGER NOT NULL DEFAULT 0,
      reject_code TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS exit_reader_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS exit_reader_recent (
      subject_key TEXT PRIMARY KEY,
      at INTEGER NOT NULL
    );
  `);
}

export async function getExitMeta(db: SqliteConnection, key: string): Promise<string | null> {
  const row = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM exit_reader_meta WHERE key = ?",
    [key],
  );
  return row?.value ?? null;
}

export async function setExitMeta(db: SqliteConnection, key: string, value: string): Promise<void> {
  await db.runAsync(
    "INSERT INTO exit_reader_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    [key, value],
  );
}

export async function loadExitChainState(db: SqliteConnection): Promise<ExitReaderChainState> {
  const [seqRaw, hmacRaw] = await Promise.all([
    getExitMeta(db, "last_seq"),
    getExitMeta(db, "last_hmac_hex"),
  ]);
  return {
    lastSeq: seqRaw ? Number(seqRaw) : 0,
    lastHmacHex: hmacRaw || null,
  };
}

export async function saveExitChainState(db: SqliteConnection, state: ExitReaderChainState): Promise<void> {
  await setExitMeta(db, "last_seq", String(state.lastSeq));
  await setExitMeta(db, "last_hmac_hex", state.lastHmacHex ?? "");
}

export async function enqueueExitEvent(db: SqliteConnection, evt: SignedExitEvent): Promise<void> {
  await db.runAsync(
    `INSERT OR IGNORE INTO exit_reader_queue (
      event_id, device_seq, method, card_uid, qr_token, stop_seq,
      scanned_at, lat, lng, prev_hmac_hex, hmac_hex, status, reject_code, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', NULL, ?)`,
    [
      evt.event_id,
      evt.device_seq,
      evt.method,
      evt.card_uid ?? null,
      evt.qr_token ?? null,
      evt.stop_seq,
      evt.scanned_at ?? new Date().toISOString(),
      evt.lat ?? null,
      evt.lng ?? null,
      evt.prev_hmac_hex ?? null,
      evt.hmac_hex,
      new Date().toISOString(),
    ],
  );
  await saveExitChainState(db, { lastSeq: evt.device_seq, lastHmacHex: evt.hmac_hex });
}

export async function listPendingExitEvents(db: SqliteConnection, limit = 50): Promise<QueuedExitRow[]> {
  return db.getAllAsync<QueuedExitRow>(
    `SELECT event_id, device_seq, method, card_uid, qr_token, stop_seq,
            scanned_at, lat, lng, prev_hmac_hex, hmac_hex, status, reject_code, created_at
     FROM exit_reader_queue
     WHERE status = 'PENDING'
     ORDER BY device_seq ASC
     LIMIT ?`,
    [limit],
  );
}

export async function listRejectedExitEvents(db: SqliteConnection): Promise<QueuedExitRow[]> {
  return db.getAllAsync<QueuedExitRow>(
    `SELECT event_id, device_seq, method, card_uid, qr_token, stop_seq,
            scanned_at, lat, lng, prev_hmac_hex, hmac_hex, status, reject_code, created_at
     FROM exit_reader_queue
     WHERE status = 'REJECTED'
     ORDER BY device_seq DESC
     LIMIT 100`,
    [],
  );
}

export async function countPendingExitEvents(db: SqliteConnection): Promise<number> {
  const row = await db.getFirstAsync<{ cnt: number }>(
    "SELECT COUNT(*) AS cnt FROM exit_reader_queue WHERE status = 'PENDING' AND confirmed = 0",
    [],
  );
  return Number(row?.cnt ?? 0);
}

/**
 * Xử lý kết quả /sync theo status từng sự kiện:
 * - ACCEPTED / DUPLICATE: xóa khỏi hàng đợi.
 * - REJECTED: giữ lại bản ghi lỗi để IT xem, không gửi lặp vô hạn, không chặn sự kiện sau.
 */
export async function applyExitSyncResults(
  db: SqliteConnection,
  results: ExitReaderSyncResult[],
): Promise<{ removed: number; rejected: number }> {
  let removed = 0;
  let rejected = 0;
  for (const r of results) {
    if (!r.event_id) continue;
    if (r.status === "ACCEPTED" || r.status === "DUPLICATE") {
      await db.runAsync("DELETE FROM exit_reader_queue WHERE event_id = ?", [r.event_id]);
      removed += 1;
    } else if (r.status === "REJECTED") {
      await db.runAsync(
        "UPDATE exit_reader_queue SET status = 'REJECTED', reject_code = ? WHERE event_id = ?",
        [r.reject_code ?? "REJECTED", r.event_id],
      );
      rejected += 1;
    }
  }
  return { removed, rejected };
}

export async function cacheExitSchedule(db: SqliteConnection, schedule: ExitReaderScheduleResponse): Promise<void> {
  await setExitMeta(db, "schedule_json", JSON.stringify(schedule));
}

/** Lịch đã lưu kèm ngày của nó; lịch hỏng coi như chưa có. */
export async function loadCachedExitSchedule(db: SqliteConnection): Promise<ExitReaderScheduleResponse | null> {
  const raw = await getExitMeta(db, "schedule_json");
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as ExitReaderScheduleResponse;
    return Array.isArray(parsed?.items) ? parsed : null;
  } catch {
    return null;
  }
}

export const ANTI_REPEAT_MS = 10 * 60 * 1000;

export type RecordResult = { duplicate: true } | { duplicate: false; event: SignedExitEvent };

/**
 * Cửa duy nhất vào SQLite của đầu đọc: mọi lệnh xếp hàng, mỗi lần ghi là MỘT giao dịch,
 * nên hai lượt quẹt sát nhau không thể đọc cùng một last_seq, và khóa ký không đổi giữa chừng.
 */
export class ExitReaderStore {
  private readonly db: ReturnType<typeof createSqliteDb>;
  private key = "";

  constructor(private readonly conn: SqliteConnection) {
    this.db = createSqliteDb(conn);
  }

  async init(): Promise<void> {
    await this.db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;");
    await this.db.transaction(() => initExitReaderSchema(this.conn));
  }

  private run<T>(job: (conn: SqliteConnection) => Promise<T>): Promise<T> {
    return this.db.transaction(() => job(this.conn));
  }

  get hasKey(): boolean {
    return !!this.key;
  }

  /**
   * Nhận khóa và chuỗi server sau khi đăng nhập (hoặc khóa đã lưu, `server = null`).
   * Khóa đổi (cài lại) hoặc chuỗi server mới hơn thì nối từ chuỗi server; số thứ tự không bao giờ lùi.
   */
  applyAuth(key: string, server: { last_seq: number; last_hmac_hex: string | null } | null): Promise<void> {
    return this.run(async (c) => {
      const fingerprint = sha256Hex(key);
      const stored = await getExitMeta(c, "key_fingerprint");
      const local = await loadExitChainState(c);
      const changed = stored !== null && stored !== fingerprint;
      const serverSeq = server?.last_seq ?? 0;
      if (changed || serverSeq > local.lastSeq) {
        await saveExitChainState(c, {
          lastSeq: Math.max(local.lastSeq, serverSeq),
          lastHmacHex: server?.last_hmac_hex ?? null,
        });
      }
      await setExitMeta(c, "key_fingerprint", fingerprint);
      this.key = key;
    });
  }

  /**
   * Ký và ghi một lượt TRƯỚC khi gửi. `subjectKey` là khách hoặc thẻ: quẹt lại trong 10 phút thì không ghi.
   * Lượt không biết trạm không chặn lần quẹt sau.
   */
  record(event: OfflineExitEvent, subjectKey: string, nowMs: number): Promise<RecordResult> {
    return this.run(async (c) => {
      if (!this.key) throw new Error("Đầu đọc chưa có khóa ký.");
      await c.runAsync("DELETE FROM exit_reader_recent WHERE at <= ?", [nowMs - ANTI_REPEAT_MS]);
      const seen = await c.getFirstAsync<{ at: number }>("SELECT at FROM exit_reader_recent WHERE subject_key = ?", [subjectKey]);
      const recent = new Map<string, number>(seen ? [[subjectKey, Number(seen.at)]] : []);
      const check = evaluateOfflineExitTap({ ...event, card_uid: subjectKey }, recent, nowMs, ANTI_REPEAT_MS);
      if (!check.queued) return { duplicate: true };
      const chain = await loadExitChainState(c);
      const signed = signExitEvent(this.key, chain.lastSeq, chain.lastHmacHex, event);
      await enqueueExitEvent(c, signed);
      // Luôn ghi nhận vào bộ chống quẹt lặp (kể cả khi mất GPS stop_seq=null) để tránh quẹt lặp offline.
      // Nếu server trả về Xám (không ghép được), forget(subjectKey) sẽ xóa để khách quẹt lại.
      await c.runAsync("INSERT OR REPLACE INTO exit_reader_recent (subject_key, at) VALUES (?, ?)", [subjectKey, nowMs]);
      return { duplicate: false, event: signed };
    });
  }

  /** Server đã trả lời /tap: không còn là "chờ gửi", nhưng vẫn gửi /sync để chuỗi băm liền số. */
  confirm(eventId: string): Promise<void> {
    return this.run(async (c) => {
      await c.runAsync("UPDATE exit_reader_queue SET confirmed = 1 WHERE event_id = ?", [eventId]);
    });
  }

  /** Server không ghi nhận xuống (Xám) thì khách được quẹt lại. */
  forget(subjectKey: string): Promise<void> {
    return this.run(async (c) => {
      await c.runAsync("DELETE FROM exit_reader_recent WHERE subject_key = ?", [subjectKey]);
    });
  }

  pending(limit = 50): Promise<QueuedExitRow[]> {
    return this.run((c) => listPendingExitEvents(c, limit));
  }

  pendingCount(): Promise<number> {
    return this.run(countPendingExitEvents);
  }

  rejected(): Promise<QueuedExitRow[]> {
    return this.run(listRejectedExitEvents);
  }

  applyResults(results: ExitReaderSyncResult[]): Promise<{ removed: number; rejected: number }> {
    return this.run((c) => applyExitSyncResults(c, results));
  }

  getMeta(key: string): Promise<string | null> {
    return this.run((c) => getExitMeta(c, key));
  }

  setMeta(key: string, value: string): Promise<void> {
    return this.run((c) => setExitMeta(c, key, value));
  }

  saveSchedule(schedule: ExitReaderScheduleResponse): Promise<void> {
    return this.run((c) => cacheExitSchedule(c, schedule));
  }

  loadSchedule(): Promise<ExitReaderScheduleResponse | null> {
    return this.run(loadCachedExitSchedule);
  }
}

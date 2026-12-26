import { serial } from "./kv";

export type SqliteParam = string | number | null | Uint8Array;

export interface SqliteDb {
  exec(sql: string): Promise<void>;
  run(sql: string, params?: SqliteParam[]): Promise<{ changes: number }>;
  get<T>(sql: string, params?: SqliteParam[]): Promise<T | null>;
  all<T>(sql: string, params?: SqliteParam[]): Promise<T[]>;
  /** Mọi lệnh bên trong phải chạy trên `tx`; gọi lên db ngoài sẽ phải chờ giao dịch xong (khóa nhau). */
  transaction<T>(fn: (tx: SqliteDb) => Promise<T>): Promise<T>;
}

/** Phần của expo-sqlite mà app dùng. */
export interface SqliteConnection {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, params: SqliteParam[]): Promise<{ changes: number }>;
  getFirstAsync<T>(sql: string, params: SqliteParam[]): Promise<T | null>;
  getAllAsync<T>(sql: string, params: SqliteParam[]): Promise<T[]>;
}

/**
 * Một kết nối duy nhất, mọi lệnh (cả đọc) xếp hàng, nên PRAGMA áp cho cả giao dịch
 * và không lệnh nào bên ngoài lọt vào giữa BEGIN và COMMIT.
 */
export function createSqliteDb(conn: SqliteConnection): SqliteDb {
  const queue = serial();
  const direct: SqliteDb = {
    exec: (sql) => conn.execAsync(sql),
    run: async (sql, params = []) => ({ changes: (await conn.runAsync(sql, params)).changes }),
    get: async <T,>(sql: string, params: SqliteParam[] = []) => (await conn.getFirstAsync<T>(sql, params)) ?? null,
    all: <T,>(sql: string, params: SqliteParam[] = []) => conn.getAllAsync<T>(sql, params),
    transaction: (fn) => fn(direct),
  };
  return {
    exec: (sql) => queue(() => direct.exec(sql)),
    run: (sql, params) => queue(() => direct.run(sql, params)),
    get: <T,>(sql: string, params?: SqliteParam[]) => queue(() => direct.get<T>(sql, params)),
    all: <T,>(sql: string, params?: SqliteParam[]) => queue(() => direct.all<T>(sql, params)),
    transaction: (fn) =>
      queue(async () => {
        await direct.exec("BEGIN IMMEDIATE");
        try {
          const out = await fn(direct);
          await direct.exec("COMMIT");
          return out;
        } catch (err) {
          await direct.exec("ROLLBACK").catch(() => {});
          throw err;
        }
      }),
  };
}

/** Schema phiên bản 1 theo đúng docs/05-database/sqlite-pos.md. */
const SCHEMA_V1_SQL = `
CREATE TABLE IF NOT EXISTS ref_versions (
  kind          TEXT PRIMARY KEY,
  version       INTEGER NOT NULL,
  downloaded_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS blacklist (
  target_type      TEXT NOT NULL CHECK (target_type IN ('CARD','USER','DEVICE','CHILD_PASS')),
  match_key        TEXT NOT NULL,
  reason           TEXT NOT NULL,
  child_qr_version INTEGER,
  PRIMARY KEY (target_type, match_key)
);
CREATE TABLE IF NOT EXISTS revoked_certs (
  device_id  TEXT PRIMARY KEY,
  revoked_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS server_keys (
  key_id     TEXT PRIMARY KEY,
  public_key BLOB NOT NULL,
  valid_to   INTEGER
);
CREATE TABLE IF NOT EXISTS policy (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS routes (
  id           TEXT PRIMARY KEY,
  ref          TEXT NOT NULL,
  name         TEXT NOT NULL,
  fare_mode    TEXT NOT NULL CHECK (fare_mode IN ('FLAT','STOP_COUNT')),
  exit_methods TEXT NOT NULL,
  ticket_price INTEGER
);
CREATE TABLE IF NOT EXISTS route_stops (
  route_id  TEXT NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  direction TEXT NOT NULL CHECK (direction IN ('OUT','BACK')),
  seq       INTEGER NOT NULL,
  stop_id   TEXT NOT NULL,
  name      TEXT NOT NULL,
  lat       REAL NOT NULL,
  lng       REAL NOT NULL,
  PRIMARY KEY (route_id, direction, seq)
);
CREATE TABLE IF NOT EXISTS planned_trips (
  id             TEXT PRIMARY KEY,
  direction      TEXT NOT NULL CHECK (direction IN ('OUT','BACK')),
  departure_at   INTEGER NOT NULL,
  arrival_at     INTEGER
);
CREATE TABLE IF NOT EXISTS vehicle_schedule (
  route_id TEXT NOT NULL REFERENCES routes(id),
  start_at INTEGER NOT NULL,
  end_at   INTEGER NOT NULL,
  PRIMARY KEY (route_id, start_at)
);
CREATE TABLE IF NOT EXISTS device_state (
  id              INTEGER PRIMARY KEY CHECK (id = 1),
  last_seq        INTEGER NOT NULL DEFAULT 0,
  last_hmac       BLOB,
  clock_offset_ms INTEGER NOT NULL DEFAULT 0,
  clock_synced_at INTEGER,
  migrated_at     INTEGER
);
INSERT OR IGNORE INTO device_state (id, last_seq, last_hmac, clock_offset_ms, clock_synced_at)
VALUES (1, 0, NULL, 0, NULL);
CREATE TABLE IF NOT EXISTS current_shift (
  id            INTEGER PRIMARY KEY CHECK (id = 1),
  shift_id      TEXT NOT NULL UNIQUE,
  user_id       TEXT NOT NULL,
  user_name     TEXT NOT NULL,
  route_id      TEXT NOT NULL REFERENCES routes(id),
  vehicle_plate TEXT NOT NULL,
  opened_at     INTEGER NOT NULL,
  shift_json    TEXT NOT NULL,
  complete      INTEGER NOT NULL DEFAULT 1,
  base_json     TEXT,
  sale_json     TEXT
);
CREATE TABLE IF NOT EXISTS trips (
  id           TEXT PRIMARY KEY,
  shift_id     TEXT NOT NULL,
  direction    TEXT NOT NULL CHECK (direction IN ('OUT','BACK')),
  started_at   INTEGER NOT NULL,
  ended_at     INTEGER,
  auto_closed  INTEGER NOT NULL DEFAULT 0,
  incident     INTEGER NOT NULL DEFAULT 0,
  current_seq  INTEGER NOT NULL DEFAULT 1,
  stop_source  TEXT NOT NULL DEFAULT 'GPS' CHECK (stop_source IN ('GPS','MANUAL'))
);
CREATE UNIQUE INDEX IF NOT EXISTS one_open_trip ON trips (shift_id) WHERE ended_at IS NULL;
CREATE TABLE IF NOT EXISTS events (
  seq           INTEGER PRIMARY KEY,
  event_id      TEXT NOT NULL UNIQUE,
  kind          TEXT NOT NULL CHECK (kind IN ('SCAN','TRIP_START','TRIP_END')),
  trip_id       TEXT,
  tap           TEXT CHECK (tap IN ('ON','OFF')),
  method        TEXT,
  subject_key   TEXT,
  occurred_at   INTEGER NOT NULL,
  payload       TEXT NOT NULL,
  prev_hmac     BLOB,
  hmac          BLOB NOT NULL,
  pos_result    TEXT CHECK (pos_result IN ('GREEN','RED','YELLOW')),
  cash_amount   INTEGER NOT NULL DEFAULT 0,
  receipt_no    TEXT UNIQUE,
  printed       INTEGER NOT NULL DEFAULT 1,
  send_state    TEXT NOT NULL CHECK (send_state IN ('SENDING','QUEUED','ACKED')),
  attempts      INTEGER NOT NULL DEFAULT 0,
  acked_at      INTEGER,
  server_result TEXT,
  shift_id      TEXT,
  user_id       TEXT NOT NULL DEFAULT '',
  shown         INTEGER NOT NULL DEFAULT 0,
  comp_of       TEXT,
  in_base       INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS events_shift ON events (shift_id);
CREATE INDEX IF NOT EXISTS events_comp ON events (comp_of) WHERE comp_of IS NOT NULL;
CREATE INDEX IF NOT EXISTS events_to_send ON events (seq) WHERE send_state <> 'ACKED';
CREATE INDEX IF NOT EXISTS events_duplicate ON events (trip_id, subject_key, tap);
`;

const MIGRATIONS: Array<{ version: number; sql: string }> = [
  { version: 1, sql: SCHEMA_V1_SQL },
  // Giá vé lẻ theo chiều; NULL thì dùng ticket_price
  { version: 2, sql: "ALTER TABLE routes ADD COLUMN ticket_price_out INTEGER; ALTER TABLE routes ADD COLUMN ticket_price_back INTEGER;" },
];

export async function openSchemaVersion(db: SqliteDb): Promise<number> {
  const row = await db.get<{ user_version: number }>("PRAGMA user_version");
  return Number(row?.user_version ?? 0);
}

/** Thiết lập PRAGMA chuẩn và chạy migration theo user_version trong giao dịch. */
export async function migrateDb(db: SqliteDb): Promise<number> {
  await db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON;");
  let current = await openSchemaVersion(db);
  for (const m of MIGRATIONS) {
    if (m.version <= current) continue;
    await db.transaction(async (tx) => {
      await tx.exec(m.sql);
      await tx.exec(`PRAGMA user_version = ${m.version};`);
    });
    current = m.version;
  }
  return current;
}

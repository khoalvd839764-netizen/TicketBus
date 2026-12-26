import type { Direction, SignedEvent, SyncResponse } from "@ticketbus/api-client";
import { serial } from "./kv";
import type { PosSqliteStore, StoredEventRow } from "./sqliteStore";
import { createRandom, uuid7 } from "./uuid7";

export type Ack = SyncResponse["acks"][number];
export type Send = (events: SignedEvent[]) => Promise<SyncResponse>;

export interface QueueEntry {
  seq: number;
  eventId: string;
  userId: string;
  at: number;
  signed: SignedEvent;
}

export interface FlushResult {
  ok: boolean;
  error: unknown;
  sent: number;
}

const BATCH = 10;

export interface ChainDeps {
  store?: PosSqliteStore;
  send: Send;
  /** Mã cho lượt bù; mặc định tự sinh. */
  newId?: () => string;
  onAck?: (entry: QueueEntry, ack: Ack) => void | Promise<void>;
  onChange?: () => void;
}

const toEntry = (row: StoredEventRow): QueueEntry => ({
  seq: row.seq,
  eventId: row.event_id,
  userId: row.user_id,
  at: row.occurred_at,
  signed: { payload: row.payload, prev_hmac: row.prev_hmac, hmac: row.hmac },
});

/** Chuỗi sự kiện có HMAC và hàng đợi gửi trong SQLite, giữ đúng thứ tự seq. */
export class EventChain {
  private entries: QueueEntry[] = [];
  private acks = new Map<string, Ack>();
  private writing = serial();
  private sending = serial();
  /** Khóa của máy (không phải của người): giữ lại sau đăng xuất để còn ký được lượt bù. */
  private key = "";
  private userId = "";
  private seq = 0;
  private store: PosSqliteStore | null;
  private readonly newId: () => string;

  constructor(private readonly deps: ChainDeps) {
    this.store = deps.store ?? null;
    const random = createRandom(`${Date.now()}|${Math.random()}|${Math.random()}`);
    this.newId = deps.newId ?? (() => uuid7(random));
  }

  attachStore(store: PosSqliteStore): void {
    this.store = store;
  }

  private get db(): PosSqliteStore {
    if (!this.store) throw new Error("Chưa mở được dữ liệu trên máy.");
    return this.store;
  }

  async load(): Promise<void> {
    await this.db.recoverSendingEvents();
    const st = await this.db.getDeviceState();
    this.entries = (await this.db.getQueuedEvents(100_000)).map(toEntry);
    this.seq = st.lastSeq;
  }

  setKey(hmacKey: string): void {
    this.key = hmacKey;
  }

  /** Gắn người dùng và khóa HMAC sau khi đăng nhập. */
  bind(userId: string, hmacKey: string, server?: { last_seq: number; last_hmac: string } | null): Promise<void> {
    this.userId = userId;
    this.key = hmacKey;
    return this.writing(async () => {
      // Máy mất dữ liệu cục bộ: đếm tiếp theo server, nếu không server từ chối vì trùng seq.
      if (server && !this.entries.length) await this.db.syncChainFromServerIfEmpty(server.last_seq, server.last_hmac);
      this.seq = (await this.db.getDeviceState()).lastSeq;
    });
  }

  unbind(): void {
    this.userId = "";
  }

  get lastSeq(): number {
    return this.seq;
  }

  /** Sự kiện của người đang đăng nhập còn chờ gửi. */
  pending(): QueueEntry[] {
    return this.userId ? this.entries.filter((e) => e.userId === this.userId) : [];
  }

  pendingAll(): number {
    return this.entries.length;
  }

  ackOf(eventId: string): Ack | null {
    return this.acks.get(eventId) ?? null;
  }

  /** Ký và lưu xong mới trả về. Gọi lại cùng event_id thì không ghi thêm. */
  append(
    body: { event_id: string } & Record<string, unknown>,
    now: number = Date.now(),
    opts: { subjectKey?: string | null; sendState?: "SENDING" | "QUEUED"; shown?: boolean } = {},
  ): Promise<QueueEntry & { existed?: boolean }> {
    return this.writing(async () => {
      if (!this.userId || !this.key) throw new Error("Chưa có khóa máy, hãy đăng nhập lại.");
      const { event_id, ...rest } = body;
      const kind = rest.kind === "TRIP_START" || rest.kind === "TRIP_END" ? rest.kind : "SCAN";
      const posResult = rest.pos_result === "GREEN" || rest.pos_result === "RED" || rest.pos_result === "YELLOW" ? rest.pos_result : null;
      const row = await this.db.appendEventTx({
        eventId: event_id,
        kind,
        tripId: typeof rest.trip_id === "string" ? rest.trip_id : null,
        tap: rest.tap === "ON" || rest.tap === "OFF" ? rest.tap : null,
        method: typeof rest.method === "string" ? rest.method : null,
        subjectKey: opts.subjectKey ?? null,
        occurredAt: now,
        buildPayload: (seq) => JSON.stringify({ event_id, seq, occurred_at: now, ...rest }),
        hmacKey: this.key,
        posResult,
        cashAmount: typeof rest.cash_amount === "number" ? rest.cash_amount : 0,
        receiptNo: typeof rest.receipt_no === "string" ? rest.receipt_no : null,
        sendState: opts.sendState ?? "QUEUED",
        shiftId: typeof rest.shift_id === "string" ? rest.shift_id : null,
        userId: this.userId,
        shown: opts.shown ?? posResult === "GREEN",
        direction: (rest.direction as Direction | undefined) ?? null,
        incident: rest.incident === true,
      });
      const entry = toEntry(row);
      if (row.existed) return { ...entry, existed: true };
      this.seq = row.seq;
      this.entries.push(entry);
      this.deps.onChange?.();
      return entry;
    });
  }

  /**
   * Sắp hiện Xanh khi server chưa trả lời: ghi dấu trước. Ack đã xử lý xong thì trả về ack để hiện theo server.
   * Cùng hàng với việc xử lý ack nên không lọt kẽ.
   */
  claimShown(eventId: string): Promise<Ack | null> {
    return this.writing(async () => {
      const ack = this.ackOf(eventId);
      if (!ack) await this.db.markShown(eventId);
      return ack;
    });
  }

  /** Gửi lần lượt theo seq tới khi hết hoặc gặp lỗi; lỗi gì thì sự kiện vẫn nằm trong hàng đợi. */
  flush(): Promise<FlushResult> {
    return this.drain(this.deps.send, () => this.pending());
  }

  /** Máy đã thu hồi: gửi lượt của mọi người bằng token riêng. */
  flushAll(send: Send): Promise<FlushResult> {
    return this.drain(send, () => this.entries);
  }

  private drain(send: Send, queue: () => QueueEntry[]): Promise<FlushResult> {
    return this.sending(async () => {
      let sent = 0;
      for (;;) {
        const batch = queue().slice(0, BATCH);
        if (!batch.length) return { ok: true, error: null, sent };
        let res: SyncResponse;
        try {
          res = await send(batch.map((e) => e.signed));
        } catch (error) {
          return { ok: false, error, sent };
        }
        let removed = 0;
        for (const entry of batch) {
          const ack = res.acks.find((a) => a.event_id === entry.eventId);
          if (!ack) break;
          await this.remove(entry, ack);
          removed += 1;
          await this.deps.onAck?.(entry, ack);
        }
        sent += removed;
        this.deps.onChange?.();
        if (removed < batch.length) return { ok: false, error: null, sent };
      }
    });
  }

  private remove(entry: QueueEntry, ack: Ack): Promise<void> {
    return this.writing(async () => {
      const extra = await this.db.ackEvent(entry.eventId, ack, this.key ? { newId: this.newId, hmacKey: this.key } : null);
      this.entries = this.entries.filter((e) => e.eventId !== entry.eventId);
      if (extra) {
        this.entries.push(toEntry(extra));
        this.seq = extra.seq;
      }
      this.acks.set(ack.event_id, ack);
      if (this.acks.size > 200) this.acks.delete(this.acks.keys().next().value as string);
    });
  }
}

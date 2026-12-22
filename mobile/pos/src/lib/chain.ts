import type { SignedEvent, SyncResponse } from "@ticketbus/api-client";
import { hmacSha256Base64, sha256Hex } from "./hmac";
import { delLong, readJson, serial, writeJson, type KV } from "./kv";

export type Ack = SyncResponse["acks"][number];

export interface QueueEntry {
  seq: number;
  eventId: string;
  userId: string;
  at: number;
  signed: SignedEvent;
}

interface Meta {
  /** Nhận biết khóa máy; khóa mới thì chuỗi mới. */
  keyTag: string;
  seq: number;
  lastHmac: string | null;
  /** Số thứ tự nhỏ nhất còn có thể đang chờ. */
  head: number;
}

export interface FlushResult {
  ok: boolean;
  error: unknown;
  sent: number;
}

const META = "tb_pos_chain";
const entryKey = (seq: number) => `tb_pos_q_${seq}`;
const BATCH = 10;

export interface ChainDeps {
  kv: KV;
  send: (events: SignedEvent[]) => Promise<SyncResponse>;
  onAck?: (entry: QueueEntry, ack: Ack) => void | Promise<void>;
  onChange?: () => void;
}

/** Chuỗi sự kiện có HMAC và hàng đợi gửi, giữ đúng thứ tự seq. */
export class EventChain {
  private meta: Meta = { keyTag: "", seq: 0, lastHmac: null, head: 1 };
  private entries: QueueEntry[] = [];
  private acks = new Map<string, Ack>();
  private writing = serial();
  private sending = serial();
  private key = "";
  private userId = "";

  constructor(private readonly deps: ChainDeps) {}

  async load(): Promise<void> {
    const meta = await readJson<Meta>(this.deps.kv, META);
    if (!meta) return;
    const entries: QueueEntry[] = [];
    // seq + 1: sự kiện đã ghi nhưng app tắt trước khi kịp ghi meta
    for (let seq = meta.head; seq <= meta.seq + 1; seq += 1) {
      const e = await readJson<QueueEntry>(this.deps.kv, entryKey(seq));
      if (e) entries.push(e);
    }
    const last = entries[entries.length - 1];
    if (last && last.seq > meta.seq) {
      meta.seq = last.seq;
      meta.lastHmac = last.signed.hmac;
    }
    this.meta = meta;
    this.entries = entries;
  }

  /** Gắn người dùng và khóa HMAC sau khi đăng nhập. */
  bind(userId: string, hmacKey: string, server?: { last_seq: number; last_hmac: string } | null): Promise<void> {
    this.userId = userId;
    this.key = hmacKey;
    const keyTag = sha256Hex(hmacKey).slice(0, 16);
    return this.writing(async () => {
      const before = this.meta;
      if (this.meta.keyTag !== keyTag) {
        // Khóa mới: chuỗi mới. Sự kiện cũ còn chờ vẫn giữ nguyên chữ ký đã ký.
        const head = this.entries.length ? this.meta.head : 1;
        this.meta = { keyTag, seq: this.entries.length ? this.meta.seq : 0, lastHmac: null, head };
      }
      // Máy mất dữ liệu cục bộ: đếm tiếp theo server, nếu không server từ chối vì trùng seq.
      if (server && !this.entries.length && server.last_seq > this.meta.seq) {
        this.meta = { ...this.meta, seq: server.last_seq, lastHmac: server.last_hmac, head: server.last_seq + 1 };
      }
      if (this.meta !== before) await writeJson(this.deps.kv, META, this.meta);
    });
  }

  unbind(): void {
    this.userId = "";
    this.key = "";
  }

  get lastSeq(): number {
    return this.meta.seq;
  }

  /** Sự kiện của người đang đăng nhập còn chờ gửi. */
  pending(): QueueEntry[] {
    return this.entries.filter((e) => e.userId === this.userId);
  }

  pendingAll(): number {
    return this.entries.length;
  }

  ackOf(eventId: string): Ack | null {
    return this.acks.get(eventId) ?? null;
  }

  /** Ký và lưu xong mới trả về. Gọi lại cùng event_id đang chờ thì không ghi thêm. */
  append(body: { event_id: string } & Record<string, unknown>, now: number = Date.now()): Promise<QueueEntry> {
    return this.writing(async () => {
      if (!this.key) throw new Error("Chưa có khóa máy, hãy đăng nhập lại.");
      const existing = this.entries.find((e) => e.eventId === body.event_id);
      if (existing) return existing;
      const seq = this.meta.seq + 1;
      const { event_id, ...rest } = body;
      const payload = JSON.stringify({ event_id, seq, occurred_at: now, ...rest });
      const prev = this.meta.lastHmac;
      const signed: SignedEvent = { payload, prev_hmac: prev, hmac: hmacSha256Base64(this.key, prev, payload) };
      const entry: QueueEntry = { seq, eventId: event_id, userId: this.userId, at: now, signed };
      const meta = { ...this.meta, seq, lastHmac: signed.hmac, head: this.entries[0]?.seq ?? seq };
      await writeJson(this.deps.kv, entryKey(seq), entry);
      await writeJson(this.deps.kv, META, meta);
      this.meta = meta;
      this.entries.push(entry);
      this.deps.onChange?.();
      return entry;
    });
  }

  /** Gửi lần lượt theo seq tới khi hết hoặc gặp lỗi; lỗi gì thì sự kiện vẫn nằm trong hàng đợi. */
  flush(): Promise<FlushResult> {
    return this.sending(async () => {
      let sent = 0;
      for (;;) {
        const batch = this.pending().slice(0, BATCH);
        if (!batch.length) return { ok: true, error: null, sent };
        let res: SyncResponse;
        try {
          res = await this.deps.send(batch.map((e) => e.signed));
        } catch (error) {
          return { ok: false, error, sent };
        }
        let removed = 0;
        for (const entry of batch) {
          const ack = res.acks.find((a) => a.event_id === entry.eventId);
          if (!ack) break;
          await this.remove(entry);
          this.remember(ack);
          removed += 1;
          await this.deps.onAck?.(entry, ack);
        }
        sent += removed;
        this.deps.onChange?.();
        if (removed < batch.length) return { ok: false, error: null, sent };
      }
    });
  }

  private remember(ack: Ack) {
    this.acks.set(ack.event_id, ack);
    if (this.acks.size > 200) this.acks.delete(this.acks.keys().next().value as string);
  }

  private remove(entry: QueueEntry): Promise<void> {
    return this.writing(async () => {
      this.entries = this.entries.filter((e) => e !== entry);
      this.meta = { ...this.meta, head: this.entries[0]?.seq ?? this.meta.seq + 1 };
      await writeJson(this.deps.kv, META, this.meta);
      await delLong(this.deps.kv, entryKey(entry.seq));
    });
  }
}

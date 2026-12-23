/**
 * Đọc UID thẻ NFC. Chép đúng logic `mobile/pos/src/lib/nfc.ts` (registerTagEvent, cách chuẩn hóa UID)
 * để UID ở quầy cùng dạng với UID máy soát vé đọc. Sửa một bên phải sửa bên kia.
 */
export interface NfcReader {
  isEnabled(): Promise<boolean>;
  /** false: máy không có NFC, đang tắt, hoặc đang đọc dở. */
  start(onCardUid: (uid: string) => void): Promise<boolean>;
  stop(): Promise<void>;
}

interface NativeNfcTag {
  id?: string | number[];
}

interface NativeNfcManager {
  isSupported(): Promise<boolean>;
  isEnabled(): Promise<boolean>;
  start(): Promise<void>;
  registerTagEvent(): Promise<void>;
  unregisterTagEvent(): Promise<void>;
  setEventListener(event: string, listener: ((tag: NativeNfcTag) => void) | null): void;
  NfcEvents?: { DiscoverTag: string };
}

function loadNativeNfc(): NativeNfcManager | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("react-native-nfc-manager");
    const mgr = (mod?.default ?? mod) as NativeNfcManager | undefined;
    if (mgr && typeof mgr.isSupported === "function") return mgr;
    return null;
  } catch {
    return null;
  }
}

export function normalizeUid(id: NativeNfcTag["id"]): string | null {
  if (!id) return null;
  if (typeof id === "string") return id.replace(/[:\s-]/g, "").toUpperCase() || null;
  if (Array.isArray(id)) {
    return id.map((b) => (b & 0xff).toString(16).padStart(2, "0")).join("").toUpperCase() || null;
  }
  return null;
}

function serial() {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(job: () => Promise<T>): Promise<T> => {
    const next = tail.then(job, job);
    tail = next.catch(() => undefined);
    return next;
  };
}

/** `start` và `stop` xếp hàng, nên rời màn trước khi bật xong vẫn tắt được. */
export function createNfcReader(load: () => NativeNfcManager | null = loadNativeNfc): NfcReader {
  let active: NativeNfcManager | null = null;
  const queue = serial();
  const event = (nfc: NativeNfcManager) => nfc.NfcEvents?.DiscoverTag ?? "NfcManagerDiscoverTag";
  return {
    async isEnabled(): Promise<boolean> {
      try {
        const nfc = load();
        return Boolean(nfc && (await nfc.isSupported()) && (await nfc.isEnabled()));
      } catch {
        return false;
      }
    },
    start(onCardUid) {
      return queue(async () => {
        try {
          const nfc = load();
          if (!nfc || active || !(await nfc.isSupported()) || !(await nfc.isEnabled())) return false;
          await nfc.start();
          nfc.setEventListener(event(nfc), (tag) => {
            const uid = normalizeUid(tag?.id);
            if (uid) onCardUid(uid);
          });
          await nfc.registerTagEvent();
          active = nfc;
          return true;
        } catch {
          return false;
        }
      });
    },
    stop() {
      return queue(async () => {
        const nfc = active;
        active = null;
        if (!nfc) return;
        try {
          nfc.setEventListener(event(nfc), null);
          await nfc.unregisterTagEvent();
        } catch {
          // Bỏ qua khi tắt
        }
      });
    },
  };
}

export const NFC_TIMEOUT_MS = 20_000;

/** Chờ đúng một thẻ, có hạn. Trả hàm hủy; hủy rồi thì không gọi lại gì nữa. */
export function waitForCard(
  reader: NfcReader,
  on: { card: (uid: string) => void; fail: (reason: "unavailable" | "timeout") => void },
  timeoutMs = NFC_TIMEOUT_MS,
): () => void {
  let done = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const finish = () => {
    if (done) return false;
    done = true;
    clearTimeout(timer);
    void reader.stop();
    return true;
  };
  void reader
    .start((uid) => {
      if (finish()) on.card(uid);
    })
    .then((started) => {
      if (done) return;
      if (!started) {
        if (finish()) on.fail("unavailable");
        return;
      }
      timer = setTimeout(() => {
        if (finish()) on.fail("timeout");
      }, timeoutMs);
    });
  return () => void finish();
}

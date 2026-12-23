import { serial } from "./kv";

/**
 * Giao diện đọc thẻ NFC cho POS và đầu đọc cửa ra (FE05 -> FE11 dùng lại).
 * Chưa có thiết bị NFC thật để kiểm thử; máy không có NFC vẫn chạy bình thường với nút giả lập.
 */

export interface NfcReader {
  isSupported(): Promise<boolean>;
  start(onCardUid: (uid: string) => void): Promise<void>;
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

function normalizeUid(id: NativeNfcTag["id"]): string | null {
  if (!id) return null;
  if (typeof id === "string") return id.replace(/[:\s-]/g, "").toUpperCase() || null;
  if (Array.isArray(id)) {
    return id.map((b) => (b & 0xff).toString(16).padStart(2, "0")).join("").toUpperCase() || null;
  }
  return null;
}

/** `start` và `stop` xếp hàng, nên rời màn trước khi bật xong vẫn tắt được. Không hỏi người dùng gì. */
export function createNfcReader(load: () => NativeNfcManager | null = loadNativeNfc): NfcReader {
  let active: NativeNfcManager | null = null;
  const queue = serial();
  const event = (nfc: NativeNfcManager) => nfc.NfcEvents?.DiscoverTag ?? "NfcManagerDiscoverTag";
  return {
    async isSupported(): Promise<boolean> {
      try {
        return (await load()?.isSupported()) ?? false;
      } catch {
        return false;
      }
    },
    start(onCardUid: (uid: string) => void): Promise<void> {
      return queue(async () => {
        try {
          const nfc = load();
          if (!nfc || active || !(await nfc.isSupported()) || !(await nfc.isEnabled())) return;
          await nfc.start();
          nfc.setEventListener(event(nfc), (tag) => {
            const uid = normalizeUid(tag?.id);
            if (uid) onCardUid(uid);
          });
          await nfc.registerTagEvent();
          active = nfc;
        } catch {
          // Không đọc được NFC thì màn quét vẫn chạy bằng QR
        }
      });
    },
    stop(): Promise<void> {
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

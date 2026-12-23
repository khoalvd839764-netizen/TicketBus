import { Audio } from "expo-av";

/* eslint-disable @typescript-eslint/no-require-imports -- Metro nạp tệp âm thanh bằng require */
const FILES = {
  GREEN: require("../../assets/sounds/green.wav"),
  RED: require("../../assets/sounds/red.wav"),
  YELLOW: require("../../assets/sounds/yellow.wav"),
  EXIT_SIGNAL: require("../../assets/sounds/exit_signal.wav"),
} as const;

const loaded: Partial<Record<keyof typeof FILES, Promise<Audio.Sound>>> = {};

/** Âm báo kết quả quét. Lỗi âm thanh không được chặn luồng soát vé. */
export function playResult(color: keyof typeof FILES): void {
  void (async () => {
    try {
      loaded[color] ??= Audio.Sound.createAsync(FILES[color]).then((r) => r.sound);
      await (await loaded[color]).replayAsync();
    } catch {
      delete loaded[color];
    }
  })();
}

/** Âm báo riêng khi hành khách bấm xuống xe trên ứng dụng (khác Xanh/Đỏ/Vàng). */
export function playExitSignal(): void {
  playResult("EXIT_SIGNAL");
}

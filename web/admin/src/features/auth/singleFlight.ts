/** Khi đang chạy thì lời gọi sau bị bỏ, để bấm đúp không gửi hai yêu cầu. */
export function createSingleFlight(onBusy: (busy: boolean) => void) {
  let running = false;
  return async function run<T>(fn: () => Promise<T>): Promise<T | undefined> {
    if (running) return undefined;
    running = true;
    onBusy(true);
    try {
      return await fn();
    } finally {
      running = false;
      onBusy(false);
    }
  };
}

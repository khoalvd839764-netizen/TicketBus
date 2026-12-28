/** Đánh dấu màn đăng nhập App Quầy đã chạy logo động một lần trong lần mở app hiện tại. */
let played = false;

export function hasCounterIntroPlayed(): boolean {
  return played;
}

export function markCounterIntroPlayed(): void {
  played = true;
}

/** Đánh dấu màn đăng nhập đã chạy logo động một lần trong lần mở app hiện tại. */
let played = false;

export function hasPhoneIntroPlayed(): boolean {
  return played;
}

export function markPhoneIntroPlayed(): void {
  played = true;
}

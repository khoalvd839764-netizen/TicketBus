/** Đánh dấu màn đăng nhập App Nhân viên đã chạy logo động một lần trong lần mở app hiện tại. */
let played = false;

export function hasStaffIntroPlayed(): boolean {
  return played;
}

export function markStaffIntroPlayed(): void {
  played = true;
}

import { serial } from "./kv";

/**
 * Android chỉ hiện một hộp thoại quyền tại một thời điểm và lặng lẽ từ chối cái thứ hai.
 * Camera và vị trí cùng cần khi vào màn quét, nên mọi lần xin quyền xếp hàng ở đây.
 */
export const askPermission = serial();

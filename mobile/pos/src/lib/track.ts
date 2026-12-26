export interface Point {
  x: number;
  y: number;
}
export interface Size {
  width: number;
  height: number;
}

/**
 * Đổi góc mã QR từ tọa độ ảnh camera sang tọa độ khung xem trên màn hình.
 * Ảnh camera phủ kín khung xem (cover), phần thừa bị cắt đều hai bên.
 */
export function mapCorners(corners: Point[], image: Size, view: Size, portrait: boolean): Point[] {
  const long = Math.max(image.width, image.height);
  const short = Math.min(image.width, image.height);
  if (!short || !view.width || !view.height) return [];
  // Cảm biến báo cỡ ảnh nằm ngang; góc mã thì đã xoay theo màn hình
  const w = portrait ? short : long;
  const h = portrait ? long : short;
  const scale = Math.max(view.width / w, view.height / h);
  const dx = (view.width - w * scale) / 2;
  const dy = (view.height - h * scale) / 2;
  return corners.map((p) => ({ x: p.x * scale + dx, y: p.y * scale + dy }));
}

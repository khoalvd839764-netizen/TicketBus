/**
 * Phần thuần của màn tìm đường (docs/04-functions/journey-planning.md).
 * Không phụ thuộc React Native để test được bằng node:test.
 */
import type { LatLngPoint } from "@ticketbus/api-client";

export interface PickedPlace {
  name: string;
  point: LatLngPoint;
}

export interface PlaceField {
  text: string;
  picked: PickedPlace | null;
  /** Chữ do người dùng gõ; chỉ khi đó mới tìm gợi ý. */
  typed: boolean;
}

export const EMPTY_FIELD: PlaceField = { text: "", picked: null, typed: false };

/** Gõ khác tên điểm đã chọn thì bỏ điểm đó. */
export function typeInField(field: PlaceField, text: string): PlaceField {
  if (text === field.text) return field;
  return { text, picked: null, typed: true };
}

/** Chọn từ gợi ý, vị trí hiện tại hoặc chấm bản đồ. */
export const pickInField = (place: PickedPlace): PlaceField => ({ text: place.name, picked: place, typed: false });

export function placeQuery(field: PlaceField): string | null {
  const q = field.text.trim();
  return field.typed && q.length >= 2 ? q : null;
}

/** Chỉ nhận câu trả lời của lần gọi mới nhất; `cancel` khi rời màn hoặc bỏ lượt đang chạy. */
export function createLatest() {
  let current = 0;
  return {
    next: () => {
      const mine = ++current;
      return () => mine === current;
    },
    cancel: () => {
      current += 1;
    },
  };
}

export function formatDistance(meters: number): string {
  const m = Math.round(meters);
  return m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1).replace(".", ",")} km`;
}

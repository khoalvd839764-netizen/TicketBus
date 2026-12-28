export interface LayoutInfo {
  /** Cạnh ngắn của cửa sổ >= 600dp (máy tính bảng). */
  tablet: boolean;
  /** Rộng >= 840dp và đang nằm ngang. */
  wide: boolean;
}

export function computeLayout(width: number, height: number): LayoutInfo {
  const shortSide = Math.min(width, height);
  return {
    tablet: shortSide >= 600,
    wide: width >= 840 && width > height,
  };
}

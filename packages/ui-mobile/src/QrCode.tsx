import React, { useMemo } from "react";
import qrcode from "qrcode-generator";
import Svg, { Path, Rect } from "react-native-svg";

/** Mã QR thật, máy quét đọc được. Luôn đen trên trắng, chừa lề 4 ô theo chuẩn. */
export function QrCode({
  value,
  size,
  errorCorrection = "M",
  accessibilityLabel = "Mã QR",
}: {
  value: string;
  size: number;
  errorCorrection?: "L" | "M" | "Q" | "H";
  accessibilityLabel?: string;
}) {
  const { cells, path } = useMemo(() => {
    const qr = qrcode(0, errorCorrection);
    qr.addData(value);
    qr.make();
    const count = qr.getModuleCount();
    let d = "";
    for (let r = 0; r < count; r += 1) {
      for (let c = 0; c < count; c += 1) {
        if (!qr.isDark(r, c)) continue;
        let end = c;
        while (end + 1 < count && qr.isDark(r, end + 1)) end += 1;
        d += `M${c + 4} ${r + 4}h${end - c + 1}v1h-${end - c + 1}z`;
        c = end;
      }
    }
    return { cells: count + 8, path: d };
  }, [value, errorCorrection]);

  return (
    <Svg width={size} height={size} viewBox={`0 0 ${cells} ${cells}`} accessibilityLabel={accessibilityLabel}>
      <Rect width={cells} height={cells} fill="#FFFFFF" />
      <Path d={path} fill="#000000" />
    </Svg>
  );
}

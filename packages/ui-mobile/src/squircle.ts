/** Đường viền chữ nhật bo góc mượt, cùng cách tính với "corner smoothing" của Figma. */
export function squirclePath(width: number, height: number, radius: number, smoothing: number): string {
  const limit = Math.min(width, height) / 2;
  const r = Math.min(radius, limit);
  const s = Math.min(smoothing, Math.max(0, limit / r - 1));
  const p = Math.min((1 + s) * r, limit);
  const rad = (deg: number) => (deg * Math.PI) / 180;

  const arc = 90 * (1 - s);
  const arcLength = Math.sin(rad(arc / 2)) * r * Math.SQRT2;
  const alpha = (90 - arc) / 2;
  const p3 = r * Math.tan(rad(alpha / 2));
  const beta = 45 * s;
  const c = p3 * Math.cos(rad(beta));
  const d = c * Math.tan(rad(beta));
  const b = (p - arcLength - c - d) / 3;
  const a = 2 * b;

  return [
    `M ${width - p} 0`,
    `c ${a} 0 ${a + b} 0 ${a + b + c} ${d}`,
    `a ${r} ${r} 0 0 1 ${arcLength} ${arcLength}`,
    `c ${d} ${c} ${d} ${b + c} ${d} ${a + b + c}`,
    `L ${width} ${height - p}`,
    `c 0 ${a} 0 ${a + b} ${-d} ${a + b + c}`,
    `a ${r} ${r} 0 0 1 ${-arcLength} ${arcLength}`,
    `c ${-c} ${d} ${-(b + c)} ${d} ${-(a + b + c)} ${d}`,
    `L ${p} ${height}`,
    `c ${-a} 0 ${-(a + b)} 0 ${-(a + b + c)} ${-d}`,
    `a ${r} ${r} 0 0 1 ${-arcLength} ${-arcLength}`,
    `c ${-d} ${-c} ${-d} ${-(b + c)} ${-d} ${-(a + b + c)}`,
    `L 0 ${p}`,
    `c 0 ${-a} 0 ${-(a + b)} ${d} ${-(a + b + c)}`,
    `a ${r} ${r} 0 0 1 ${arcLength} ${-arcLength}`,
    `c ${c} ${-d} ${b + c} ${-d} ${a + b + c} ${-d}`,
    "Z",
  ].join(" ");
}

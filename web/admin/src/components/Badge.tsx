import React from "react";
import { Icon, type IconName } from "./Icon";

export type BadgeTone = "tot" | "cho" | "xau" | "trung-tinh";

/** Hình đi kèm màu để người mù màu vẫn phân biệt được; nhãn trung tính không cần. */
const ICONS: Partial<Record<BadgeTone, IconName>> = { tot: "check", cho: "clock", xau: "warn" };

export function Badge({
  tone,
  plain = false,
  children,
}: {
  tone: BadgeTone;
  /** Nhãn chỉ gọi tên loại, không báo trạng thái: bỏ hình. */
  plain?: boolean;
  children: React.ReactNode;
}) {
  const icon = plain ? undefined : ICONS[tone];
  return (
    <span className={`tb-badge tb-badge--${tone}`}>
      {icon && <Icon name={icon} size={13} />}
      {children}
    </span>
  );
}

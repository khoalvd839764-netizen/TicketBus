import React, { useLayoutEffect, useRef } from "react";
import { groupDigits } from "../features/format";

type Props = Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type"> & {
  /** Chỉ gồm chữ số, không dấu tách. */
  value: string;
  onChange: (digits: string) => void;
};

/** Ô nhập tiền: hiện dấu chấm hàng nghìn ngay khi gõ, trả ra chuỗi chữ số. */
export function MoneyInput({ value, onChange, placeholder, ...rest }: Props) {
  const ref = useRef<HTMLInputElement>(null);
  /** Số chữ số đứng trước con trỏ, để sửa giữa chừng không bị nhảy về cuối. */
  const caret = useRef<number | null>(null);
  const shown = groupDigits(value);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || caret.current === null) return;
    let left = caret.current;
    let at = 0;
    while (at < shown.length && left > 0) if (/\d/.test(shown[at++])) left--;
    el.setSelectionRange(at, at);
    caret.current = null;
  });

  return (
    <input
      {...rest}
      ref={ref}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      value={shown}
      placeholder={placeholder === undefined ? undefined : groupDigits(placeholder)}
      onChange={(e) => {
        const typed = e.target.value;
        caret.current = typed.slice(0, e.target.selectionStart ?? typed.length).replace(/\D/g, "").length;
        onChange(typed.replace(/\D/g, ""));
      }}
    />
  );
}

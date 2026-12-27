import React from "react";

export interface CardOption<V extends string> {
  value: V;
  title: string;
  desc?: string;
}

/** Thẻ chọn một (radio thật): Tab vào nhóm, phím mũi tên đổi lựa chọn. */
export function RadioCards<V extends string>({
  name,
  legend,
  options,
  value,
  onChange,
  disabled = false,
  variant = "card",
}: {
  name: string;
  legend: string;
  options: CardOption<V>[];
  value: V | "";
  onChange: (value: V) => void;
  disabled?: boolean;
  variant?: "card" | "pill";
}) {
  return (
    <fieldset className="tb-fieldset" disabled={disabled}>
      <legend className="tb-legend">{legend}</legend>
      <div className={variant === "pill" ? "tb-pill-row" : "tb-option-list"}>
        {options.map((opt) => {
          const on = opt.value === value;
          const base = variant === "pill" ? "tb-pill" : "tb-option";
          return (
            <label key={opt.value} className={`${base} ${on ? `${base}--on` : ""}`}>
              <input
                type="radio"
                name={name}
                value={opt.value}
                checked={on}
                onChange={() => onChange(opt.value)}
              />
              <span>
                <span className="tb-option-title">{opt.title}</span>
                {opt.desc ? <span className="tb-option-desc">{opt.desc}</span> : null}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

export function CheckCard({
  title,
  desc,
  checked,
  onChange,
}: {
  title: string;
  desc: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className={`tb-option tb-option--check ${checked ? "tb-option--on" : ""}`}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <span className="tb-option-title">{title}</span>
        <span className="tb-option-desc">{desc}</span>
      </span>
    </label>
  );
}

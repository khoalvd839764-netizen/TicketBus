import React from "react";

/** Ô lọc gọn một hàng; nhãn ẩn cho trình đọc màn hình, giữ bố cục theo khung. */
export function FilterBar({
  searchValue,
  onSearchChange,
  searchPlaceholder = "Tìm theo họ tên hoặc số điện thoại",
  children,
}: {
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="tb-filter-bar" role="search">
      {onSearchChange ? (
        <input
          type="search"
          aria-label="Tìm kiếm"
          className="tb-input tb-input--compact tb-filter-search"
          value={searchValue ?? ""}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder={searchPlaceholder}
        />
      ) : null}
      {children}
    </div>
  );
}

export function FilterSelect<V extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: V;
  onChange: (value: V) => void;
  options: Array<[V, string]>;
}) {
  return (
    <select
      aria-label={label}
      className="tb-select tb-select--compact tb-filter-select"
      value={value}
      onChange={(e) => onChange(e.target.value as V)}
    >
      {options.map(([key, text]) => (
        <option key={key} value={key}>
          {text}
        </option>
      ))}
    </select>
  );
}

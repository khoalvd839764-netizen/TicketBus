import React, { useState } from "react";
import { shortRef } from "../features/format";

/** Hiển thị mã tham chiếu dài rút gọn, bấm để xem đầy đủ. */
export function ShortRef({
  value,
  prefix,
  keep = 8,
}: {
  value: string;
  prefix?: string;
  keep?: number;
}) {
  const [expanded, setExpanded] = useState(false);
  const trimmed = value.trim();
  const needsToggle = trimmed.length > keep + 4;
  const shown = expanded || !needsToggle ? trimmed : shortRef(trimmed, keep);

  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
      <span style={{ wordBreak: expanded ? "break-all" : "normal" }}>
        {prefix ? `${prefix} ` : ""}
        <code style={{ fontFamily: "inherit", fontSize: "inherit" }}>{shown}</code>
      </span>
      {needsToggle ? (
        <button
          type="button"
          className="tb-link-btn"
          style={{ fontSize: 12 }}
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? "Thu gọn" : "Xem đủ"}
        </button>
      ) : null}
    </span>
  );
}

import React from "react";

export type BadgeTone = "tot" | "cho" | "xau" | "trung-tinh";

export function Badge({ tone, children }: { tone: BadgeTone; children: React.ReactNode }) {
  return <span className={`tb-badge tb-badge--${tone}`}>{children}</span>;
}

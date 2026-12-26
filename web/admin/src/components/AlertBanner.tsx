import React from "react";
import { Icon } from "./Icon";

export function AlertBanner({
  tone = "warn",
  children,
}: {
  tone?: "warn" | "error" | "info" | "ok";
  children: React.ReactNode;
}) {
  return (
    <div className={`tb-alert tb-alert--${tone}`} role={tone === "error" ? "alert" : "status"}>
      <Icon name={tone === "ok" ? "check" : "warn"} size={18} />
      <div>{children}</div>
    </div>
  );
}

export function ReadOnlyBanner({ owner }: { owner: string }) {
  return (
    <div className="tb-readonly-banner" role="note">
      <Icon name="lock" size={16} />
      <span>
        <strong>Chỉ xem.</strong> {owner} chỉnh sửa.
      </span>
    </div>
  );
}

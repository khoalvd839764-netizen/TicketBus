import React, { useEffect } from "react";
import { AuthShell } from "./AuthShell";

const WELCOME_DURATION_MS = 1450;

export function WelcomeSplash({
  name,
  subtitle,
  onDone,
}: {
  name: string;
  subtitle?: string | null;
  onDone: () => void;
}) {
  useEffect(() => {
    const id = window.setTimeout(onDone, WELCOME_DURATION_MS);
    return () => window.clearTimeout(id);
  }, [onDone]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === "Escape" || e.key === " ") onDone();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onDone]);

  return (
    <AuthShell active>
      <div className="tb-welcome" role="status" aria-live="polite">
        <div className="tb-welcome-badge" aria-hidden="true">
          <svg
            className="tb-welcome-check"
            viewBox="0 0 56 56"
            fill="none"
            width="56"
            height="56"
          >
            <circle className="tb-welcome-ring" cx="28" cy="28" r="25" />
            <path className="tb-welcome-tick" d="M17.5 29.5L24.8 36.8L39 21.5" />
          </svg>
        </div>
        <h1 className="tb-welcome-title">
          Chúc bạn có một ngày
          <br />
          làm việc tốt lành
        </h1>
        <p className="tb-welcome-sub">
          {name}
          {subtitle ? ` · ${subtitle}` : ""}
        </p>
        <div className="tb-welcome-ride" aria-hidden="true">
          <img className="tb-welcome-bus" src="/assets/xe-buyt-nho.webp" width={320} height={97} alt="" />
          <div className="tb-welcome-progress">
            <span className="tb-welcome-progress-bar" />
          </div>
        </div>
        <button type="button" className="tb-btn tb-btn--link tb-welcome-skip" onClick={onDone}>
          Vào ngay
        </button>
      </div>
    </AuthShell>
  );
}

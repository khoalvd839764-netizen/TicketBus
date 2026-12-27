import React, { useEffect, useState } from "react";
import { AnimatedLogo, useLogoIntro } from "../../components/AnimatedLogo";

/** Đồng hồ và ngày giờ thực TP.HCM cho màn đăng nhập. */
function LiveClock() {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const time = new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(now);

  const date = new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(now);

  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Ho_Chi_Minh",
      hour: "2-digit",
      hour12: false,
    }).format(now),
  );
  const shift =
    hour >= 5 && hour < 12
      ? "Ca sáng"
      : hour >= 12 && hour < 18
        ? "Ca chiều"
        : hour >= 18 && hour < 22
          ? "Ca tối"
          : "Ca đêm";

  const dateLabel = date.charAt(0).toUpperCase() + date.slice(1);

  return (
    <div className="tb-auth-clock" aria-label={`Giờ TP.HCM ${time}, ${dateLabel}`}>
      <div className="tb-auth-clock-time">{time}</div>
      <div className="tb-auth-clock-meta">
        <span>{dateLabel}</span>
        <span className="tb-auth-clock-sep" aria-hidden="true" />
        <span>{shift}</span>
      </div>
    </div>
  );
}

/** Nền xanh đậm tối giản với 3 đường tuyến mảnh và tín hiệu xe trôi chậm phía sau thẻ Liquid Glass. */
function RoutePulseBackdrop() {
  return (
    <div className="tb-auth-backdrop" aria-hidden="true">
      <div className="tb-auth-ambient" />
      <div className="tb-auth-breath" />
      <svg
        className="tb-route-map"
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
      >
        <g className="tb-route-network">
          <path className="tb-route-line" d="M -40 265 C 280 245, 520 175, 840 230 S 1220 275, 1490 205" />
          <path className="tb-route-line" d="M -40 660 C 260 695, 540 580, 860 620 S 1200 680, 1490 605" />
          <path className="tb-route-line tb-route-line--cross" d="M -40 455 C 340 435, 720 485, 1100 455 S 1340 410, 1490 435" />
        </g>
        <g className="tb-route-ticks">
          <path
            className="tb-route-tick tb-route-tick--1"
            pathLength={100}
            d="M -40 265 C 280 245, 520 175, 840 230 S 1220 275, 1490 205"
          />
          <path
            className="tb-route-tick tb-route-tick--2"
            pathLength={100}
            d="M -40 660 C 260 695, 540 580, 860 620 S 1200 680, 1490 605"
          />
          <path
            className="tb-route-tick tb-route-tick--3"
            pathLength={100}
            d="M -40 455 C 340 435, 720 485, 1100 455 S 1340 410, 1490 435"
          />
        </g>
        <g className="tb-route-stops">
          <circle className="tb-route-stop" cx="633" cy="204" r="3" />
          <circle className="tb-route-stop" cx="1065" cy="252" r="3" />
          <circle className="tb-route-stop" cx="1080" cy="456" r="3.5" />
          <circle className="tb-route-stop" cx="705" cy="609" r="3" />
        </g>
      </svg>
    </div>
  );
}

export type AuthDimLevel = "none" | "soft" | "deep";

export function AuthShell({
  children,
  active = false,
  typing = false,
  dimLevel = "none",
}: {
  children: React.ReactNode;
  active?: boolean;
  typing?: boolean;
  dimLevel?: AuthDimLevel;
}) {
  const intro = useLogoIntro();
  const layoutClasses = [
    "tb-auth-layout",
    active ? "tb-auth-layout--active" : "",
    typing ? "tb-auth-layout--typing" : "",
    dimLevel === "soft" ? "tb-auth-layout--dim-soft" : "",
    dimLevel === "deep" ? "tb-auth-layout--dim-deep" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={layoutClasses}>
      <RoutePulseBackdrop />
      <div className="tb-auth-lights-off" aria-hidden="true" />
      <div className="tb-auth-brand">
        <div className={`tb-auth-brand-inner${intro ? ` tb-logo-intro tb-logo-intro--${intro}` : ""}`}>
          <AnimatedLogo />
          <div className="tb-auth-name">TicketBus</div>
          <p>Quản trị xe buýt TP.HCM</p>
          <LiveClock />
        </div>
      </div>
      <main className="tb-auth-panel" id="main-content">
        <div className="tb-auth-card">
          <div className="tb-auth-card-dim" aria-hidden="true" />
          <div className="tb-auth-card-content">{children}</div>
        </div>
      </main>
    </div>
  );
}

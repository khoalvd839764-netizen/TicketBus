import React, { memo, useEffect, useState } from "react";
import { BODY, COUNTRY, GLASS, GRILLE, ISLANDS, LAMPS, MAINLAND } from "./logoPaths";

const LOGO = "/assets/logo-chinh-512.png";
const DRUM = "/assets/trong-dong-logo.webp";
/** Mạng chậm thì chạy luôn, không giữ khung logo trống. */
const MAX_HOLD_MS = 1500;

/** Mỗi lần mở trang chỉ chạy một lần: các bước đăng nhập đều dựng lại khung chứa logo. */
let played = false;

/** `hold` khi còn chờ ảnh, `play` khi chạy, `null` khi logo đứng yên. */
export function useLogoIntro(): "hold" | "play" | null {
  const [intro, setIntro] = useState<"hold" | "play" | null>(() => (played ? null : "hold"));

  useEffect(() => {
    if (intro !== "hold") return;
    played = true;
    let live = true;
    const start = () => {
      if (live) setIntro("play");
    };
    const id = window.setTimeout(start, MAX_HOLD_MS);
    void Promise.allSettled(
      [LOGO, DRUM].map((src) => {
        const img = new Image();
        img.src = src;
        return img.decode();
      }),
    ).then(start);
    return () => {
      live = false;
      window.clearTimeout(id);
    };
  }, [intro]);

  return intro;
}

/** Logo chính. Đứng yên ở hình cuối; chạy khi nằm trong `.tb-logo-intro` (motion.css). */
export const AnimatedLogo = memo(function AnimatedLogo() {
  return (
    <svg className="tb-logo" viewBox="0 0 512 512" aria-hidden="true">
      <defs>
        <clipPath id="tb-logo-glass">
          <path d={GLASS} />
        </clipPath>
        <clipPath id="tb-logo-land">
          <path d={MAINLAND} />
        </clipPath>
        <clipPath id="tb-logo-rising">
          <rect className="tb-logo-rise" x="90" y="60" width="332" height="336" />
        </clipPath>
        <clipPath id="tb-logo-southward">
          <rect className="tb-logo-south" x="140" y="96" width="160" height="266" />
        </clipPath>
        <clipPath id="tb-logo-sign">
          <rect x="205.5" y="43" width="101" height="11" rx="5.5" />
        </clipPath>
        <radialGradient id="tb-logo-lamp">
          <stop offset="0" className="tb-logo-stop-hot" />
          <stop offset="0.22" className="tb-logo-stop-lamp" stopOpacity="0.75" />
          <stop offset="0.55" className="tb-logo-stop-gold" stopOpacity="0.2" />
          <stop offset="1" className="tb-logo-stop-gold" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="tb-logo-floor">
          <stop offset="0" className="tb-logo-stop-gold" stopOpacity="0.3" />
          <stop offset="1" className="tb-logo-stop-gold" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="tb-logo-ring">
          <stop offset="0.55" className="tb-logo-stop-lamp" stopOpacity="0" />
          <stop offset="0.9" className="tb-logo-stop-lamp" stopOpacity="0.6" />
          <stop offset="1" className="tb-logo-stop-lamp" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="tb-logo-front" x2="0" y2="1">
          <stop offset="0" className="tb-logo-stop-hot" stopOpacity="0" />
          <stop offset="0.6" className="tb-logo-stop-lamp" stopOpacity="0.7" />
          <stop offset="1" className="tb-logo-stop-lamp" stopOpacity="0.15" />
        </linearGradient>
        <linearGradient id="tb-logo-shine">
          <stop offset="0" className="tb-logo-stop-ivory" stopOpacity="0" />
          <stop offset="0.5" className="tb-logo-stop-ivory" stopOpacity="0.2" />
          <stop offset="1" className="tb-logo-stop-ivory" stopOpacity="0" />
        </linearGradient>
      </defs>
      <ellipse className="tb-logo-ground" cx="256" cy="511" rx="250" ry="17" fill="url(#tb-logo-floor)" />
      <g className="tb-logo-bus">
        <g className="tb-logo-dip">
          <image href={LOGO} width="512" height="512" />
          <path className="tb-logo-dark tb-logo-shade" d={BODY} />
          <g clipPath="url(#tb-logo-glass)">
            <rect className="tb-logo-dark" x="90" y="60" width="332" height="336" />
            <g clipPath="url(#tb-logo-rising)">
              <image href={LOGO} width="512" height="512" />
              <g className="tb-logo-drum">
                <image href={DRUM} x="106.75" y="78.75" width="298.5" height="298.5" />
              </g>
              <path className="tb-logo-unlit" d={COUNTRY} />
            </g>
            <g className="tb-logo-idle" fill="url(#tb-logo-ring)">
              {[1, 2, 3].map((n) => (
                <circle key={n} className={`tb-logo-ring tb-logo-ring--${n}`} cx="256" cy="228" r="149" />
              ))}
            </g>
            <g clipPath="url(#tb-logo-southward)">
              <g clipPath="url(#tb-logo-land)">
                <image href={LOGO} width="512" height="512" />
                <rect className="tb-logo-edge" x="140" y="322" width="160" height="40" fill="url(#tb-logo-front)" />
              </g>
            </g>
            <g className="tb-logo-idle">
              <path className="tb-logo-echo" d={MAINLAND} />
            </g>
            {ISLANDS.map((isle, i) => (
              <g key={isle.d} className="tb-logo-isle" style={{ animationDelay: `${2250 + i * 50}ms` }}>
                <circle className="tb-logo-flash" style={{ animationDelay: `${2250 + i * 50}ms` }} cx={isle.cx} cy={isle.cy} r={isle.r} />
                <path className="tb-logo-gold" d={isle.d} />
              </g>
            ))}
            <g className="tb-logo-sheen">
              <rect y="40" width="90" height="380" fill="url(#tb-logo-shine)" transform="skewX(-14)" />
            </g>
          </g>
          <g clipPath="url(#tb-logo-sign)">
            <rect className="tb-logo-sign-off" x="205" y="42" width="102" height="13" />
            <rect className="tb-logo-gold tb-logo-sign-on" x="205" y="42" width="102" height="13" />
          </g>
          <g className="tb-logo-dark tb-logo-lamp-off">
            <circle cx="130.7" cy="430.5" r="16.5" />
            <circle cx="381.3" cy="430.5" r="16.5" />
          </g>
          <g className="tb-logo-beam" fill="url(#tb-logo-lamp)">
            <circle cx="130.5" cy="430.5" r="62" />
            <circle cx="381" cy="430.5" r="62" />
          </g>
          <g className="tb-logo-idle" fill="url(#tb-logo-lamp)">
            <circle className="tb-logo-beat tb-logo-beat--left" cx="130.5" cy="430.5" r="88" />
            <circle className="tb-logo-beat tb-logo-beat--right" cx="381" cy="430.5" r="88" />
          </g>
        </g>
      </g>
    </svg>
  );
});

/** Logo nhỏ cho menu, không có trống đồng (docs/07-ui-ux, mục Logo). */
export const LogoMark = memo(function LogoMark() {
  return (
    <svg viewBox="0 0 512 512" aria-hidden="true">
      <g className="tb-logo-dip">
        <path className="tb-mark-body" d={BODY} />
        <path className="tb-mark-glass" d={GLASS} />
        <path className="tb-logo-gold" d={COUNTRY} />
        <path className="tb-mark-lamps" d={LAMPS} />
        <path className="tb-mark-glass" d={GRILLE} />
      </g>
    </svg>
  );
});

import React, { useEffect, useRef } from "react";

const SIDE = "/assets/xe-buyt-ngang.webp";
const TURN = "/assets/xe-buyt-360.mp4";
const REST_MS = 700;

/** Xe xoay một vòng, bắt đầu và dừng ở góc nhìn hông. Kéo ngang để tự xoay. */
export function Bus360() {
  const video = useRef<HTMLVideoElement>(null);
  const drag = useRef<{ x: number; from: number } | null>(null);
  const touched = useRef(false);
  const replay = useRef(0);

  useEffect(() => {
    const el = video.current;
    // React không ghi thuộc tính muted ra HTML, thiếu nó thì trình duyệt chặn tự chạy.
    if (el) el.muted = true;
    if (el && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      // Không chạy được video thì vẫn còn ảnh xe đứng yên.
      el.play().catch(() => undefined);
    }
    return () => window.clearTimeout(replay.current);
  }, []);

  return (
    <div
      className="tb-bus360"
      aria-hidden="true"
      onPointerDown={(e) => {
        const el = video.current;
        if (!el || !el.duration) return;
        touched.current = true;
        window.clearTimeout(replay.current);
        el.pause();
        drag.current = { x: e.clientX, from: el.currentTime };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const el = video.current;
        if (!drag.current || !el || el.seeking) return;
        const moved = (e.clientX - drag.current.x) / (e.currentTarget.clientWidth || 1);
        const time = (drag.current.from - moved * el.duration) % el.duration;
        el.currentTime = time < 0 ? time + el.duration : time;
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
    >
      <video
        ref={video}
        className="tb-bus360-turn"
        src={TURN}
        poster={SIDE}
        width={960}
        height={480}
        muted
        playsInline
        preload="auto"
        disablePictureInPicture
        onEnded={() => {
          if (touched.current) return;
          replay.current = window.setTimeout(() => {
            void video.current?.play().catch(() => undefined);
          }, REST_MS);
        }}
      />
    </div>
  );
}

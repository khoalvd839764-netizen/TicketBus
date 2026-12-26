import React from "react";
import { useSlow } from "./useSlow";

/** Chờ trong màn: cần gạt nước thay vòng xoay. */
export function Loading() {
  const slow = useSlow();
  return (
    <div className="tb-state-box tb-loading" role="status">
      <svg className="tb-wiper" viewBox="0 0 96 72" aria-hidden="true">
        <rect className="tb-wiper-glass" x="2" y="2" width="92" height="68" rx="20" />
        <path className="tb-wiper-trail" d="M20 36A40 40 0 0 1 76 36" />
        <g className="tb-wiper-arm">
          <path className="tb-wiper-rod" d="M48 64V24" />
          <path className="tb-wiper-blade" d="M48 40V14" />
        </g>
        <circle className="tb-wiper-pin" cx="48" cy="64" r="4" />
      </svg>
      <h2>Đang tải dữ liệu</h2>
      <p>{slow ? "Mạng đang chậm, vẫn đang tải." : "Vui lòng chờ trong giây lát."}</p>
    </div>
  );
}

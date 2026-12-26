import React from "react";
import { useSlow } from "./useSlow";

/** Màn chờ khi mở web: xe buýt nhìn bên hông chạy ngang đoạn đường rồi chạy lại. */
export function Splash() {
  const slow = useSlow();
  return (
    <div className="tb-splash" role="status">
      <div className="tb-road" aria-hidden="true">
        <svg className="tb-bus" viewBox="0 0 280 112">
          <path className="tb-bus-beam" d="M228 68L280 56V96L228 78Z" />
          <rect className="tb-bus-body" x="8" y="10" width="222" height="76" rx="16" />
          {[18, 53, 88, 123].map((x) => (
            <rect key={x} className="tb-bus-glass" x={x} y="24" width="29" height="30" rx="6" />
          ))}
          <rect className="tb-bus-glass" x="158" y="24" width="20" height="56" rx="4" />
          <path className="tb-bus-line" d="M168 24V80" />
          <path className="tb-bus-glass" d="M186 24H214Q224 26 224 40V54H186Z" />
          <path className="tb-bus-line" d="M10 64H156M180 64H229" />
          <rect className="tb-bus-sign" x="96" y="13" width="48" height="6" rx="3" />
          <circle className="tb-bus-lamp" cx="224" cy="73" r="5" />
          {[52, 200].map((x) => (
            <g key={x} className="tb-bus-wheel">
              <circle className="tb-bus-tyre" cx={x} cy="88" r="17" />
              <path className="tb-bus-spoke" d={`M${x - 9} 88H${x + 9}M${x} 79V97`} />
              <circle className="tb-bus-lamp" cx={x} cy="88" r="4" />
            </g>
          ))}
        </svg>
      </div>
      <div className="tb-splash-name">TicketBus</div>
      <p>{slow ? "Máy chủ đang phản hồi chậm, vẫn đang chờ." : "Đang mở phiên làm việc"}</p>
    </div>
  );
}

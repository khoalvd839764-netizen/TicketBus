import React from "react";
import { Bus360 } from "./Bus360";
import { useSlow } from "./useSlow";

/** Màn chờ khi mở web: xe buýt xoay một vòng trên bục rồi dừng ở góc nhìn hông. */
export function Splash() {
  const slow = useSlow();
  return (
    <div className="tb-splash" role="status">
      <Bus360 />
      <div className="tb-splash-name">TicketBus</div>
      <p>{slow ? "Máy chủ đang phản hồi chậm, vẫn đang chờ." : "Đang mở phiên làm việc"}</p>
    </div>
  );
}

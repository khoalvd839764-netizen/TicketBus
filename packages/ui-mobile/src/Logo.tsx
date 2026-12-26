import React from "react";
import { Image } from "react-native";

/** Logo chính, dùng từ 96px. Chỉ đặt trên nền xanh đồng cổ hoặc nền sáng (docs/07-ui-ux). */
export function Logo({ size = 230, onLoadEnd }: { size?: number; onLoadEnd?: () => void }) {
  return (
    <Image
      source={require("../assets/logo-chinh.png")}
      style={{ width: size, height: size }}
      resizeMode="contain"
      onLoadEnd={onLoadEnd}
      accessibilityLabel="Logo TicketBus"
    />
  );
}

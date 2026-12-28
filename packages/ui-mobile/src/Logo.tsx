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

/** Bóng tối chỉ phủ thân xe, cùng khung với Logo để không che tối phần xung quanh. */
export function LogoShade({ size = 230, opacity = 0.72 }: { size?: number; opacity?: number }) {
  return (
    <Image
      source={require("../assets/logo-lop/than-toi.png")}
      style={{ position: "absolute", left: 0, top: 0, width: size, height: size, opacity }}
      resizeMode="contain"
      accessible={false}
      importantForAccessibility="no"
    />
  );
}

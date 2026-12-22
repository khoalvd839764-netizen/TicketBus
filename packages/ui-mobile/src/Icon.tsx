import React from "react";
import { SvgXml } from "react-native-svg";
import { colors } from "@ticketbus/tokens";
import { iconXml, type IconName } from "./icons.generated";

export type { IconName };
export const iconNames = Object.keys(iconXml) as IconName[];

export function Icon({ name, size = 24, color = colors.muc }: { name: IconName; size?: number; color?: string }) {
  return <SvgXml xml={iconXml[name]} width={size} height={size} color={color} />;
}

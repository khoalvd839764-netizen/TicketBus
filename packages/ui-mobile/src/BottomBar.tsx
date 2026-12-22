import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { colors } from "@ticketbus/tokens";
import { Icon, type IconName } from "./Icon";
import { Txt } from "./typography";

export interface BottomBarItem {
  key: string;
  label: string;
  icon: IconName;
  /** Nút tròn màu đồng nổi lên trên thanh (Mã QR của App Hành khách). */
  raised?: boolean;
}

/** Phần thanh dưới cao thêm phía trên nền khi có nút tròn. */
export const BOTTOM_BAR_HEIGHT = 72;
export const BOTTOM_BAR_OVERHANG = 26;

export function BottomBar({
  items,
  activeKey,
  onSelect,
  bottomInset = 0,
}: {
  items: BottomBarItem[];
  activeKey: string;
  onSelect: (key: string) => void;
  /** Khoảng của thanh điều hướng Android, lấy từ safe area. */
  bottomInset?: number;
}) {
  return (
    <View style={[styles.bar, { height: BOTTOM_BAR_HEIGHT + bottomInset, paddingBottom: bottomInset }]}>
      {items.map((item) => {
        const active = item.key === activeKey;
        const color = active ? colors.vangDong : colors.trangNga;
        return (
          <Pressable
            key={item.key}
            onPress={() => onSelect(item.key)}
            accessibilityRole="tab"
            accessibilityLabel={item.label}
            accessibilityState={{ selected: active }}
            style={styles.item}
          >
            {item.raised ? (
              <View style={styles.circle}>
                <Icon name={item.icon} size={30} color={colors.muc} />
              </View>
            ) : (
              <Icon name={item.icon} size={24} color={color} />
            )}
            <Txt
              weight={active ? "bold" : item.raised ? "semibold" : "medium"}
              size={12}
              color={color}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.75}
              maxFontSizeMultiplier={1.3}
              style={styles.label}
            >
              {item.label}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: "row", backgroundColor: colors.xanhDongCo },
  item: { flex: 1, alignItems: "center", paddingTop: 14 },
  label: { marginTop: 5, alignSelf: "stretch", textAlign: "center" },
  circle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    marginTop: -14 - BOTTOM_BAR_OVERHANG,
    backgroundColor: colors.vangDong,
    alignItems: "center",
    justifyContent: "center",
  },
});

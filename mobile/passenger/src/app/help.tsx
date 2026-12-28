import React from "react";
import { useRouter } from "expo-router";
import { colors } from "@ticketbus/tokens";
import { Icon, Txt, type IconName } from "@ticketbus/ui-mobile";
import { Header, ListRow, SheetScreen } from "../features/common/ui";

const ITEMS: Array<{ icon: IconName; title: string; path: "/qr" | "/trips" | "/feedback" | "/exit-confirm" | "/cards" | "/change-device" }> = [
  { icon: "qr", title: "Máy không đọc được mã QR", path: "/qr" },
  { icon: "money", title: "Bị trừ tiền sai", path: "/trips" },
  { icon: "bus", title: "Phản ánh dịch vụ, để quên đồ", path: "/feedback" },
  { icon: "pin", title: "Quên xác nhận khi xuống xe", path: "/exit-confirm" },
  { icon: "nfc", title: "Mất thẻ NFC", path: "/cards" },
  { icon: "phone", title: "Đổi điện thoại", path: "/change-device" },
];

/** N7 · Trợ giúp. */
export default function HelpRoute() {
  const router = useRouter();
  return (
    <SheetScreen
      header={<Header title="Trợ giúp" onBack={() => router.back()} />}
      footer={
        <Txt size={14} color={colors.chuPhu}>
          Bị trừ tiền sai: vào Lịch sử, chọn chuyến, bấm "Báo trừ tiền sai".
        </Txt>
      }
    >
      {ITEMS.map((item) => (
        <ListRow
          key={item.title}
          icon={item.icon}
          title={item.title}
          note={
            item.path === "/exit-confirm"
              ? "Hệ thống giữ mức giá tối đa của tuyến, không phạt và không khóa thẻ/tài khoản."
              : undefined
          }
          right={<Icon name="chev" size={18} color={colors.muc} />}
          onPress={() => (item.path === "/trips" ? router.dismissTo("/trips") : router.push(item.path))}
        />
      ))}
      <ListRow icon="cam" title="Mua thẻ ở đâu" note="Ra quầy vé, mang theo tiền cọc thẻ." />
    </SheetScreen>
  );
}

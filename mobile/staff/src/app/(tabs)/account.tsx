import React, { useCallback } from "react";
import { StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { colors } from "@ticketbus/tokens";
import { Icon, StatusBadge, Txt, type IconName } from "@ticketbus/ui-mobile";
import { headerColor, StaffShell } from "../../features/common/StaffShell";
import { Card, Columns, InfoRow, ListRow, StaffScroll } from "../../features/common/parts";
import { useLoad } from "../../features/common/useLoad";
import { useStaffApi } from "../../lib/staffApi";
import { accountRoleLabel, toneFor, type BadgeKind } from "../../lib/staffLogic";

/** TA1/TA5/TA9: tài khoản nhân viên. */
export default function AccountScreen() {
  const router = useRouter();
  const { api, session, signOut } = useStaffApi();

  const load = useCallback(async () => {
    const [me, tickets, notes] = await Promise.all([
      api.getStaffMe(),
      api.listStaffSupportTickets(),
      api.listStaffNotifications(),
    ]);
    return {
      me,
      open: tickets.items.filter((t) => t.status !== "RESOLVED").length,
      unread: notes.items.filter((n) => !n.read_at).length,
    };
  }, [api]);
  const { data } = useLoad(load);

  const roles = session?.roles ?? [];
  const tone = toneFor(roles);
  const rows: Array<{
    label: string;
    icon: IconName;
    badge?: { label: string; tone: BadgeKind } | null;
    onPress: () => void;
  }> = [
    {
      label: "Báo lỗi",
      icon: "phone",
      badge: data?.open ? { label: `${data.open} đang xử lý`, tone: "cho" } : null,
      onPress: () => router.push("/support"),
    },
    {
      label: "Thông báo",
      icon: "bell",
      badge: data?.unread ? { label: `${data.unread} mới`, tone: "tot" } : null,
      onPress: () => router.push("/notifications"),
    },
    { label: "Đổi mật khẩu", icon: "lock", onPress: () => router.push("/change-password") },
    {
      label: "Đăng xuất",
      icon: "out",
      onPress: async () => {
        await signOut();
        router.replace("/");
      },
    },
  ];

  const menuRow = (r: (typeof rows)[number]) => (
    <ListRow key={r.label} onPress={r.onPress}>
      <View style={styles.iconBox}>
        <Icon name={r.icon} size={20} color={colors.xanhXeBuyt} />
      </View>
      <Txt weight="semibold" size={15} style={{ flex: 1 }}>
        {r.label}
      </Txt>
      {r.badge ? <View style={{ alignSelf: "center" }}><StatusBadge tone={r.badge.tone} label={r.badge.label} /></View> : null}
      <Icon name="chev" size={18} color={colors.chuPhu} />
    </ListRow>
  );

  return (
    <StaffShell
      title="Tài khoản"
      headerContent={
        <View style={styles.person}>
          <View style={styles.avatar}>
            <Icon name="user" size={28} color={colors.vangDong} />
          </View>
          <View style={{ flex: 1 }}>
            <Txt weight="bold" size={20} color={headerColor(tone)}>
              {session?.full_name || session?.username || "Nhân viên"}
            </Txt>
          </View>
        </View>
      }
    >
      <StaffScroll>
        <Columns
          left={
            <>
              <Card title="Thông tin">
                <InfoRow label="Tài khoản" value={session?.username ?? "Chưa rõ"} />
                <InfoRow label="Số điện thoại" value={data?.me?.phone || data?.me?.phone_masked || "Chưa rõ"} />
                <InfoRow label="Vai trò" value={accountRoleLabel(roles)} />
                <InfoRow label="Đơn vị" value={session?.company_name ?? "Chưa tải được"} />
                {data?.me?.pay_rates?.length
                  ? data.me.pay_rates.map((r) => (
                      <InfoRow
                        key={r.duty}
                        label={`Đơn giá (${r.duty === "DRIVER" ? "Tài xế" : r.duty === "CASHIER" ? "Thu ngân" : "Tiếp viên"})`}
                        value={`${r.rate.toLocaleString("vi-VN")}đ / ${r.unit === "HOUR" ? "giờ" : "chuyến"}`}
                      />
                    ))
                  : null}
              </Card>
              <Card title="Công việc">{rows.slice(0, 2).map(menuRow)}</Card>
            </>
          }
          right={<Card title="Bảo mật">{rows.slice(2).map(menuRow)}</Card>}
        />
      </StaffScroll>
    </StaffShell>
  );
}

const styles = StyleSheet.create({
  person: { flexDirection: "row", alignItems: "center", gap: 14 },
  avatar: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: colors.xanhDongCo,
    alignItems: "center",
    justifyContent: "center",
  },
  iconBox: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: colors.khoiNen,
    alignItems: "center",
    justifyContent: "center",
  },
});

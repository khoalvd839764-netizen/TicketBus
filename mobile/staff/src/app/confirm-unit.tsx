import React, { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Redirect, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, Logo, SessionCard, Txt } from "@ticketbus/ui-mobile";
import { useStaffApi } from "../lib/staffApi";
import { roleLabel } from "../lib/staffLogic";

/** R13/R14 (Xác nhận đơn vị lần đầu) & R15 (Sai đơn vị). */
export default function ConfirmUnitScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { session, unitConfirmed, shifts, confirmUnit, signOut } = useStaffApi();
  const [wrongUnit, setWrongUnit] = useState(false);

  if (!session) return <Redirect href="/" />;
  if (unitConfirmed) return <Redirect href="/schedule" />;

  const latestShift = shifts[0];
  const roleText = latestShift
    ? roleLabel(latestShift.role, latestShift.duty)
    : session.roles?.includes("CASHIER") && !session.roles?.includes("CREW")
      ? "Thu ngân"
      : "Nhân viên";
  const unitName = session.company_name || "Đơn vị của tài khoản";

  if (wrongUnit) {
    return (
      <View style={styles.root}>
        <View style={[styles.brand, { paddingTop: Math.max(insets.top, 24) }]}>
          <Logo size={150} />
          <Txt weight="bold" size={24} color={colors.trangNga}>
            TicketBus Nhân viên
          </Txt>
        </View>
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 24) }]}>
          <View style={{ gap: 12 }}>
            <Txt weight="bold" size={24} color={colors.muc}>
              Sai đơn vị?
            </Txt>
            <Txt size={15} color={colors.chuPhu}>
              Đơn vị do tài khoản quyết định, không đổi được ở đây.
            </Txt>
            <Alert title={`Tài khoản này đang thuộc ${unitName}.`} />
          </View>
          <View style={{ gap: 10 }}>
            <Button variant="outline" label="Quay lại" onPress={() => setWrongUnit(false)} />
            <Button
              label="Báo IT và đăng xuất"
              onPress={async () => {
                await signOut();
                router.replace("/");
              }}
            />
          </View>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <View style={[styles.brand, { paddingTop: Math.max(insets.top, 24) }]}>
        <Logo size={150} />
        <Txt weight="bold" size={24} color={colors.trangNga}>
          TicketBus Nhân viên
        </Txt>
      </View>
      <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 24) }]}>
        <View style={{ gap: 14 }}>
          <Txt weight="bold" size={24} color={colors.muc}>
            Bạn thuộc đơn vị này?
          </Txt>
          <SessionCard
            userName={session.full_name || session.username || "Nhân viên"}
            unitLine={`${roleText}, ${unitName}`}
            deviceName="Điện thoại này"
          />
          <Txt size={14} color={colors.chuPhu}>
            Chỉ hỏi ở lần đăng nhập đầu trên điện thoại này.
          </Txt>
        </View>
        <View style={{ gap: 10 }}>
          <Button variant="outline" label="Không phải đơn vị của tôi" onPress={() => setWrongUnit(true)} />
          <Button
            label="Đúng, vào app"
            onPress={async () => {
              await confirmUnit();
              router.replace("/schedule");
            }}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.xanhDongCo },
  brand: { alignItems: "center", gap: 8, paddingBottom: 22, paddingHorizontal: 18 },
  sheet: {
    flex: 1,
    justifyContent: "space-between",
    backgroundColor: colors.trangNga,
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    padding: 22,
  },
});

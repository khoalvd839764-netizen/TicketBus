import React, { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { Redirect, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors } from "@ticketbus/tokens";
import { Alert, Backdrop, Button, Logo, SessionCard, Txt } from "@ticketbus/ui-mobile";
import { useStaffApi } from "../lib/staffApi";
import { accountRoleLabel, formatStaffError } from "../lib/staffLogic";

/** R13/R14 (Xác nhận đơn vị lần đầu) & R15 (Sai đơn vị). */
export default function ConfirmUnitScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { api, online, session, unitConfirmed, confirmUnit, refreshProfile, signOut } = useStaffApi();
  const [wrongUnit, setWrongUnit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reported, setReported] = useState(false);

  if (!session) return <Redirect href="/" />;
  if (unitConfirmed) return <Redirect href="/schedule" />;

  const unitName = session.company_name;

  const reportAndSignOut = async () => {
    setBusy(true);
    setError(null);
    try {
      // Gửi lại lần nữa sau khi đăng xuất hỏng không tạo thêm yêu cầu
      if (!reported) {
        await api.createStaffSupportTicket({
          kind: "ACCOUNT",
          description: `Tài khoản báo gắn sai đơn vị (đang thuộc ${unitName ?? "không rõ"}).`,
        });
        setReported(true);
      }
      await signOut();
      router.replace("/");
    } catch (err) {
      setError(formatStaffError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.root}>
      <Backdrop />
      <ScrollView contentContainerStyle={styles.grow}>
      <View style={[styles.brand, { paddingTop: Math.max(insets.top, 24) }]}>
        <Logo size={150} />
        <Txt weight="bold" size={24} color={colors.trangNga}>
          TicketBus Nhân viên
        </Txt>
      </View>
      <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 24) }]}>
        {wrongUnit ? (
          <>
            <View style={{ gap: 14 }}>
              <Txt weight="bold" size={20} color={colors.muc}>
                Sai đơn vị?
              </Txt>
              <Txt size={15} color={colors.chuPhu}>
                Đơn vị do tài khoản quyết định, không đổi được ở đây.
              </Txt>
              <Alert title={`Tài khoản này đang thuộc ${unitName}.`} />
              {error ? <Alert tone="chan" title="Chưa báo được IT" message={error} /> : null}
            </View>
            <View style={{ gap: 10 }}>
              <Button variant="outline" label="Quay lại" disabled={busy} onPress={() => setWrongUnit(false)} />
              <Button
                label="Báo IT và đăng xuất"
                loading={busy}
                disabled={!online}
                onPress={() => void reportAndSignOut()}
              />
              {error || !online ? (
                <Button
                  variant="soft"
                  label="Chỉ đăng xuất"
                  onPress={async () => {
                    await signOut();
                    router.replace("/");
                  }}
                />
              ) : null}
            </View>
          </>
        ) : (
          <>
            <View style={{ gap: 14 }}>
              <Txt weight="bold" size={20} color={colors.muc}>
                Bạn thuộc đơn vị này?
              </Txt>
              {unitName ? (
                <SessionCard
                  userName={session.full_name || session.username || "Nhân viên"}
                  unitLine={`${accountRoleLabel(session.roles)}, ${unitName}`}
                  deviceName="Điện thoại này, giữ 30 ngày"
                />
              ) : (
                <>
                  <Alert title="Chưa tải được tên đơn vị" message="Cần có mạng để xác nhận đơn vị lần đầu." />
                  <Button variant="soft" label="Thử lại" onPress={() => void refreshProfile()} />
                </>
              )}
              <Txt size={14} color={colors.chuPhu}>
                Chỉ hỏi ở lần đăng nhập đầu trên điện thoại này.
              </Txt>
            </View>
            <View style={{ gap: 10 }}>
              <Button
                variant="outline"
                label="Không phải đơn vị của tôi"
                disabled={!unitName}
                onPress={() => setWrongUnit(true)}
              />
              <Button
                label="Đúng, vào app"
                disabled={!unitName}
                onPress={async () => {
                  await confirmUnit();
                  router.replace("/schedule");
                }}
              />
            </View>
          </>
        )}
      </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.xanhXeBuyt },
  grow: { flexGrow: 1 },
  brand: { alignItems: "center", gap: 8, paddingBottom: 22, paddingHorizontal: 18 },
  sheet: {
    flex: 1,
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
    justifyContent: "space-between",
    gap: 20,
    backgroundColor: colors.trangNga,
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    padding: 22,
  },
});

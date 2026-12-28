import React, { useCallback, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { SystemBars } from "react-native-edge-to-edge";
import { useFocusEffect, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { PassengerProfile } from "@ticketbus/api-client";
import { colors, radii } from "@ticketbus/tokens";
import { BOTTOM_BAR_HEIGHT, BOTTOM_BAR_OVERHANG, Button, Icon, StatusBadge, TextInput, Txt, type BadgeTone, type IconName } from "@ticketbus/ui-mobile";
import { Card } from "../features/common/Card";
import { Backdrop, Header, IconBox, InfoRow, TabBar, FROSTED } from "../features/common/ui";
import {
  accountStatusLabel,
  concessionName,
  concessionTerm,
  dateLabel,
  displayNameError,
  ekycStatusLabel,
  isNameLockedByEkyc,
  validateDisplayName,
} from "../logic/account";
import { formatApiError, usePassengerApi, useSingleAction } from "../lib/api";

const ITEMS: Array<{ label: string; icon: IconName; path: "/ekyc" | "/cards" | "/children" | "/concession" | "/complaints" | "/notifications" | "/help" }> = [
  { label: "Xác minh danh tính", icon: "user", path: "/ekyc" },
  { label: "Thẻ NFC", icon: "nfc", path: "/cards" },
  { label: "Vé cho con", icon: "kid", path: "/children" },
  { label: "Đối tượng ưu tiên", icon: "ticket", path: "/concession" },
  { label: "Khiếu nại", icon: "doc", path: "/complaints" },
  { label: "Thông báo", icon: "bell", path: "/notifications" },
  { label: "Trợ giúp", icon: "ques", path: "/help" },
];

interface Mark {
  text: string;
  /** Bỏ trống thì hiện chữ thường, có thì hiện nhãn màu. */
  tone?: BadgeTone;
}

function Row({ label, icon, mark, onPress }: { label: string; icon: IconName; mark?: Mark; onPress: () => void }) {
  return (
    <Pressable style={styles.row} onPress={onPress} accessibilityRole="button">
      <IconBox name={icon} />
      <Txt weight="semibold" style={styles.label}>
        {label}
      </Txt>
      {mark?.tone ? (
        <StatusBadge label={mark.text} tone={mark.tone} />
      ) : mark ? (
        <Txt size={14} color={colors.chuPhu}>
          {mark.text}
        </Txt>
      ) : null}
      <Icon name="chev" size={18} color={colors.chuPhu} />
    </Pressable>
  );
}

/** N1 · Tài khoản và đăng xuất. */
export default function AccountRoute() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { api, session, signOut } = usePassengerApi();
  const [profile, setProfile] = useState<PassengerProfile | null>(null);
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [savingName, setSavingName] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);

  const { width } = useWindowDimensions();
  const [marks, setMarks] = useState<Partial<Record<(typeof ITEMS)[number]["path"], Mark>>>({});

  useFocusEffect(
    useCallback(() => {
      if (!session) return;
      // Lỗi mạng thì dùng tên và số đã lưu trong phiên; số đếm nào lỗi thì bỏ
      api.getPassengerMe().then(setProfile, () => undefined);
      const set = (path: (typeof ITEMS)[number]["path"], mark: Mark | undefined) => setMarks((prev) => ({ ...prev, [path]: mark }));
      api.listPassengerCards().then(
        (r) => {
          const n = [...r.owned, ...r.managed].filter((c) => c.status !== "RETURNED").length;
          set("/cards", n ? { text: `${n} thẻ` } : undefined);
        },
        () => undefined,
      );
      api.listChildPasses().then(
        (r) => {
          const n = r.items.filter((c) => c.status === "ACTIVE").length;
          set("/children", n ? { text: `${n} mã` } : undefined);
        },
        () => undefined,
      );
      api.listConcessionApplications().then(
        (r) => set("/concession", r.items.some((a) => a.status === "SUBMITTED") ? { text: "Đang chờ duyệt", tone: "cho" } : undefined),
        () => undefined,
      );
    }, [api, session]),
  );

  const { run: logout, busy } = useSingleAction(signOut);

  if (!session) return null;

  const askLogout = () =>
    Alert.alert("Đăng xuất?", "Bạn sẽ cần mã xác nhận để đăng nhập lại.", [
      { text: "Hủy", style: "cancel" },
      { text: "Đăng xuất", style: "destructive", onPress: () => void logout() },
    ]);

  const name = profile?.full_name || session.full_name || "Hành khách";
  const phone = profile?.phone_masked || session.phone_masked;
  const identity = profile ? `, danh tính: ${ekycStatusLabel(profile).toLowerCase()}` : "";
  const concession = profile?.concession;
  const wide = width >= 600;
  const nameLocked = profile ? isNameLockedByEkyc(profile) : false;

  const startEditName = () => {
    setDraftName(profile?.full_name ?? session.full_name ?? "");
    setNameError(null);
    setEditingName(true);
  };

  const saveName = async () => {
    const err = validateDisplayName(draftName);
    if (err) {
      setNameError(err);
      return;
    }
    setSavingName(true);
    setNameError(null);
    try {
      const updated = await api.updatePassengerMe({ full_name: draftName.trim() });
      setProfile(updated);
      setEditingName(false);
    } catch (e) {
      const info = formatApiError(e);
      setNameError(displayNameError(info.code, info.message));
      if (info.code === "NAME_LOCKED_BY_EKYC") {
        api.getPassengerMe().then(setProfile, () => undefined);
      }
    } finally {
      setSavingName(false);
    }
  };

  const markOf = (path: (typeof ITEMS)[number]["path"]): Mark | undefined => {
    if (path === "/notifications" && profile?.unread_notifications) return { text: `${profile.unread_notifications} mới`, tone: "tot" };
    if (path === "/ekyc" && profile) {
      const text = ekycStatusLabel(profile);
      if (profile.ekyc_status === "REVOKED") return { text, tone: "xau" };
      if (profile.ekyc_status === "PENDING_REVIEW") return { text, tone: "cho" };
      return profile.ekyc_verified ? { text, tone: "tot" } : { text };
    }
    if (path === "/concession") return marks[path] ?? (concession ? { text: "Đã duyệt", tone: "tot" } : undefined);
    return marks[path];
  };

  return (
    <View style={styles.screen}>
      <Backdrop />
      <SystemBars style="light" />
      <ScrollView contentContainerStyle={styles.grow} bounces={false}>
        <Header title="Tài khoản" />
        <View style={styles.who}>
          <View style={styles.avatar}>
            <Icon name="user" size={28} color={colors.vangDong} />
          </View>
          <View style={styles.label}>
            <Txt weight="bold" size={20} color={colors.trangNga}>
              {name}
            </Txt>
            <Txt size={13} color={colors.trangNga}>
              {phone}
              {identity}
            </Txt>
          </View>
        </View>
        <View style={[styles.sheet, { paddingBottom: BOTTOM_BAR_HEIGHT + BOTTOM_BAR_OVERHANG + insets.bottom + 12 }]}>
          {profile ? (
            <View style={[styles.cards, wide && styles.cardsWide]}>
              <View style={wide && styles.label}>
                <Card title="Hoạt động">
                  <InfoRow
                    label="Trạng thái"
                    value={accountStatusLabel(profile.status)}
                    color={profile.status === "ACTIVE" ? colors.xanhXeBuyt : colors.tuChoi}
                  />
                  <InfoRow label="Ngày kích hoạt" value={dateLabel(profile.created_at)} />
                  <InfoRow
                    label="Điện thoại đang dùng"
                    value={
                      profile.device
                        ? `${profile.device.name ?? "Không rõ tên"}, từ ${dateLabel(profile.device.enrolled_at)}`
                        : "Chưa đăng ký"
                    }
                  />
                  <InfoRow label="Thông báo chưa đọc" value={String(profile.unread_notifications)} />
                </Card>
              </View>
              <View style={wide && styles.label}>
                <Card title="Thông tin cá nhân">
                  <InfoRow label="Họ tên" value={profile.full_name || "Chưa có"} />
                  {nameLocked ? (
                    <Txt size={12} color={colors.chuPhu} style={styles.nameHint}>
                      Đã định danh CCCD nên không đổi họ tên trên ứng dụng.
                    </Txt>
                  ) : editingName ? (
                    <View style={styles.nameEditBox}>
                      <TextInput
                        label="Họ tên hiển thị"
                        value={draftName}
                        onChangeText={(v) => {
                          setDraftName(v);
                          if (nameError) setNameError(null);
                        }}
                        maxLength={100}
                      />
                      {nameError ? (
                        <Txt size={13} color={colors.tuChoi}>
                          {nameError}
                        </Txt>
                      ) : null}
                      <View style={styles.nameActions}>
                        <View style={styles.label}>
                          <Button label="Hủy" variant="outline" compact disabled={savingName} onPress={() => setEditingName(false)} />
                        </View>
                        <View style={styles.label}>
                          <Button label="Lưu tên" compact loading={savingName} onPress={() => void saveName()} />
                        </View>
                      </View>
                    </View>
                  ) : (
                    <Button label="Sửa họ tên" variant="soft" compact onPress={startEditName} />
                  )}
                  <InfoRow label="Điện thoại" value={profile.phone_masked} />
                  <InfoRow label="Năm sinh" value={profile.birth_year ? String(profile.birth_year) : "Chưa xác thực"} />
                  <InfoRow label="Danh tính" value={ekycStatusLabel(profile)} />
                  {profile.ekyc_status === "REVOKED" && profile.ekyc_revoked_reason ? (
                    <InfoRow label="Lý do thu hồi" value={profile.ekyc_revoked_reason} color={colors.tuChoi} />
                  ) : null}
                  <InfoRow
                    label="Đối tượng"
                    value={concession ? `${concessionName(concession.kind)}, ${concessionTerm(concession.until)}` : "Không có ưu đãi"}
                  />
                </Card>
              </View>
            </View>
          ) : null}
          {ITEMS.map((item) => (
            <Row key={item.label} label={item.label} icon={item.icon} mark={markOf(item.path)} onPress={() => router.push(item.path)} />
          ))}
          <Row label={busy ? "Đang đăng xuất…" : "Đăng xuất"} icon="out" onPress={askLogout} />
        </View>
      </ScrollView>
      <TabBar active="account" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.xanhXeBuyt },
  grow: { flexGrow: 1 },
  who: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 22, paddingBottom: 20 },
  avatar: { width: 58, height: 58, borderRadius: 29, backgroundColor: colors.xanhDongCo, alignItems: "center", justifyContent: "center" },
  label: { flex: 1 },
  sheet: {
    flexGrow: 1,
    backgroundColor: FROSTED,
    borderTopLeftRadius: radii.sheet,
    borderTopRightRadius: radii.sheet,
    paddingHorizontal: 22,
    paddingTop: 22,
  },
  cards: { gap: 12, marginBottom: 8 },
  cardsWide: { flexDirection: "row", alignItems: "stretch" },
  nameHint: { marginTop: -2, marginBottom: 4 },
  nameEditBox: { gap: 8, paddingVertical: 6 },
  nameActions: { flexDirection: "row", gap: 8 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    minHeight: 66,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.duongKe,
  },
});

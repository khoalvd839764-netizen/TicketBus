/** Công cụ thử, chỉ có ở bản dev: thay cho phần cứng và tình huống khó dựng. */
import React, { useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { mockQr, type MockScenario } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { Button, TextInput, Txt } from "@ticketbus/ui-mobile";
import { formatPosError, usePosApi, type DevFlags } from "../../lib/api";

export type DevScope = "login" | "device" | "shift" | "scan" | "sell";

/** Mạng giả lập đang tắt hay bật, chung cho mọi màn. */
let mockOffline = false;

function Chip({ label, onPress, on }: { label: string; onPress: () => void; on?: boolean }) {
  return (
    <Pressable onPress={onPress} style={[styles.chip, on && styles.chipOn]} accessibilityRole="button">
      <Txt weight="semibold" size={13} color={on ? colors.trangNga : colors.xanhXeBuyt}>
        {label}
      </Txt>
    </Pressable>
  );
}

function Panel({ scope, close }: { scope: DevScope; close: () => void }) {
  const { api, devFlags, setDevFlags, reverseWarn, setReverseWarn, scanText, tapCard } = usePosApi();
  const [raw, setRaw] = useState("");
  const [card, setCard] = useState("");
  const [cccd, setCccd] = useState("079059000123");
  const [birth, setBirth] = useState("05021959");
  const [error, setError] = useState<string | null>(null);
  const mock = api.mock;

  const run = (job: () => Promise<unknown>) => {
    close();
    void job().catch((err) => setError(formatPosError(err)));
  };
  const flag = (key: keyof DevFlags, label: string) => (
    <Chip
      label={label}
      on={devFlags[key]}
      onPress={() => {
        setDevFlags((f) => ({ ...f, [key]: !f[key] }));
        close();
      }}
    />
  );
  const scenario = (name: MockScenario, label: string) => (
    <Chip
      label={label}
      onPress={() => {
        mock?.setScenario(name);
        close();
      }}
    />
  );

  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
      <Txt weight="bold" size={17}>
        Công cụ thử (bản dev)
      </Txt>
      {error ? <Txt color={colors.tuChoi}>{error}</Txt> : null}
      <View style={styles.row}>
        {flag("holdResult", "Giữ màn kết quả")}
        {flag("fakeBus", "Gửi vị trí xe giả")}
        {scope === "sell" ? flag("paperOut", "Máy in hết giấy") : null}
        {scope === "scan" ? (
          <Chip
            label="Xe chạy ngược chiều"
            on={reverseWarn}
            onPress={() => {
              setReverseWarn((v) => !v);
              close();
            }}
          />
        ) : null}
        {scope === "scan" ? flag("codeHint", "Nhắc đưa mã gần hơn") : null}
        {mock ? (
          <Chip
            label={mockOffline ? "Bật mạng lại" : "Tắt mạng"}
            onPress={() => {
              mock.setOnline(mockOffline);
              mockOffline = !mockOffline;
              close();
            }}
          />
        ) : null}
      </View>
      {scope === "scan" ? (
        <>
          {mock ? (
            <View style={styles.row}>
              <Chip label="QR hợp lệ" onPress={() => run(() => scanText(mockQr("user-pax-ok")))} />
              <Chip label="QR hết tiền" onPress={() => run(() => scanText(mockQr("user-pax-zero")))} />
              <Chip label="QR đang nợ" onPress={() => run(() => scanText(mockQr("user-pax-debt")))} />
              <Chip label="QR hết hạn" onPress={() => run(() => scanText(mockQr("user-pax-ok", Date.now() - 600_000)))} />
              <Chip label="QR sai" onPress={() => run(() => scanText("invalid-qr"))} />
              <Chip label="QR in trẻ em" onPress={() => run(() => scanText("TBC1:demo"))} />
              <Chip label="Thẻ tốt" onPress={() => run(() => tapCard("NFC-SEED-OK-5102"))} />
              <Chip label="Thẻ bị khóa" onPress={() => run(() => tapCard("NFC-SEED-LOCKED-001"))} />
              <Chip label="CCCD cao tuổi" onPress={() => run(() => scanText("079059000123||Khach Thu|05021959|Nam|HCM|01012022"))} />
            </View>
          ) : null}
          <TextInput label="Chuỗi QR" value={raw} onChangeText={setRaw} autoCapitalize="none" />
          <Button compact label="Đọc chuỗi QR" onPress={() => raw.trim() && run(() => scanText(raw))} />
          <TextInput label="Mã thẻ NFC" value={card} onChangeText={setCard} autoCapitalize="characters" />
          <Button compact label="Chạm thẻ (giả lập)" onPress={() => card.trim() && run(() => tapCard(card.trim()))} />
          <TextInput label="Số CCCD (12 số)" value={cccd} onChangeText={setCccd} keyboardType="number-pad" />
          <TextInput label="Ngày sinh (ddmmyyyy)" value={birth} onChangeText={setBirth} keyboardType="number-pad" />
          <Button compact label="Đọc CCCD (giả lập)" onPress={() => run(() => scanText(`${cccd}||Khach Thu|${birth}|Nam|HCM|01012022`))} />
        </>
      ) : null}
      {mock && scope !== "sell" && scope !== "scan" ? (
        <View style={styles.row}>
          {scenario("normal", "Bình thường")}
          {scenario("device_pending", "Máy chờ duyệt")}
          {scenario("device_rejected", "Máy bị từ chối")}
          {scenario("wrong_company", "Sai đơn vị")}
          {scenario("not_assigned", "Chưa phân ca")}
          <Chip label="Duyệt máy" onPress={() => run(async () => mock.approveDevice())} />
          <Chip label="Từ chối máy" onPress={() => run(async () => mock.rejectDevice())} />
        </View>
      ) : null}
    </ScrollView>
  );
}

export function DevTools({ scope }: { scope: DevScope }) {
  const [open, setOpen] = useState(false);
  const insets = useSafeAreaInsets();
  if (!__DEV__) return null;
  return (
    <>
      <Pressable style={styles.tab} onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel="Công cụ thử">
        <Txt size={9} color={colors.trangNga} maxFontSizeMultiplier={1}>
          thử
        </Txt>
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.dim} onPress={() => setOpen(false)} accessibilityLabel="Đóng công cụ thử" />
        <View style={[styles.panel, { paddingBottom: insets.bottom + 12 }]}>
          <Panel scope={scope} close={() => setOpen(false)} />
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  tab: {
    position: "absolute",
    right: 0,
    top: "30%",
    width: 18,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderTopLeftRadius: 10,
    borderBottomLeftRadius: 10,
    backgroundColor: "rgba(100,100,100,0.55)",
  },
  dim: { flex: 1, backgroundColor: "rgba(0,0,0,0.4)" },
  panel: { maxHeight: "75%", backgroundColor: colors.trangNga, borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  body: { padding: 18, gap: 10 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { borderRadius: 12, borderWidth: 1.5, borderColor: colors.xanhXeBuyt, paddingHorizontal: 12, paddingVertical: 10 },
  chipOn: { backgroundColor: colors.xanhXeBuyt },
});

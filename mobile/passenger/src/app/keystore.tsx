import React, { useState } from "react";
import { SafeAreaView, ScrollView, StyleSheet, Text, View } from "react-native";
import {
  deleteKey,
  generateKeyPair,
  isNativeKeystoreAvailable,
  sign,
  verify,
  type KeyInfoResult,
} from "@ticketbus/tb-keystore";
import { colors, space } from "@ticketbus/tokens";
import { Alert, Button, StatusBadge } from "@ticketbus/ui-mobile";

const KEY_ALIAS = "ticketbus_fe00_spike_ecdsa";
const SAMPLE_PAYLOAD = "TicketBus|QR|v1|demo-device|2026-12-22T21:30:00Z|nonce-001";

export default function KeystoreSpikeScreen() {
  const available = isNativeKeystoreAvailable();
  const [info, setInfo] = useState<KeyInfoResult | null>(null);
  const [sigB64, setSigB64] = useState<string | null>(null);
  const [verified, setVerified] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function runFullTest() {
    setError(null);
    setVerified(null);
    try {
      const k = await generateKeyPair(KEY_ALIAS);
      setInfo(k);
      const s = await sign(KEY_ALIAS, SAMPLE_PAYLOAD);
      setSigB64(s.signatureBase64);
      const ok = await verify(KEY_ALIAS, SAMPLE_PAYLOAD, s.signatureBase64);
      setVerified(ok);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function removeKey() {
    await deleteKey(KEY_ALIAS);
    setInfo(null);
    setSigB64(null);
    setVerified(null);
  }

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.container}>
        <Alert
          title="Thử nghiệm Android Keystore (ECDSA P-256)"
          message="Sinh khóa secp256r1, ký SHA256withECDSA và xác thực chữ ký ngay trong AndroidKeyStore."
          tone={available ? "tot" : "cho"}
        />

        <View style={styles.row}>
          <StatusBadge
            label={available ? "Native module sẵn sàng" : "Chưa có native module"}
            tone={available ? "tot" : "xau"}
          />
          {verified !== null ? (
            <StatusBadge label={verified ? "Chữ ký HỢP LỆ" : "Chữ ký SAI"} tone={verified ? "tot" : "xau"} />
          ) : null}
        </View>

        <Button label="Sinh khóa + Ký + Xác thực" onPress={runFullTest} />
        <Button label="Xóa khóa thử nghiệm" variant="secondary" onPress={removeKey} />

        {error ? <Alert title="Lỗi" message={error} tone="xau" /> : null}

        {info ? (
          <View style={styles.box}>
            <Text style={styles.label}>Alias: {info.alias}</Text>
            <Text style={styles.label}>Thuật toán: {info.algorithm}</Text>
            <Text style={styles.label}>Security level: {info.securityLevel}</Text>
            <Text style={styles.label}>
              Trong phần cứng bảo mật: {info.isInsideSecureHardware ? "CÓ" : "KHÔNG (emulator/software)"}
            </Text>
            <Text style={styles.mono} selectable>
              {info.publicKeyPem}
            </Text>
          </View>
        ) : null}

        {sigB64 ? (
          <View style={styles.box}>
            <Text style={styles.label}>Chữ ký (Base64):</Text>
            <Text style={styles.mono} selectable>
              {sigB64}
            </Text>
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.khoiNen },
  container: { padding: space.lg, gap: space.md },
  row: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  box: {
    backgroundColor: colors.trangNga,
    borderRadius: 16,
    padding: space.md,
    borderWidth: 1,
    borderColor: colors.duongKe,
    gap: space.xs,
  },
  label: { color: colors.muc, fontSize: 14, fontWeight: "600" },
  mono: { color: colors.chuPhu, fontSize: 12, fontFamily: "monospace" },
});

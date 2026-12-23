import { Platform } from "react-native";

export interface NfcReadResult {
  uid: string;
}

/** Đọc UID thẻ NFC qua react-native-nfc-manager; trên máy ảo không có chip NFC thì trả null. */
export async function readNfcUid(): Promise<NfcReadResult | null> {
  if (Platform.OS === "web") return null;
  try {
    const mod = await import("react-native-nfc-manager");
    const NfcManager = mod.default;
    const NfcTech = mod.NfcTech;
    const supported = await NfcManager.isSupported();
    if (!supported) return null;
    await NfcManager.start();
    try {
      await NfcManager.requestTechnology(NfcTech.Ndef);
    } catch {
      await NfcManager.requestTechnology(NfcTech.MifareUltralight);
    }
    const tag = await NfcManager.getTag();
    const rawId = tag?.id ?? "";
    const uid = rawId.trim().toUpperCase();
    return uid ? { uid } : null;
  } catch {
    return null;
  } finally {
    try {
      const mod = await import("react-native-nfc-manager");
      await mod.default.cancelTechnologyRequest();
    } catch {
      // ignore
    }
  }
}

export async function isNfcSupported(): Promise<boolean> {
  if (Platform.OS === "web") return false;
  try {
    const mod = await import("react-native-nfc-manager");
    return await mod.default.isSupported();
  } catch {
    return false;
  }
}

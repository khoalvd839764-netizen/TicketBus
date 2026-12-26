import { requireOptionalNativeModule } from "expo-modules-core";

export interface KeyInfoResult {
  alias: string;
  publicKeyPem: string;
  algorithm: string;
  isInsideSecureHardware: boolean;
  securityLevel: string;
}

export interface SignResult {
  signatureBase64: string;
  algorithm: string;
}

interface NativeTbKeystore {
  generateKeyPair(alias: string): Promise<KeyInfoResult>;
  getKeyInfo(alias: string): Promise<KeyInfoResult | null>;
  sign(alias: string, payload: string): Promise<SignResult>;
  verify(alias: string, payload: string, signatureBase64: string): Promise<boolean>;
  deleteKey(alias: string): Promise<boolean>;
  setScreenSecure(enabled: boolean): Promise<boolean>;
}

const native = requireOptionalNativeModule<NativeTbKeystore>("TbKeystore");

export function isNativeKeystoreAvailable(): boolean {
  return native != null;
}

export async function generateKeyPair(alias: string): Promise<KeyInfoResult> {
  if (!native) {
    throw new Error("TbKeystore native module không khả dụng (cần development build Android).");
  }
  return native.generateKeyPair(alias);
}

export async function getKeyInfo(alias: string): Promise<KeyInfoResult | null> {
  if (!native) return null;
  return native.getKeyInfo(alias);
}

export async function sign(alias: string, payload: string): Promise<SignResult> {
  if (!native) {
    throw new Error("TbKeystore native module không khả dụng (cần development build Android).");
  }
  return native.sign(alias, payload);
}

export async function verify(
  alias: string,
  payload: string,
  signatureBase64: string,
): Promise<boolean> {
  if (!native) {
    throw new Error("TbKeystore native module không khả dụng (cần development build Android).");
  }
  return native.verify(alias, payload, signatureBase64);
}

export async function deleteKey(alias: string): Promise<boolean> {
  if (!native) return false;
  return native.deleteKey(alias);
}

/** Bật/tắt Android FLAG_SECURE để chống chụp và quay màn hình trên các màn nhạy cảm (QR động). */
export async function setScreenSecure(enabled: boolean): Promise<boolean> {
  if (!native || typeof native.setScreenSecure !== "function") return false;
  return native.setScreenSecure(enabled);
}

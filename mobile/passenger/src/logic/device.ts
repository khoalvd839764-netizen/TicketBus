import type { DeviceChallenge, OtpProof, PassengerDevice, RegisterDeviceRequest } from "@ticketbus/api-client";

export interface KeyStoreApi {
  getKeyInfo(alias: string): Promise<{ publicKeyPem: string } | null>;
  generateKeyPair(alias: string): Promise<{ publicKeyPem: string }>;
  sign(alias: string, payload: string): Promise<{ signatureBase64: string }>;
}

export interface DeviceApi {
  createPassengerDeviceChallenge(publicKey: string): Promise<DeviceChallenge>;
  registerPassengerDevice(body: RegisterDeviceRequest): Promise<PassengerDevice>;
}

export class KeystoreError extends Error {
  constructor(cause: unknown) {
    super("Không dùng được kho khóa bảo mật của máy này, nên chưa tạo được mã lên xe.");
    this.cause = cause;
  }
}

async function fromKeystore<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    throw new KeystoreError(err);
  }
}

/** Đăng ký khóa của máy này cho tài khoản: xin nonce, ký trong Keystore, gửi khóa công khai. */
export async function registerDevice(
  keys: KeyStoreApi,
  api: DeviceApi,
  alias: string,
  label: string,
  change?: OtpProof,
): Promise<PassengerDevice> {
  const info = await fromKeystore(async () => (await keys.getKeyInfo(alias)) ?? (await keys.generateKeyPair(alias)));
  const challenge = await api.createPassengerDeviceChallenge(info.publicKeyPem);
  const signature = await fromKeystore(() => keys.sign(alias, challenge.nonce));
  return api.registerPassengerDevice({
    public_key: info.publicKeyPem,
    challenge_id: challenge.challenge_id,
    signature: signature.signatureBase64,
    device_label: label,
    ...(change ? { change } : {}),
  });
}

export * from "./types";
export { parseCccdQr, type ParsedCccd } from "./cccd";
export {
  ApiError,
  createApiClient,
  type ApiClientConfig,
  type AuthTokens,
} from "./client";
export {
  createMockFetch,
  createMockServer,
  mockQr,
  MOCK_ROUTES,
  type MockControl,
  type MockFetchOptions,
  type MockRouteSpec,
  type MockScenario,
  type MockServer,
} from "./mock/mockFetch";
export { getReferenceRoute, getRouteDetail, getRouteRef, listRouteSummaries, SEED_ROUTES } from "./mock/routes";
export {
  QR_PREFIX,
  CERT_VERSION,
  base45Encode,
  base45Decode,
  cborEncode,
  cborDecode,
  base64ToBytesQr,
  bytesToBase64Qr,
  bytesToHex,
  bytesToUuid,
  derSignatureToRs64,
  parseDeviceCertificateBytes,
  buildQrBodyToSign,
  encodeDynamicQr,
  decodeDynamicQr,
  type CborValue,
  type DecodedCert,
  type DecodedDynamicQr,
} from "./qr";
export { sha256, sha256Hex, utf8Bytes } from "./sha256";
export { createRandom, uuid7, type RandomBytes } from "./uuid7";

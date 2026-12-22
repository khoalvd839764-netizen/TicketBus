export const colors = {
  xanhXeBuyt: "#075B3C",
  xanhDongCo: "#06281C",
  vangDong: "#E9B44C",
  trangNga: "#FFFDF7",
  muc: "#13241B",
  chuPhu: "#4D5F55",
  duongKe: "#CBD6CD",
  khoiNen: "#EDF3EC",
  hopLe: "#15803D",
  tuChoi: "#B91C1C",
  daQuet: "#FACC15",
  matMang: "#59646B",
} as const;

export const badges = {
  tot: { bg: "#DCF3E3", fg: "#15803D" },
  cho: { bg: "#FDEEC8", fg: "#7A4F00" },
  xau: { bg: "#FBE0DF", fg: "#B91C1C" },
  trungTinh: { bg: "#EDF3EC", fg: "#4D5F55" },
} as const;

/** Dải cảnh báo, component "Cảnh báo" trên Figma. */
export const alerts = {
  nhac: { bg: "#FEF3C7", fg: "#B45309" },
  chan: { bg: "#FEE2E2", fg: "#B91C1C" },
} as const;

export const fonts = {
  body: "Be Vietnam Pro",
  number: "Saira SemiCondensed",
  brand: "Barlow",
} as const;

export const fontSizes = {
  screenTitle: 22,
  screenTitleWeb: 30,
  sectionTitle: 17,
  body: 16,
  tableWeb: 15,
  caption: 14,
  label: 13,
} as const;

export const spacing = [4, 8, 12, 16, 20, 24] as const;

export const space = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
} as const;

export const radii = {
  glass: 52,
  sheet: 32,
  button: 18,
  input: 16,
  routeBadge: 10,
  badge: 10,
} as const;

export const buttonHeights = {
  default: 54,
  inTable: 42,
} as const;

export const glass = {
  bg: "#06281C",
  borderWidth: 2.5,
  smoothing: 0.8,
  borderColors: ["#F7D180", "#B88033", "#F5C975"] as const,
} as const;

export const tokens = {
  colors,
  badges,
  alerts,
  fonts,
  fontSizes,
  spacing,
  space,
  radii,
  buttonHeights,
  glass,
} as const;

export type TicketBusTokens = typeof tokens;

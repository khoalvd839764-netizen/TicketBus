import type { HomeData } from "../features/home/HomeScreen";

// Số liệu trên khung Figma H1, chỉ để xem giao diện. FE02 thay bằng dữ liệu của packages/api-client.
export const homeSample: HomeData = {
  name: "Lan",
  balance: 48000,
  dayCap: { spent: 12000, limit: 18000, rides: 3 },
  pass: { routeRef: "08", title: "Vé tháng tuyến 08", note: "Còn 12 ngày" },
  frequentRoutes: ["08", "150", "19"],
};

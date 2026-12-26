import type { JourneyLeg } from "@ticketbus/api-client";
import { formatDistance } from "../../logic/journey";
import type { MapTourLeg } from "../../logic/mapHtml";

/** Dữ liệu hoạt ảnh cho bản đồ, cùng thứ tự với các chặng. */
export const tourOf = (legs: JourneyLeg[]): MapTourLeg[] =>
  legs.map((leg) => ({
    mode: leg.mode,
    label: leg.mode === "BUS" ? `Tuyến ${leg.route.ref}` : formatDistance(leg.distance_m),
    path: leg.path,
  }));

/** Vạch đi bộ: xanh dương để không chìm vào màu đường phố và phân biệt với vạch xe buýt. */
export const WALK_LINE = "#1D4ED8";

import type { JourneyOption, LatLngPoint } from "@ticketbus/api-client";

export interface GuidePlan {
  option: JourneyOption;
  destName: string;
  dest: LatLngPoint;
}

// Chỉ giữ trong bộ nhớ: điểm đi, điểm đến không lưu lại sau khi tắt app
let current: GuidePlan | null = null;

export const setGuidePlan = (plan: GuidePlan | null) => {
  current = plan;
};
export const getGuidePlan = () => current;

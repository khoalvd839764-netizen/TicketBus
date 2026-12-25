import type { JourneyOption } from "@ticketbus/api-client";

export interface GuidePlan {
  option: JourneyOption;
  destName: string;
}

// Chỉ giữ trong bộ nhớ: điểm đi, điểm đến không lưu lại sau khi tắt app
let current: GuidePlan | null = null;

export const setGuidePlan = (plan: GuidePlan | null) => {
  current = plan;
};
export const getGuidePlan = () => current;

/** Phản ánh dịch vụ: docs/04-functions/service-feedback.md. */
export type FeedbackKind = "ATTITUDE" | "SKIPPED_STOP" | "LOST_ITEM" | "OTHER";
export type FeedbackStatus = "OPEN" | "ANSWERED";

export interface ServiceFeedback {
  id: string;
  number: number;
  kind: FeedbackKind;
  route: { id: string; ref: string; name: string };
  company_name: string;
  vehicle_plate: string | null;
  occurred_at: string;
  description: string;
  status: FeedbackStatus;
  reply: string | null;
  replied_at: string | null;
  created_at: string;
}

/** Bản cho Web Admin: tên rút gọn và số đã che. */
export interface StaffServiceFeedback extends ServiceFeedback {
  passenger_name: string;
  phone_masked: string;
}

export interface CreateFeedbackRequest {
  kind: FeedbackKind;
  route_id: string;
  occurred_at: string;
  description: string;
  vehicle_plate?: string;
}

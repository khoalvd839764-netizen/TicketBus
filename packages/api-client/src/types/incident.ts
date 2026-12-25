/** Báo khẩn cấp và sự cố chuyến (docs/04-functions/sos-incident.md). */
export type IncidentKind = "UNSPECIFIED" | "ASSAULT" | "MEDICAL" | "FIRE" | "ACCIDENT" | "BREAKDOWN" | "OTHER";

export interface RaiseIncidentRequest {
  /** UUID tạo trên máy; gửi lại cùng mã không tạo bản ghi mới. */
  id: string;
  shift_id: string;
  trip_id?: string | null;
  kind?: IncidentKind;
  lat?: number | null;
  lng?: number | null;
  pressed_at: string;
}

export interface UpdateIncidentRequest {
  kind?: IncidentKind;
  false_alarm?: boolean;
}

export interface IncidentHistoryQuery {
  /** "YYYY-MM-DD" theo giờ Việt Nam. */
  from?: string;
  to?: string;
  kind?: IncidentKind;
  cursor?: string;
  limit?: number;
}

export interface Incident {
  id: string;
  kind: IncidentKind;
  status: "NEW" | "ACKNOWLEDGED" | "RESOLVED";
  false_alarm: boolean;
  pressed_at: string;
  received_at: string;
  route_ref: string;
  vehicle_plate: string | null;
  user_name: string | null;
  lat: number | null;
  lng: number | null;
  acked_at: string | null;
  acked_by_name: string | null;
  resolved_at: string | null;
  resolution_note: string | null;
  resolved_by_name: string | null;
  company_name: string;
  /** Chưa ai nhận quá hạn: Quản lý Trung tâm cũng phải thấy. */
  escalated: boolean;
}

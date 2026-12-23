// Hợp đồng API Mốc 4 (docs/06-api/moc-4.md)

export interface ExitSignalStop {
  seq: number;
  name: string;
}

export interface ExitSignalRequest {
  signal_id: string;
  scan_on_id: string;
  lat?: number | null;
  lng?: number | null;
  accuracy_m?: number | null;
}

export interface ExitSignalResponse {
  signal_id: string;
  stop: ExitSignalStop | null;
  delivered: boolean;
}

export interface PosExitSignalItem {
  id: string;
  stop: ExitSignalStop | null;
  created_at: string;
}

export interface PosExitSignalsResponse {
  items: PosExitSignalItem[];
}

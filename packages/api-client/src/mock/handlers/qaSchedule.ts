import type { TimetableItem } from "../../types/dot8";
import type { TimetableCsvImportRow } from "../../types/qaSchedule";
import { fail, notFound, str, vnDay, type Endpoint } from "../core";
import { mockTimetables, recomputeMockTimetableChain } from "./dot8";

function prevDayIso(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
}

const MOCK_ROUTES = [
  { id: "route-150", ref: "150", name: "Bến xe Chợ Lớn – Ngã ba Tân Vạn" },
  { id: "route-008", ref: "08", name: "Bến xe Quận 8 – Đại học Quốc gia" },
  { id: "route-019", ref: "19", name: "Bến xe Sài Gòn – Đại học Quốc gia" },
];

function parseHhmmMin(val: string): number | null {
  const m = val.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}

function fmtMin(total: number): string {
  const m = ((total % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function buildTimesMock(mode: string, rules: Record<string, unknown>, depList?: string[]): { times: string[]; error?: string } {
  if (mode === "LIST") {
    const raw = depList ?? (Array.isArray(rules.departure_times) ? (rules.departure_times as string[]) : []);
    if (!raw.length) return { times: [], error: "Chế độ LIST bắt buộc có danh sách departure_times." };
    const mins = new Set<number>();
    for (const item of raw) {
      const p = parseHhmmMin(String(item));
      if (p === null) return { times: [], error: `Giờ '${item}' phải có dạng HH:MM.` };
      mins.add(p);
    }
    return { times: Array.from(mins).sort((a, b) => a - b).map(fmtMin) };
  }
  const tFirst = parseHhmmMin(String(rules.first_time ?? "05:30"));
  const tLast = parseHhmmMin(String(rules.last_time ?? "21:00"));
  const hw = Number(rules.headway_min ?? 15);
  if (tFirst === null || tLast === null) return { times: [], error: "first_time và last_time phải có dạng HH:MM." };
  if (tLast < tFirst) return { times: [], error: "Giờ cuối phải >= giờ đầu." };
  if (!Number.isInteger(hw) || hw < 1 || hw > 240) return { times: [], error: "Số phút mỗi chuyến phải từ 1 đến 240." };
  const out: string[] = [];
  let cur = tFirst;
  while (cur <= tLast && out.length < 300) {
    out.push(fmtMin(cur));
    cur += hw;
  }
  return { times: out };
}

export const qaScheduleEndpoints: Endpoint[] = [
  {
    method: "PATCH",
    pattern: "/api/v1/admin/timetables/{id}",
    roles: ["MANAGER:CENTER_OPS"],
    handle: ({ params, body }) => {
      const tt = mockTimetables.find((t) => t.id === params.id);
      if (!tt) return notFound("Lịch chạy");
      const today = vnDay();
      if (tt.valid_from <= today) {
        return fail(409, "TIMETABLE_ACTIVE", "Lịch chạy đã có hiệu lực không thể sửa trực tiếp; hãy tạo phiên bản mới.");
      }
      const nextVf = str(body.valid_from) || tt.valid_from;
      if (nextVf <= today) {
        return fail(422, "EFFECTIVE_DATE_INVALID", "Ngày hiệu lực của lịch chạy phải sau hôm nay.");
      }
      if (
        nextVf !== tt.valid_from &&
        mockTimetables.some(
          (other) =>
            other.id !== tt.id &&
            other.route_id === tt.route_id &&
            other.direction === tt.direction &&
            other.day_type === tt.day_type &&
            other.valid_from === nextVf,
        )
      ) {
        return fail(409, "TIMETABLE_EXISTS", "Đã có lịch chạy cùng tuyến, chiều, loại ngày và ngày hiệu lực này.");
      }
      const nextMode = (str(body.mode) as TimetableItem["mode"]) || tt.mode;
      const rules = { ...((body.headway_rules as Record<string, unknown>) ?? tt.headway_rules ?? {}) };
      const rawDur = body.duration_min ?? rules.duration_min;
      const dur = Number(rawDur);
      if (!rawDur || !Number.isInteger(dur) || dur < 5 || dur > 300) {
        return fail(422, "VALIDATION_ERROR", "Thời gian chạy một chuyến phải từ 5 đến 300 phút.");
      }
      rules.duration_min = dur;
      const depList = Array.isArray(body.departure_times) ? (body.departure_times as string[]) : undefined;
      if (depList) rules.departure_times = depList;
      const built = buildTimesMock(nextMode, rules, depList);
      if (built.error) return fail(422, "VALIDATION_ERROR", built.error);

      const oldVf = tt.valid_from;
      const oldVt = tt.valid_to;
      tt.mode = nextMode;
      tt.headway_rules = rules;
      tt.valid_from = nextVf;
      tt.trips_count = built.times.length;
      if (nextVf !== oldVf) {
        recomputeMockTimetableChain(tt.route_id, tt.direction, tt.day_type, {
          releasedPrevEnd: prevDayIso(oldVf),
          releasedNewTo: oldVt,
          resetId: tt.id,
        });
      }
      return { ...tt, affected_shift_dates: [] };
    },
  },
  {
    method: "DELETE",
    pattern: "/api/v1/admin/timetables/{id}",
    roles: ["MANAGER:CENTER_OPS"],
    handle: ({ params }) => {
      const idx = mockTimetables.findIndex((t) => t.id === params.id);
      if (idx === -1) return notFound("Lịch chạy");
      const tt = mockTimetables[idx];
      if (tt.valid_from <= vnDay()) {
        return fail(409, "TIMETABLE_ACTIVE", "Chỉ được xóa lịch chạy chưa có hiệu lực; lịch đã hiệu lực phải tạo phiên bản mới.");
      }
      const oldVf = tt.valid_from;
      const oldVt = tt.valid_to;
      mockTimetables.splice(idx, 1);
      recomputeMockTimetableChain(tt.route_id, tt.direction, tt.day_type, {
        releasedPrevEnd: prevDayIso(oldVf),
        releasedNewTo: oldVt,
      });
      return { deleted: true, id: params.id };
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/timetables/import-csv",
    roles: ["MANAGER:CENTER_OPS"],
    handle: ({ body }) => {
      const rawText = str(body.csv_text).replace(/^\uFEFF/, "").trim();
      const dryRun = body.dry_run !== false;
      if (!rawText) return fail(422, "VALIDATION_ERROR", "Tệp CSV rỗng.");
      const lines = rawText.split(/\r?\n/).filter((l) => l.trim().length > 0);
      if (lines.length < 2) return fail(422, "VALIDATION_ERROR", "Tệp CSV phải có dòng tiêu đề và ít nhất một dòng dữ liệu.");
      const headers = parseCsvLine(lines[0]).map((h) => h.trim().toLowerCase());
      const req = ["direction", "day_type", "mode", "duration_min", "valid_from"];
      const missing = req.filter((c) => !headers.includes(c));
      if (!headers.includes("route_ref") && !headers.includes("route_id")) missing.unshift("route_ref");
      if (missing.length) return fail(422, "VALIDATION_ERROR", `Tệp CSV thiếu cột: ${missing.join(", ")}.`);

      const today = vnDay();
      const seen = new Set<string>();
      const items: TimetableCsvImportRow[] = [];
      const toCreate: TimetableItem[] = [];

      for (let i = 1; i < lines.length; i += 1) {
        const cols = parseCsvLine(lines[i]);
        const row: Record<string, string> = {};
        headers.forEach((h, idx) => {
          row[h] = (cols[idx] ?? "").trim();
        });
        const rRefIn = row.route_ref ?? "";
        const rIdIn = row.route_id ?? "";
        const direction = (row.direction ?? "").toUpperCase();
        const dayType = (row.day_type ?? "").toUpperCase();
        const mode = (row.mode ?? "").toUpperCase();
        const validFrom = row.valid_from ?? "";
        const dur = Number(row.duration_min);

        let errCode: string | null = null;
        let errMsg: string | null = null;
        let tripsCount = 0;
        let firstTime: string | null = null;
        let lastTime: string | null = null;
        const route = rIdIn
          ? MOCK_ROUTES.find((r) => r.id === rIdIn)
          : MOCK_ROUTES.find((r) => r.ref.toUpperCase() === rRefIn.toUpperCase());

        if (!route) {
          errCode = "NOT_FOUND";
          errMsg = `Không tìm thấy tuyến '${rRefIn || rIdIn}'.`;
        } else if (direction !== "OUT" && direction !== "BACK") {
          errCode = "VALIDATION_ERROR";
          errMsg = "Chiều (direction) phải là OUT hoặc BACK.";
        } else if (!["WEEKDAY", "SATURDAY", "SUNDAY_HOLIDAY"].includes(dayType)) {
          errCode = "VALIDATION_ERROR";
          errMsg = "day_type phải là WEEKDAY, SATURDAY hoặc SUNDAY_HOLIDAY.";
        } else if (!["HEADWAY", "LIST"].includes(mode)) {
          errCode = "VALIDATION_ERROR";
          errMsg = "mode phải là HEADWAY hoặc LIST.";
        } else if (!Number.isInteger(dur) || dur < 5 || dur > 300) {
          errCode = "VALIDATION_ERROR";
          errMsg = "duration_min phải là số nguyên từ 5 đến 300 phút.";
        } else if (!/^\d{4}-\d{2}-\d{2}$/.test(validFrom) || validFrom <= today) {
          errCode = "EFFECTIVE_DATE_INVALID";
          errMsg = "valid_from phải có dạng YYYY-MM-DD và sau hôm nay.";
        } else {
          const rules: Record<string, unknown> = { duration_min: dur };
          let depList: string[] | undefined;
          if (mode === "LIST") {
            depList = (row.departure_times ?? "").split(/[\s,;|]+/).filter(Boolean);
            rules.departure_times = depList;
          } else {
            rules.first_time = row.first_time ?? "";
            rules.last_time = row.last_time ?? "";
            rules.headway_min = Number(row.headway_min);
          }
          const built = buildTimesMock(mode, rules, depList);
          if (built.error) {
            errCode = "VALIDATION_ERROR";
            errMsg = built.error;
          } else {
            const key = `${route.id}:${direction}:${dayType}:${validFrom}`;
            if (seen.has(key)) {
              errCode = "TIMETABLE_EXISTS";
              errMsg = "Trùng tuyến, chiều, loại ngày và ngày hiệu lực với dòng trước trong CSV.";
            } else if (
              mockTimetables.some(
                (t) => t.route_id === route.id && t.direction === direction && t.day_type === dayType && t.valid_from === validFrom,
              )
            ) {
              errCode = "TIMETABLE_EXISTS";
              errMsg = "Đã có lịch chạy cùng tuyến, chiều, loại ngày và ngày hiệu lực này.";
            } else {
              seen.add(key);
              tripsCount = built.times.length;
              firstTime = built.times[0] ?? null;
              lastTime = built.times[built.times.length - 1] ?? null;
              toCreate.push({
                id: `tt-csv-${Date.now()}-${i}`,
                route_id: route.id,
                route_ref: route.ref,
                route_name: route.name,
                direction: direction as "OUT" | "BACK",
                day_type: dayType as TimetableItem["day_type"],
                mode: mode as TimetableItem["mode"],
                headway_rules: rules,
                valid_from: validFrom,
                valid_to: null,
                trips_count: tripsCount,
              });
            }
          }
        }

        items.push({
          row: i + 1,
          route_ref: route?.ref ?? (rRefIn || rIdIn),
          route_name: route?.name ?? null,
          direction,
          day_type: dayType,
          mode,
          valid_from: validFrom,
          duration_min: Number.isFinite(dur) ? dur : null,
          trips_count: tripsCount,
          first_time: firstTime,
          last_time: lastTime,
          ok: errCode === null,
          error_code: errCode,
          error_message: errMsg,
        });
      }

      const errorCount = items.filter((x) => !x.ok).length;
      const validCount = items.length - errorCount;
      if (dryRun) {
        return {
          dry_run: true,
          total: items.length,
          valid_count: validCount,
          error_count: errorCount,
          created_count: 0,
          affected_shift_dates: [],
          items,
        };
      }
      if (errorCount > 0) {
        return fail(422, "CSV_IMPORT_INVALID", `Tệp CSV có ${errorCount} dòng lỗi. Vui lòng xem lại và sửa trước khi nhập.`);
      }
      toCreate.sort((a, b) => a.valid_from.localeCompare(b.valid_from));
      toCreate.forEach((item) => {
        mockTimetables.unshift(item);
        recomputeMockTimetableChain(item.route_id, item.direction, item.day_type, { resetId: item.id });
      });
      return {
        dry_run: false,
        total: items.length,
        valid_count: validCount,
        error_count: 0,
        created_count: toCreate.length,
        affected_shift_dates: [],
        items,
      };
    },
  },
];

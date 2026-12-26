/**
 * Dữ liệu lưu trên điện thoại (trừ token): người đang đăng nhập, lịch đã tải, xác nhận đơn vị.
 * Lịch gắn với mã người dùng và bị xóa khi đăng xuất hoặc đổi người.
 */
import type { StaffScheduleItem } from "@ticketbus/api-client";

export interface TextFiles {
  read(name: string): Promise<string | null>;
  write(name: string, content: string): Promise<void>;
  remove(name: string): Promise<void>;
  list(): Promise<string[]>;
}

export interface StaffUserMeta {
  id: string;
  username: string | null;
  full_name: string | null;
  company_id: string | null;
  company_name: string | null;
  roles: string[];
}

export interface WeekCache {
  updatedAt: string;
  items: StaffScheduleItem[];
}

export type Weeks = Record<string, WeekCache>;

const USER_FILE = "staff_user.json";
const UNIT_FILE = "staff_unit_confirmed.json";
const SCHEDULE_PREFIX = "staff_schedule_";
const MAX_WEEKS = 8;

const scheduleFile = (userId: string) => `${SCHEDULE_PREFIX}${userId}.json`;

/** Phản hồi đăng nhập trả thông tin ở trường `session`; tên đơn vị lấy sau qua /staff/me. */
export function userFromSession(
  session: { user_id: string; full_name: string | null; company_id: string | null; roles: Array<{ role: string }> },
  username: string,
): StaffUserMeta {
  return {
    id: session.user_id,
    username,
    full_name: session.full_name,
    company_id: session.company_id,
    company_name: null,
    roles: session.roles.map((r) => r.role),
  };
}

export function createStaffStore(files: TextFiles) {
  async function readJson<T>(name: string): Promise<T | null> {
    try {
      const raw = await files.read(name);
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      return null;
    }
  }

  return {
    loadUser: () => readJson<StaffUserMeta>(USER_FILE),
    saveUser: (user: StaffUserMeta) => files.write(USER_FILE, JSON.stringify(user)),

    async loadWeeks(userId: string): Promise<Weeks> {
      const data = await readJson<{ userId: string; weeks: Weeks }>(scheduleFile(userId));
      return data && data.userId === userId && data.weeks ? data.weeks : {};
    },

    async saveWeeks(userId: string, weeks: Weeks): Promise<void> {
      const keep = Object.keys(weeks).sort().slice(-MAX_WEEKS);
      const trimmed = Object.fromEntries(keep.map((k) => [k, weeks[k]]));
      await files.write(scheduleFile(userId), JSON.stringify({ userId, weeks: trimmed }));
    },

    /** Đăng xuất hoặc đổi người: xóa người dùng và mọi lịch đã lưu. Giữ xác nhận đơn vị. */
    async clearUserData(): Promise<void> {
      const names = await files.list();
      await Promise.all(
        names.filter((n) => n === USER_FILE || n.startsWith(SCHEDULE_PREFIX)).map((n) => files.remove(n)),
      );
    },

    /** Hỏi đơn vị một lần cho mỗi người trên điện thoại này; đổi đơn vị thì hỏi lại. */
    async isUnitConfirmed(userId: string, companyId: string | null): Promise<boolean> {
      const map = (await readJson<Record<string, string>>(UNIT_FILE)) ?? {};
      return map[userId] === (companyId ?? "");
    },

    async confirmUnit(userId: string, companyId: string | null): Promise<void> {
      const map = (await readJson<Record<string, string>>(UNIT_FILE)) ?? {};
      await files.write(UNIT_FILE, JSON.stringify({ ...map, [userId]: companyId ?? "" }));
    },
  };
}

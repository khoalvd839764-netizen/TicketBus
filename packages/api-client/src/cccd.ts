export interface ParsedCccd {
  cccdNumber: string;
  fullName: string;
  birthDateIso: string; // YYYY-MM-DD
  birthDateDisplay: string; // dd/MM/yyyy
  birthYear: number;
  gender: string;
  hometown: string;
}

/**
 * Bóc tách chuỗi QR trên CCCD gắn chip Việt Nam (dùng chung app Hành khách và Quầy):
 * "so_cccd|so_cmnd_cu|ho_ten|ddMMyyyy|gioi_tinh|noi_thuong_tru_que_quan|ngay_cap"
 * Ngày không tồn tại hoặc ở tương lai (giờ VN) thì coi là không đọc được.
 */
export function parseCccdQr(raw: string, now: number = Date.now()): ParsedCccd | null {
  const f = raw.trim().split("|");
  if (f.length < 4) return null;
  const num = f[0].trim();
  const dob = f[3].trim();
  if (!/^\d{12}$/.test(num) || !/^\d{8}$/.test(dob)) return null;
  const dd = Number(dob.slice(0, 2));
  const mm = Number(dob.slice(2, 4));
  const yyyy = Number(dob.slice(4, 8));
  if (yyyy < 1900) return null;
  const date = new Date(Date.UTC(yyyy, mm - 1, dd));
  if (date.getUTCFullYear() !== yyyy || date.getUTCMonth() !== mm - 1 || date.getUTCDate() !== dd) return null;
  const iso = date.toISOString().slice(0, 10);
  if (iso > new Date(now + 7 * 3600_000).toISOString().slice(0, 10)) return null;
  return {
    cccdNumber: num,
    fullName: (f[2] ?? "").trim(),
    birthDateIso: iso,
    birthDateDisplay: `${iso.slice(8)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`,
    birthYear: yyyy,
    gender: (f[4] ?? "").trim(),
    hometown: (f[5] ?? "").trim(),
  };
}

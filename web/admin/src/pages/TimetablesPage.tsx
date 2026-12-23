import React, { useState } from "react";
import type { TimetableMockItem } from "@ticketbus/api-client";
import { AlertBanner, DataTable, PageHeader, Tabs, type Column } from "../components";
import { useAuth } from "../features/auth/AuthContext";

const TABS: Array<{ value: TimetableMockItem["day_type"]; label: string }> = [
  { value: "WEEKDAY", label: "Ngày thường (AB4)" },
  { value: "SATURDAY", label: "Thứ bảy (AB11)" },
  { value: "SUNDAY_HOLIDAY", label: "Chủ nhật, lễ (AB12)" },
];

const MOCK_TIMETABLES: TimetableMockItem[] = [
  { id: "tt-1", route_ref: "01", route_name: "Bến Thành – Bến xe Chợ Lớn", day_type: "WEEKDAY", direction: "OUT", first_time: "05:00", last_time: "20:30", headway_min: 15, peak_headway_min: 10, trips_count: 72, valid_from: "2027-01-01" },
  { id: "tt-2", route_ref: "150", route_name: "Chợ Lớn – Bến xe Miền Đông mới", day_type: "WEEKDAY", direction: "OUT", first_time: "04:45", last_time: "21:00", headway_min: 12, peak_headway_min: 8, trips_count: 96, valid_from: "2027-01-01" },
  { id: "tt-3", route_ref: "01", route_name: "Bến Thành – Bến xe Chợ Lớn", day_type: "SATURDAY", direction: "OUT", first_time: "05:15", last_time: "20:00", headway_min: 18, peak_headway_min: 12, trips_count: 58, valid_from: "2027-01-01" },
  { id: "tt-4", route_ref: "150", route_name: "Chợ Lớn – Bến xe Miền Đông mới", day_type: "SATURDAY", direction: "OUT", first_time: "05:00", last_time: "20:30", headway_min: 15, peak_headway_min: 10, trips_count: 74, valid_from: "2027-01-01" },
  { id: "tt-5", route_ref: "01", route_name: "Bến Thành – Bến xe Chợ Lớn", day_type: "SUNDAY_HOLIDAY", direction: "OUT", first_time: "05:30", last_time: "19:30", headway_min: 20, peak_headway_min: 15, trips_count: 48, valid_from: "2027-01-01" },
];

export function TimetablesPage() {
  const { api } = useAuth();
  const [dayType, setDayType] = useState<TimetableMockItem["day_type"]>("WEEKDAY");
  const isReal = api.mode === "real";

  const rows = MOCK_TIMETABLES.filter((r) => r.day_type === dayType);
  const cols: Column<TimetableMockItem>[] = [
    { key: "ref", header: "Tuyến", width: 90, render: (r) => <strong>{r.route_ref}</strong> },
    { key: "name", header: "Hành trình", width: 280, render: (r) => r.route_name },
    { key: "span", header: "Khung giờ", width: 140, render: (r) => `${r.first_time} – ${r.last_time}` },
    { key: "hw", header: "Giãn cách", width: 140, render: (r) => `${r.headway_min} phút (cao điểm ${r.peak_headway_min}p)` },
    { key: "cnt", header: "Số chuyến/ngày", width: 130, align: "right", render: (r) => <span className="tb-num">{r.trips_count}</span> },
  ];

  return (
    <section className="tb-page" aria-labelledby="ab4-title">
      <PageHeader id="ab4-title" title="Lịch chạy" subtitle="Không qua Admin duyệt; áp dụng cho các ca sinh sau ngày hiệu lực">
        <Tabs label="Loại ngày" items={TABS} value={dayType} onChange={setDayType} />
      </PageHeader>

      {isReal ? (
        <AlertBanner tone="info">
          Chưa hỗ trợ trên server thật — API lịch chạy thuộc gói BE09 (Đợt 8). Hiện chỉ hiển thị giao diện mẫu.
        </AlertBanner>
      ) : (
        <DataTable className="tb-table--r68" columns={cols} rows={rows} caption="Lịch chạy theo loại ngày (mock)" />
      )}
    </section>
  );
}

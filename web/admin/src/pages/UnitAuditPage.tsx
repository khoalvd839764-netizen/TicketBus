import React, { useCallback } from "react";
import type { UnitAuditLog } from "@ticketbus/api-client";
import { ListState, PageHeader } from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { formatDateTime } from "../features/format";
import { PAGE_SIZE, usePagedList } from "../features/list/usePagedList";

const ACTIONS: Record<string, string> = {
  USER_CREATE: "Tạo tài khoản",
  USER_UPDATE: "Sửa tài khoản",
  USER_LOCK: "Khóa tài khoản",
  USER_UNLOCK: "Mở khóa",
  USER_PASSWORD_RESET_LINK: "Gửi link đặt lại mật khẩu",
  USER_PHONE_CHANGE_REQUEST: "Đề nghị đổi số",
  USER_PHONE_CHANGE_CONFIRM: "Xác nhận đổi số",
  USER_PHONE_CHANGE_REJECT: "Từ chối đổi số",
  USER_OFFBOARD: "Cho nghỉ việc",
  USER_JOIN_COMPANY: "Thêm vào đơn vị",
  SESSION_REVOKE_REMOTE: "Đăng xuất phiên từ xa",
  DEVICE_APPROVE: "Duyệt máy",
  DEVICE_APPROVE_EMERGENCY: "Duyệt máy khẩn cấp",
  DEVICE_REJECT: "Từ chối máy",
  DEVICE_REVOKE: "Thu hồi máy",
};

/** IT10: ai làm gì với tài khoản, thiết bị, phiên của đơn vị. */
export function UnitAuditPage() {
  const { api } = useAuth();
  const list = usePagedList<UnitAuditLog>(
    useCallback((cursor) => api.listUnitAuditLogs({ limit: PAGE_SIZE, cursor }), [api]),
  );
  return (
    <section className="tb-page" aria-labelledby="ua-title">
      <PageHeader id="ua-title" title="Nhật ký đơn vị" subtitle="Tài khoản, thiết bị, phiên" />
      <ListState list={list} emptyTitle="Chưa có thao tác nào">
        <table className="tb-table">
          <caption className="tb-sr-only">Nhật ký thao tác của đơn vị</caption>
          <thead>
            <tr>
              <th>Lúc</th>
              <th>Người làm</th>
              <th>Thao tác</th>
              <th>Đối tượng</th>
              <th>Lý do</th>
            </tr>
          </thead>
          <tbody>
            {list.items.map((l) => (
              <tr key={l.id}>
                <td>{formatDateTime(l.at)}</td>
                <td>{l.actor_name ?? "Hệ thống"}</td>
                <td>{ACTIONS[l.action] ?? l.action}</td>
                <td>{l.target_name ?? "—"}</td>
                <td>{l.reason ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ListState>
    </section>
  );
}

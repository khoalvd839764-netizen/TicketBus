import React, { useCallback } from "react";
import type { LoginHistoryItem } from "@ticketbus/api-client";
import { Badge, ListState } from "../../components";
import { useAuth } from "../auth/AuthContext";
import { formatDateTime } from "../format";
import { usePagedList } from "../list/usePagedList";

const APP_LABELS: Record<LoginHistoryItem["client"], string> = {
  pos: "App Soát vé",
  counter: "App Quầy",
  staff: "App Nhân viên",
  admin: "Web Admin",
};

const FAILURE_REASON_LABELS: Record<string, string> = {
  WRONG_PASSWORD: "Sai mật khẩu",
  WRONG_OTP: "Sai mã OTP",
  ACCOUNT_NOT_ACTIVE: "Tài khoản không hoạt động",
  CLIENT_ROLE_MISMATCH: "Sai loại ứng dụng",
  COMPANY_MISMATCH: "Khác đơn vị với máy",
  COMPANY_SUSPENDED: "Đơn vị đang tạm ngừng",
  COMPANY_NOT_ACTIVE: "Đơn vị chưa hoạt động",
  DEVICE_REJECTED: "Máy không được duyệt",
  DEVICE_REVOKED: "Máy đã bị thu hồi",
  DEVICE_SUSPENDED: "Máy đang bị tạm khóa",
  DEVICE_KIND_MISMATCH: "Sai loại máy",
  NO_SHIFT_TODAY: "Chưa được phân ca hôm nay",
  IT_REQUIRED: "Cần IT đơn vị chuẩn bị máy",
};

export function LoginHistory({ userId }: { userId: string }) {
  const { api } = useAuth();
  const list = usePagedList<LoginHistoryItem & { id: string }>(
    useCallback(
      async (cursor) => {
        const page = await api.listAdminLoginHistory(userId, { limit: 10, cursor });
        return {
          ...page,
          items: page.items.map((i, idx) => ({
            ...i,
            id: `${i.at}-${i.client}-${i.success === false ? "fail" : "ok"}-${idx}`,
          })),
        };
      },
      [api, userId],
    ),
  );

  return (
    <>
      <h2 className="tb-section-title">Lịch sử đăng nhập</h2>
      <ListState list={list} emptyTitle="Chưa đăng nhập lần nào">
        <div className="tb-table-wrap">
          <table className="tb-table">
            <caption className="tb-sr-only">Lịch sử đăng nhập</caption>
            <thead>
              <tr>
                <th>Thời gian</th>
                <th>Ứng dụng</th>
                <th>Máy</th>
                <th>Địa chỉ IP</th>
                <th>Kết quả</th>
                <th>Phiên</th>
              </tr>
            </thead>
            <tbody>
              {list.items.map((i) => {
                const ok = i.success !== false;
                const reasonText = i.failure_reason
                  ? FAILURE_REASON_LABELS[i.failure_reason] ?? i.failure_reason
                  : null;
                return (
                  <tr key={i.id}>
                    <td>{formatDateTime(i.at)}</td>
                    <td>{APP_LABELS[i.client]}</td>
                    <td>{i.device_label ?? "—"}</td>
                    <td className="tb-num">{i.ip_address ?? "—"}</td>
                    <td>
                      {ok ? (
                        <Badge tone="tot">Thành công</Badge>
                      ) : (
                        <div style={{ display: "grid", gap: 2 }}>
                          <Badge tone="xau">Thất bại</Badge>
                          {reasonText ? <span className="tb-muted">{reasonText}</span> : null}
                        </div>
                      )}
                    </td>
                    <td>
                      {!ok ? (
                        "—"
                      ) : i.active ? (
                        <Badge tone="tot">Đang mở</Badge>
                      ) : (
                        <span className="tb-muted">Đã đóng</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </ListState>
    </>
  );
}

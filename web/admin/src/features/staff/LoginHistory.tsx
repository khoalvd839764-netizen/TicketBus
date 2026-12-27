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

export function LoginHistory({ userId }: { userId: string }) {
  const { api } = useAuth();
  const list = usePagedList<LoginHistoryItem & { id: string }>(
    useCallback(
      async (cursor) => {
        const page = await api.listAdminLoginHistory(userId, { limit: 10, cursor });
        return { ...page, items: page.items.map((i) => ({ ...i, id: `${i.at}-${i.client}` })) };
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
                <th>Giờ đăng nhập</th>
                <th>Ứng dụng</th>
                <th>Máy</th>
                <th>Phiên</th>
              </tr>
            </thead>
            <tbody>
              {list.items.map((i) => (
                <tr key={i.id}>
                  <td>{formatDateTime(i.at)}</td>
                  <td>{APP_LABELS[i.client]}</td>
                  <td>{i.device_label ?? "—"}</td>
                  <td>{i.active ? <Badge tone="tot">Đang mở</Badge> : <span className="tb-muted">Đã đóng</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ListState>
    </>
  );
}

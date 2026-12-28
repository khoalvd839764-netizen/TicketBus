import React, { useCallback, useState } from "react";
import type {
  ChangeNoticeItem,
  FareGroupVersionsResponse,
  RouteVersionsResponse,
  VersionState,
} from "@ticketbus/api-client";
import { Badge, Button, DataTable, FilterBar, FilterSelect, ListState, Modal, StateView, type BadgeTone, type Column } from "../components";
import { useAuth } from "./auth/AuthContext";
import { errorText } from "./errors";
import { formatDayTime, formatMoney, formatVnDate } from "./format";
import { PAGE_SIZE, usePagedList } from "./list/usePagedList";
import { useResource } from "./list/useResource";

const VERSION_STATE_META: Record<VersionState, { label: string; tone: BadgeTone }> = {
  ACTIVE: { label: "Đang áp dụng", tone: "tot" },
  UPCOMING: { label: "Sắp áp dụng", tone: "cho" },
  EXPIRED: { label: "Hết hiệu lực", tone: "trung-tinh" },
};

const NOTICE_KIND_LABEL: Record<string, string> = {
  FARE: "Bảng giá",
  POLICY: "Chính sách",
  ROUTE: "Tuyến xe",
  COMPANY: "Đơn vị vận tải",
  PAYEE: "Tài khoản nhận tiền",
  REFUND: "Hoàn tiền",
};

export function FareGroupVersionsModal({
  fareGroupId,
  fareGroupName,
  onClose,
}: {
  fareGroupId: string;
  fareGroupName: string;
  onClose: () => void;
}) {
  const { api } = useAuth();
  const res = useResource<FareGroupVersionsResponse>(
    useCallback(() => api.listFareGroupVersions(fareGroupId), [api, fareGroupId]),
  );

  return (
    <Modal title={`Lịch sử phiên bản: ${fareGroupName}`} onClose={onClose}>
      {res.loading && !res.data ? (
        <StateView kind="loading" />
      ) : res.error ? (
        <StateView kind="error" message={errorText(res.error, "Không tải được lịch sử phiên bản bảng giá.")} />
      ) : !res.data || res.data.items.length === 0 ? (
        <StateView kind="empty" title="Chưa có phiên bản bảng giá nào." />
      ) : (
        <div className="tb-table-wrap">
          <table className="tb-table">
            <thead>
              <tr>
                <th>Hiệu lực</th>
                <th className="tb-num">Giá cơ bản</th>
                <th>Bậc theo trạm</th>
                <th>Trạng thái</th>
              </tr>
            </thead>
            <tbody>
              {res.data.items.map((v) => {
                const st = VERSION_STATE_META[v.status] ?? { label: v.status, tone: "trung-tinh" as const };
                return (
                  <tr key={v.id}>
                    <td>
                      {formatVnDate(v.valid_from)} – {v.valid_to ? formatVnDate(v.valid_to) : "Hiện tại"}
                    </td>
                    <td className="tb-num"><strong>{formatMoney(v.base_fare)}</strong></td>
                    <td>
                      {v.stop_bands.length === 0
                        ? "Đồng giá"
                        : v.stop_bands
                            .map((b) => `${b.from_stops}–${b.to_stops ?? "∞"} trạm: ${formatMoney(b.fare)}`)
                            .join("; ")}
                    </td>
                    <td><Badge tone={st.tone}>{st.label}</Badge></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="tb-modal-actions">
        <Button variant="secondary" onClick={onClose}>Đóng</Button>
      </div>
    </Modal>
  );
}

export function RouteVersionsModal({
  routeId,
  routeRef,
  routeName,
  onClose,
}: {
  routeId: string;
  routeRef: string;
  routeName: string;
  onClose: () => void;
}) {
  const { api } = useAuth();
  const res = useResource<RouteVersionsResponse>(
    useCallback(() => api.listRouteVersions(routeId), [api, routeId]),
  );

  return (
    <Modal title={`Lịch sử phiên bản: Tuyến ${routeRef}`} description={routeName} onClose={onClose}>
      {res.loading && !res.data ? (
        <StateView kind="loading" />
      ) : res.error ? (
        <StateView kind="error" message={errorText(res.error, "Không tải được lịch sử phiên bản tuyến.")} />
      ) : !res.data || res.data.items.length === 0 ? (
        <StateView kind="empty" title="Chưa có phiên bản tuyến nào." />
      ) : (
        <div className="tb-table-wrap">
          <table className="tb-table">
            <thead>
              <tr>
                <th>Hiệu lực</th>
                <th>Tên tuyến</th>
                <th>Nhóm giá</th>
                <th>Cách tính giá</th>
                <th>Trạng thái</th>
              </tr>
            </thead>
            <tbody>
              {res.data.items.map((v) => {
                const st = VERSION_STATE_META[v.status] ?? { label: v.status, tone: "trung-tinh" as const };
                return (
                  <tr key={v.id}>
                    <td>
                      {formatVnDate(v.valid_from)} – {v.valid_to ? formatVnDate(v.valid_to) : "Hiện tại"}
                    </td>
                    <td>{v.name}</td>
                    <td>{v.fare_group_name ?? "—"}</td>
                    <td>{v.fare_mode === "STOP_COUNT" ? "Theo số trạm" : "Đồng giá"}</td>
                    <td><Badge tone={st.tone}>{st.label}</Badge></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="tb-modal-actions">
        <Button variant="secondary" onClick={onClose}>Đóng</Button>
      </div>
    </Modal>
  );
}

export function ChangeNoticesModal({ onClose }: { onClose: () => void }) {
  const { api } = useAuth();
  const [kind, setKind] = useState("");
  const list = usePagedList<ChangeNoticeItem>(
    useCallback(
      (cursor) => api.listChangeNotices({ kind: kind || undefined, limit: PAGE_SIZE, cursor }),
      [api, kind],
    ),
  );

  const cols: Column<ChangeNoticeItem>[] = [
    {
      key: "kind",
      header: "Loại",
      width: 140,
      render: (n) => <strong>{NOTICE_KIND_LABEL[n.kind] ?? n.kind}</strong>,
    },
    {
      key: "reason",
      header: "Nội dung thay đổi",
      width: 280,
      render: (n) => (
        <div style={{ display: "grid", gap: 2 }}>
          <span>{n.reason}</span>
          {n.decision_no ? (
            <span className="tb-muted" style={{ fontSize: 12 }}>Quyết định: {n.decision_no}</span>
          ) : null}
        </div>
      ),
    },
    {
      key: "eff",
      header: "Hiệu lực",
      width: 120,
      render: (n) => (n.effective_from ? formatVnDate(n.effective_from) : "Ngay khi duyệt"),
    },
    {
      key: "sent",
      header: "Thông báo đã gửi",
      width: 160,
      render: (n) => (
        <div style={{ display: "grid", gap: 2 }}>
          <span>{n.notification_count > 0 ? `${n.notification_count} lượt gửi` : "Chưa gửi"}</span>
          {n.last_sent_at ? (
            <span className="tb-muted" style={{ fontSize: 12 }}>{formatDayTime(n.last_sent_at)}</span>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <Modal
      title="Thông báo thay đổi đã gửi"
      description="Tổng hợp các thay đổi đã duyệt và số lượt thông báo đã gửi tới hành khách, nhân viên"
      onClose={onClose}
    >
      <FilterBar>
        <FilterSelect
          label="Loại thay đổi"
          value={kind}
          onChange={setKind}
          options={[
            ["", "Tất cả"],
            ["FARE", "Bảng giá"],
            ["POLICY", "Chính sách"],
            ["ROUTE", "Tuyến xe"],
            ["COMPANY", "Đơn vị vận tải"],
          ]}
        />
      </FilterBar>
      <ListState list={list} emptyTitle="Chưa có thông báo thay đổi nào.">
        <DataTable columns={cols} rows={list.items.map((i) => ({ ...i, id: i.change_request_id }))} caption="Danh sách thông báo thay đổi" />
      </ListState>
      <div className="tb-modal-actions">
        <Button variant="secondary" onClick={onClose}>Đóng</Button>
      </div>
    </Modal>
  );
}

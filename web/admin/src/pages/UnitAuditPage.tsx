import React, { useCallback, useState } from "react";
import type { UnitAuditLog, UnitAuditQuery } from "@ticketbus/api-client";
import { FilterSelect, ListState, PageHeader, ShortRef } from "../components";
import { auditActionLabel } from "../features/auditLabels";
import { useAuth } from "../features/auth/AuthContext";
import { formatDateTime } from "../features/format";
import { PAGE_SIZE, usePagedList } from "../features/list/usePagedList";

const STAFF_ROLE_NAMES: Record<string, string> = {
  CREW: "Nhân viên xe",
  CASHIER: "Thu ngân",
};

function formatRoles(roles?: string[] | null): string {
  if (!roles || roles.length === 0) return "—";
  return roles.map((r) => STAFF_ROLE_NAMES[r] ?? r).join(", ");
}

function roleDiffText(log: UnitAuditLog): string | null {
  if (log.action !== "USER_UPDATE") return null;
  if (!log.roles_before && !log.roles_after) return null;
  const before = formatRoles(log.roles_before);
  const after = formatRoles(log.roles_after);
  if (before === after) return null;
  return `Vai trò: ${before} → ${after}`;
}

/** IT10: ai làm gì với tài khoản, thiết bị, phiên của đơn vị. */
export function UnitAuditPage() {
  const { api } = useAuth();
  const [group, setGroup] = useState<NonNullable<UnitAuditQuery["group"]> | "">("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const list = usePagedList<UnitAuditLog>(
    useCallback(
      (cursor) =>
        api.listUnitAuditLogs({
          group: group || undefined,
          from: from || undefined,
          to: to || undefined,
          limit: PAGE_SIZE,
          cursor,
        }),
      [api, group, from, to],
    ),
  );

  return (
    <section className="tb-page" aria-labelledby="ua-title">
      <PageHeader id="ua-title" title="Nhật ký đơn vị" subtitle="Tài khoản, thiết bị, phiên" />

      <div className="tb-filters" role="search">
        <FilterSelect
          label="Nhóm"
          value={group}
          onChange={(v) => setGroup(v as NonNullable<UnitAuditQuery["group"]> | "")}
          options={[
            ["", "Tất cả nhóm"],
            ["account", "Tài khoản"],
            ["device", "Thiết bị"],
            ["session", "Phiên"],
          ]}
        />
        <label className="tb-filter-date">
          <span className="tb-muted">Từ ngày</span>
          <input
            type="date"
            className="tb-input tb-input--compact"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label className="tb-filter-date">
          <span className="tb-muted">Đến ngày</span>
          <input
            type="date"
            className="tb-input tb-input--compact"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
      </div>

      <ListState list={list} emptyTitle="Chưa có thao tác nào">
        <div className="tb-table-wrap">
          <table className="tb-table">
            <caption className="tb-sr-only">Nhật ký thao tác của đơn vị</caption>
            <thead>
              <tr>
                <th>Lúc</th>
                <th>Người làm</th>
                <th>Thao tác</th>
                <th>Đối tượng</th>
                <th>Chi tiết / Lý do</th>
              </tr>
            </thead>
            <tbody>
              {list.items.map((l) => {
                const roleDiff = roleDiffText(l);
                return (
                  <tr key={l.id}>
                    <td>{formatDateTime(l.at)}</td>
                    <td>{l.actor_name ?? "Hệ thống"}</td>
                    <td>{auditActionLabel(l.action)}</td>
                    <td>{l.target_name ?? "—"}</td>
                    <td>
                      {roleDiff ? <div>{roleDiff}</div> : null}
                      {l.reason ? <div>{l.reason}</div> : null}
                      {l.reference ? (
                        <div className="tb-muted">
                          <ShortRef value={l.reference} prefix="Làm từ yêu cầu hỗ trợ" />
                        </div>
                      ) : null}
                      {!roleDiff && !l.reason && !l.reference ? "—" : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </ListState>
    </section>
  );
}

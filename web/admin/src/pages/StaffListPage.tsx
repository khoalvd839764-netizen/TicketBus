import React, { useCallback, useEffect, useState } from "react";
import type { AdminUser, UserStatus } from "@ticketbus/api-client";
import {
  AlertBanner,
  Badge,
  Button,
  DataTable,
  FilterBar,
  FilterSelect,
  ListState,
  PageHeader,
  ReadOnlyBanner,
  type Column,
} from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { formatRoleList, userStatusMeta } from "../features/auth/roles";
import { clearFlash, peekFlash } from "../features/flash";
import { ensureMaskedPhone } from "../features/format";
import { PAGE_SIZE, useDebounced, usePagedList } from "../features/list/usePagedList";

export function StaffListPage({
  mode,
  onNavigate,
}: {
  mode: "it" | "company" | "center";
  onNavigate: (path: string) => void;
}) {
  const { api } = useAuth();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<UserStatus | "">("");
  const [roleFilter, setRoleFilter] = useState<"" | "CREW" | "CASHIER">("");
  const [flash] = useState<string | null>(() => (mode === "it" ? peekFlash("/it/staff") : null));
  useEffect(() => clearFlash("/it/staff"), []);
  const search = useDebounced(q.trim());
  const list = usePagedList(
    useCallback(
      (cursor) =>
        api.listAdminUsers({
          q: search || undefined,
          status: status || undefined,
          limit: PAGE_SIZE,
          cursor,
        }),
      [api, search, status],
    ),
  );

  // Server chưa lọc theo vai trò: đang lọc thì tải nốt các trang để không thiếu người
  const { nextCursor, loading, loadingMore, error, loadMore } = list;
  useEffect(() => {
    if (roleFilter && nextCursor && !loading && !loadingMore && !error) void loadMore();
  }, [roleFilter, nextCursor, loading, loadingMore, error, loadMore]);

  const columns: Column<AdminUser>[] = [
    {
      key: "name",
      header: "Họ tên",
      width: 200,
      render: (u) => <strong>{u.full_name || u.username || "—"}</strong>,
    },
    { key: "roles", header: "Vai trò", width: 248, render: (u) => formatRoleList(u.roles) },
  ];
  if (mode === "center") {
    columns.push({
      key: "company",
      header: "Đơn vị",
      width: 240,
      render: (u) => u.company_name || "Trung tâm",
    });
  }
  columns.push({
    key: "phone",
    header: "Số điện thoại",
    width: 232,
    render: (u) => ensureMaskedPhone(u.phone),
  });
  if (mode !== "it") {
    columns.push({
      key: "hours",
      header: "Giờ làm tuần này",
      width: 144,
      align: "right",
      render: (u) => (
        <span className="tb-num tb-hours">
          {u.week_hours !== null ? `${u.week_hours} giờ` : "—"}
        </span>
      ),
    });
  }
  columns.push({
    key: "status",
    header: "Trạng thái",
    width: 180,
    render: (u) => {
      // AD4: đề nghị đổi số đang chờ Quản lý đơn vị xác nhận.
      if (mode === "company" && u.pending_phone) return <Badge tone="cho">Chờ xác nhận</Badge>;
      const meta = userStatusMeta(u.status, true);
      if (mode === "it" && u.pending_phone) {
        return (
          <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
            <Badge tone={meta.tone}>{meta.label}</Badge>
            <Badge tone="cho">Chờ đổi số</Badge>
          </span>
        );
      }
      return <Badge tone={meta.tone}>{meta.label}</Badge>;
    },
  });
  if (mode !== "center") {
    const label = mode === "it" ? "Mở" : "Xem";
    columns.push({
      key: "actions",
      header: "",
      align: "right",
      width: 124,
      render: (u) => (
        <Button
          size="table"
          variant="secondary"
          aria-label={`${label} ${u.full_name}`}
          onClick={() => onNavigate(`/${mode}/staff/${u.id}`)}
        >
          {label}
        </Button>
      ),
    });
  }

  const count =
    list.loading || list.error ? "" : `${list.items.length}${list.nextCursor ? "+" : ""} người`;
  const subtitle =
    mode === "company"
      ? [count, "Tài khoản do IT đơn vị tạo"].filter(Boolean).join(". ")
      : mode === "center"
        ? [count, "trên toàn hệ thống"].filter(Boolean).join(" ")
        : count || "Nhân viên của đơn vị";

  return (
    <section className="tb-page" aria-labelledby="staff-list-title">
      <PageHeader id="staff-list-title" title="Nhân viên" subtitle={subtitle}>
        {mode === "it" ? (
          <>
            <Button variant="secondary" onClick={() => onNavigate("/it/sessions")}>
              Phiên đang mở
            </Button>
            <Button onClick={() => onNavigate("/it/staff/new")}>Thêm nhân viên</Button>
          </>
        ) : null}
      </PageHeader>

      {mode === "center" ? <ReadOnlyBanner owner="IT đơn vị" /> : null}
      {flash ? <AlertBanner tone="ok">{flash}</AlertBanner> : null}

      <FilterBar searchValue={q} onSearchChange={setQ}>
        <FilterSelect
          label="Vai trò"
          value={roleFilter}
          onChange={(v) => setRoleFilter(v as "" | "CREW" | "CASHIER")}
          options={[
            ["", "Mọi vai trò"],
            ["CREW", "Nhân viên xe"],
            ["CASHIER", "Thu ngân"],
          ]}
        />
        <FilterSelect
          label="Trạng thái"
          value={status}
          onChange={setStatus}
          options={[
            ["", "Mọi trạng thái"],
            ["ACTIVE", "Đang làm"],
            ["LOCKED", "Đã khóa"],
            ["PENDING", "Chờ xác nhận"],
          ]}
        />
      </FilterBar>

      <ListState list={list} emptyTitle="Không có nhân viên nào phù hợp">
        <DataTable
          columns={columns}
          rows={
            roleFilter
              ? list.items.filter((u) => u.roles.some((r) => r.role === roleFilter))
              : list.items
          }
          caption="Danh sách nhân viên"
        />
      </ListState>
    </section>
  );
}

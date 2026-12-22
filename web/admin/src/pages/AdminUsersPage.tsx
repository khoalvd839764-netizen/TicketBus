import React, { useCallback, useState } from "react";
import type { AdminUser, UserStatus } from "@ticketbus/api-client";
import {
  AlertBanner,
  Badge,
  Button,
  ConfirmModal,
  DataTable,
  FilterBar,
  FilterSelect,
  ListState,
  PageHeader,
  type Column,
} from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { formatRoleList, userStatusMeta } from "../features/auth/roles";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { formatRecent } from "../features/format";
import { PAGE_SIZE, useDebounced, usePagedList } from "../features/list/usePagedList";
import { useResource } from "../features/list/useResource";

export function AdminUsersPage({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { api, adminMe } = useAuth();
  const { busy, run } = useAsyncAction();

  const [q, setQ] = useState("");
  const [status, setStatus] = useState<UserStatus | "">("");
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
  const companies = useResource(useCallback(() => api.listAdminCompanies(), [api]));
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [target, setTarget] = useState<AdminUser | null>(null);

  const understaffed = (companies.data?.items ?? []).filter(
    (c) => c.status === "ACTIVE" && c.manager_count !== null && c.manager_count < 2,
  );

  async function confirmUser(user: AdminUser) {
    setMsg(null);
    await run(async () => {
      try {
        await api.confirmAdminUser(user.id);
        setMsg({ tone: "ok", text: `Đã xác nhận tài khoản ${user.full_name ?? user.username}.` });
        void list.reload();
        void companies.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không xác nhận được tài khoản.") });
      }
      setTarget(null);
    });
  }

  const columns: Column<AdminUser>[] = [
    {
      key: "name",
      header: "Họ tên",
      width: 218,
      render: (u) => <strong>{u.full_name || u.username || "—"}</strong>,
    },
    { key: "roles", header: "Vai trò", width: 208, render: (u) => formatRoleList(u.roles) },
    {
      key: "scope",
      header: "Phạm vi",
      width: 188,
      render: (u) => u.company_name ?? "Toàn hệ thống",
    },
    {
      key: "login",
      header: "Đăng nhập gần nhất",
      width: 218,
      render: (u) => formatRecent(u.last_login_at),
    },
    {
      key: "status",
      header: "Trạng thái",
      width: 150,
      render: (u) => (
        <Badge tone={userStatusMeta(u.status).tone}>{userStatusMeta(u.status).label}</Badge>
      ),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      width: 138,
      // Người tạo không được tự xác nhận: họ chỉ thấy "Mở".
      render: (u) =>
        u.status === "PENDING" && u.created_by !== adminMe?.session.user_id ? (
          <Button size="table" aria-label={`Xác nhận ${u.full_name}`} onClick={() => setTarget(u)}>
            Xác nhận
          </Button>
        ) : (
          <Button
            size="table"
            variant="secondary"
            aria-label={`Mở ${u.full_name}`}
            onClick={() => onNavigate(`/admin/users/${u.id}`)}
          >
            Mở
          </Button>
        ),
    },
  ];

  return (
    <section className="tb-page" aria-labelledby="aa4-title">
      <PageHeader id="aa4-title" title="Tài khoản quản lý" subtitle="Chỉ Admin tạo được">
        <Button variant="secondary" onClick={() => onNavigate("/admin/sessions")}>
          Phiên đang mở
        </Button>
        <Button onClick={() => onNavigate("/admin/users/new")}>Thêm tài khoản</Button>
      </PageHeader>

      <FilterBar searchValue={q} onSearchChange={setQ}>
        <FilterSelect
          label="Trạng thái"
          value={status}
          onChange={setStatus}
          options={[
            ["", "Mọi trạng thái"],
            ["ACTIVE", "Đang dùng"],
            ["PENDING", "Chờ xác nhận"],
            ["LOCKED", "Đã khóa"],
          ]}
        />
      </FilterBar>

      {msg ? <AlertBanner tone={msg.tone}>{msg.text}</AlertBanner> : null}

      <ListState list={list}>
        <DataTable columns={columns} rows={list.items} caption="Danh sách tài khoản quản lý" />
      </ListState>

      {understaffed.length > 0 ? (
        <AlertBanner tone="warn">
          {understaffed.map((c) => c.name).join(" và ")} chưa đủ 2 Quản lý đơn vị đang dùng. Hãy
          thêm người cho từng đơn vị.
        </AlertBanner>
      ) : null}

      <ConfirmModal
        open={target !== null}
        title="Xác nhận tài khoản mới?"
        description={
          target
            ? `Kích hoạt tài khoản ${target.full_name ?? target.username} (${formatRoleList(target.roles)}). Xác nhận xong, link đặt mật khẩu mới được gửi đi.`
            : ""
        }
        confirmLabel="Xác nhận tài khoản"
        busy={busy}
        onCancel={() => setTarget(null)}
        onConfirm={() => {
          if (target) void confirmUser(target);
        }}
      />
    </section>
  );
}

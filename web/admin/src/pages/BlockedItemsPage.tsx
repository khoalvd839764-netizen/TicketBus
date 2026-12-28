import React, { useCallback, useState } from "react";
import type { AdminCard, BlockedItem, DebtAccount, DebtPage } from "@ticketbus/api-client";
import {
  AlertBanner,
  Badge,
  Button,
  DataTable,
  FormField,
  ListState,
  Modal,
  PageHeader,
  RevealPhoneButton,
  Tabs,
  type Column,
} from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { formatDayTime, formatMoney, formatNumber, formatVnDate } from "../features/format";
import type { PageResult } from "../features/list/pagedList";
import { PAGE_SIZE, useDebounced, usePagedList } from "../features/list/usePagedList";
import { BLOCK_REASON, blockedItemLabel } from "../features/views";

export interface BlockedItemsPageProps {
  onNavigate: (path: string) => void;
}

type Tab = "blocked" | "debt" | "cards";
type DebtRow = DebtAccount & { id: string };

const TABS: Array<{ value: Tab; label: string }> = [
  { value: "blocked", label: "Đang chặn" },
  { value: "debt", label: "Đang nợ" },
  { value: "cards", label: "Tất cả thẻ" },
];

const debtReason = (r: DebtAccount) => {
  if (!r.scan_count) return "Ghi nợ";
  const routes = r.routes.map((x) => x.ref).join(" và ");
  return `${r.scan_count} lượt lúc mất mạng${routes ? `, tuyến ${routes}` : ""}`;
};

function cardStatus(c: AdminCard) {
  if (c.under_review) return <Badge tone="cho">Chờ xem lại</Badge>;
  if (c.status === "ACTIVE") return <Badge tone="tot">Đang dùng</Badge>;
  return <Badge tone="trung-tinh">{c.status === "LOCKED" ? "Đã khóa" : "Đã trả"}</Badge>;
}

export function BlockedItemsPage({ onNavigate }: BlockedItemsPageProps) {
  const { api } = useAuth();
  const { busy, run } = useAsyncAction();
  const [tab, setTab] = useState<Tab>("blocked");
  const [q, setQ] = useState("");
  const [selectedUser, setSelectedUser] = useState<BlockedItem | null>(null);
  const [unblockReason, setUnblockReason] = useState("");
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const search = useDebounced(q.trim());

  const list = usePagedList<unknown>(
    useCallback(
      (cursor): Promise<PageResult<unknown>> => {
        const query = { q: search || undefined, limit: PAGE_SIZE, cursor };
        if (tab === "blocked") return api.listBlockedItems(query);
        if (tab === "debt") return api.listDebtAccounts(query);
        return api.listAdminCards(query);
      },
      [api, tab, search],
    ),
  );

  const view = (cardId: string) => (
    <Button size="table" variant="secondary" onClick={() => onNavigate(`/center/cards/${cardId}`)}>
      Xem
    </Button>
  );

  const renderTable = () => {
    if (tab === "blocked") {
      const rows = list.items as BlockedItem[];
      const cols: Column<BlockedItem>[] = [
        { key: "label", header: "Tài khoản, thẻ", width: 220, render: (r) => <strong>{blockedItemLabel(r)}</strong> },
        { key: "reason", header: "Lý do", width: 280, render: (r) => BLOCK_REASON[r.reason] ?? r.reason },
        {
          key: "debt",
          header: "Số nợ",
          width: 106,
          align: "right",
          render: (r) => (
            <span className={`tb-fig ${r.debt > 0 ? "tb-text-danger" : ""}`}>
              {formatMoney(r.debt)}
            </span>
          ),
        },
        { key: "at", header: "Từ lúc", width: 198, render: (r) => formatDayTime(r.blocked_at) },
        {
          key: "state",
          header: "Tình trạng",
          width: 192,
          render: (r) => (
            <Badge tone={r.state === "BLOCKED" ? "xau" : r.state === "UNDER_REVIEW" ? "cho" : "trung-tinh"}>
              {r.state === "BLOCKED" ? "Đang chặn" : r.state === "UNDER_REVIEW" ? "Chờ xem lại" : "Đã khóa"}
            </Badge>
          ),
        },
        {
          key: "act",
          header: "",
          width: 124,
          align: "right" as const,
          render: (r: BlockedItem) =>
            r.target_type === "CARD" ? (
              view(r.target_id)
            ) : r.target_type !== "USER" ? null : (
              <Button
                size="table"
                variant="secondary"
                onClick={() => {
                  setSelectedUser(r);
                  setUnblockReason("");
                }}
              >
                Chi tiết
              </Button>
            ),
        },
      ];
      return <DataTable className="tb-table--r68" columns={cols} rows={rows} caption="Danh sách đang chặn" />;
    }

    if (tab === "debt") {
      const rows: DebtRow[] = (list.items as DebtAccount[]).map((r) => ({ ...r, id: r.user_id }));
      const cols: Column<DebtRow>[] = [
        { key: "phone", header: "Tài khoản, thẻ", width: 218, render: (r) => <strong>{r.phone_masked}</strong> },
        { key: "why", header: "Lý do", width: 330, render: debtReason },
        { key: "debt", header: "Số nợ", width: 120, align: "right", render: (r) => <span className="tb-fig">{formatMoney(r.debt)}</span> },
        { key: "since", header: "Từ lúc", width: 220, render: (r) => formatDayTime(r.since) },
        { key: "state", header: "Tình trạng", width: 232, render: () => <Badge tone="xau">Đang chặn</Badge> },
      ];
      return <DataTable className="tb-table--r68" columns={cols} rows={rows} caption="Danh sách tài khoản đang nợ" />;
    }

    const cols: Column<AdminCard>[] = [
      { key: "uid", header: "Thẻ", width: 178, render: (r) => <strong>Thẻ {r.uid_suffix}</strong> },
      { key: "owner", header: "Chủ tài khoản", width: 240, render: (r) => r.owner_phone_masked },
      { key: "manager", header: "Người quản lý hộ", width: 238, render: (r) => r.manager_phone_masked ?? "Không có" },
      { key: "issued", header: "Phát ngày", width: 158, render: (r) => formatVnDate(r.issued_at) },
      { key: "status", header: "Tình trạng", width: 182, render: cardStatus },
      { key: "act", header: "", width: 124, align: "right", render: (r) => view(r.id) },
    ];
    return <DataTable className="tb-table--r68" columns={cols} rows={list.items as AdminCard[]} caption="Danh sách thẻ vật lý" />;
  };

  const debt = tab === "debt" && !list.loading ? (list.last as unknown as DebtPage | null) : null;
  const subtitle =
    tab === "cards"
      ? "Thẻ NFC đã phát trên toàn hệ thống"
      : debt
        ? `${formatNumber(debt.total_accounts)} tài khoản đang nợ, tổng ${formatMoney(debt.total_debt)}`
        : "Tìm theo số điện thoại hoặc số thẻ";

  return (
    <section className="tb-page" aria-labelledby="blocked-title">
      <PageHeader id="blocked-title" title="Thẻ, chặn, nợ" subtitle={subtitle} />
      {msg ? (
        <div style={{ marginBottom: 14 }}>
          <AlertBanner tone={msg.tone}>{msg.text}</AlertBanner>
        </div>
      ) : null}

      <div className="tb-filter-row tb-filter-row--end">
        <Tabs label="Nhóm tra cứu" items={TABS} value={tab} onChange={setTab} />
        <label className={`tb-search ${tab === "blocked" ? "" : "tb-search--bare"}`}>
          <span className={tab === "blocked" ? "tb-label" : "tb-sr-only"}>Tìm</span>
          <input
            type="search"
            className="tb-input"
            placeholder="09xx xxx xxx hoặc số thẻ"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
      </div>

      <ListState
        list={{ ...list, loading: list.loading && !list.items.length }}
        emptyTitle={
          search
            ? "Không tìm thấy mục nào."
            : tab === "blocked"
              ? "Không có mục nào đang bị chặn."
              : tab === "debt"
                ? "Không có tài khoản nào đang nợ."
                : "Chưa có thẻ nào."
        }
      >
        {renderTable()}
      </ListState>

      {selectedUser ? (
        <Modal
          title={`Chi tiết mục bị chặn: ${blockedItemLabel(selectedUser)}`}
          busy={busy}
          onClose={() => {
            if (!busy) setSelectedUser(null);
          }}
        >
          <div style={{ display: "grid", gap: 8, marginBottom: 14 }}>
            <div>
              <strong>Lý do chặn:</strong> {BLOCK_REASON[selectedUser.reason] ?? selectedUser.reason}
            </div>
            <div>
              <strong>Số nợ hiện tại:</strong>{" "}
              <span className={selectedUser.debt > 0 ? "tb-text-danger" : ""}>
                {formatMoney(selectedUser.debt)}
              </span>
            </div>
            <div>
              <strong>Chặn từ lúc:</strong> {formatDayTime(selectedUser.blocked_at)}
            </div>
            <div style={{ marginTop: 4 }}>
              <RevealPhoneButton userId={selectedUser.target_id} maskedPhone={selectedUser.label} />
            </div>
          </div>

          {selectedUser.debt > 0 ? (
            <AlertBanner tone="error">
              Tài khoản đang còn nợ {formatMoney(selectedUser.debt)}. Khách hàng cần nạp tiền để hệ
              thống tự động trừ nợ và gỡ chặn.
            </AlertBanner>
          ) : (
            <FormField id="unblock-user-reason" label="Lý do mở khóa tài khoản *">
              <textarea
                id="unblock-user-reason"
                className="tb-input"
                rows={3}
                value={unblockReason}
                onChange={(e) => setUnblockReason(e.target.value)}
                placeholder="Nhập lý do mở khóa (tối thiểu 5 ký tự)..."
              />
            </FormField>
          )}

          <div className="tb-action-bar" style={{ marginTop: 14, justifyContent: "flex-end" }}>
            <Button variant="secondary" disabled={busy} onClick={() => setSelectedUser(null)}>
              Đóng
            </Button>
            {selectedUser.debt <= 0 ? (
              <Button
                variant="primary"
                disabled={busy || unblockReason.trim().length < 5}
                onClick={() => {
                  void run(async () => {
                    try {
                      await api.unblockAdminUser(selectedUser.target_id, unblockReason.trim());
                      setMsg({ tone: "ok", text: `Đã mở khóa tài khoản ${selectedUser.label}.` });
                      setSelectedUser(null);
                      await list.reload();
                    } catch (err) {
                      setMsg({ tone: "error", text: errorText(err, "Không thể mở khóa tài khoản.") });
                    }
                  });
                }}
              >
                Mở khóa tài khoản
              </Button>
            ) : null}
          </div>
        </Modal>
      ) : null}
    </section>
  );
}

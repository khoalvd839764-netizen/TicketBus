import React, { useCallback, useState } from "react";
import type { AdminSession } from "@ticketbus/api-client";
import {
  AlertBanner,
  Button,
  ConfirmModal,
  DataTable,
  ListState,
  type Column,
} from "../../components";
import { useAuth } from "../auth/AuthContext";
import { useAsyncAction } from "../auth/useAsyncAction";
import { errorText } from "../errors";
import { PAGE_SIZE, usePagedList } from "../list/usePagedList";

type Row = AdminSession & { id: string };

/** Phần chung của AA18 và AF9: dải số liệu, bảng phiên, đăng xuất từ xa. */
export function SessionList({
  caption,
  stats,
  columns,
}: {
  caption: string;
  /** Mục cuối là số cần kiểm tra. */
  stats: (items: AdminSession[]) => Array<[string, number]>;
  columns: Column<Row>[];
}) {
  const { api } = useAuth();
  const { busy, run } = useAsyncAction();
  const list = usePagedList(
    useCallback((cursor) => api.listAdminSessions({ limit: PAGE_SIZE, cursor }), [api]),
  );
  const [target, setTarget] = useState<Row | null>(null);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const figures = stats(list.items);
  // Chưa tải xong hoặc còn trang sau thì không nói con số đó là tổng.
  const known = !list.loading && !(list.error && !list.items.length);
  const more = list.nextCursor ? "+" : "";

  async function revoke(reason: string) {
    if (!target) return;
    setMsg(null);
    await run(async () => {
      try {
        await api.revokeAdminSession(target.session_id, { reason });
        setMsg({ tone: "ok", text: "Đã đăng xuất phiên từ xa." });
        void list.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không đăng xuất được phiên.") });
      }
      setTarget(null);
    });
  }

  const actions: Column<Row> = {
    key: "actions",
    header: "",
    align: "right",
    width: 136,
    render: (s) =>
      s.is_current ? null : (
        <Button
          size="table"
          variant="danger"
          aria-label={`Đăng xuất ${s.full_name}`}
          onClick={() => setTarget(s)}
        >
          Đăng xuất
        </Button>
      ),
  };

  return (
    <>
      <div className="tb-glass tb-stats">
        <img src="/assets/trong-dong-chim-xanh.png" alt="" />
        {figures.map(([label, value], i) => (
          <dl key={label}>
            <div>
              <dt>{label}</dt>
              <dd className={i === figures.length - 1 && value > 0 ? "tb-stat--accent" : undefined}>
                {known ? `${value}${more}` : "—"}
              </dd>
            </div>
          </dl>
        ))}
      </div>

      {msg ? <AlertBanner tone={msg.tone}>{msg.text}</AlertBanner> : null}

      <ListState list={list} emptyTitle="Không có phiên nào đang mở">
        <DataTable
          caption={caption}
          columns={[...columns, actions]}
          rows={list.items.map((s) => ({ ...s, id: s.session_id }))}
          rowClassName={(s) => (s.multi_device ? "tb-row--highlight" : "")}
        />
      </ListState>

      <ConfirmModal
        open={target !== null}
        title="Đăng xuất phiên từ xa?"
        description={
          target
            ? `Phiên của ${target.full_name || target.phone_masked} trên ${target.device_label || "thiết bị này"} sẽ bị thu hồi ngay.`
            : ""
        }
        confirmLabel="Đăng xuất phiên"
        danger
        requireReason
        busy={busy}
        onCancel={() => setTarget(null)}
        onConfirm={(reason) => void revoke(reason)}
      />
    </>
  );
}

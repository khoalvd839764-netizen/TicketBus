import React, { useCallback, useState } from "react";
import type { AdminDevice, DevicePage } from "@ticketbus/api-client";
import {
  AlertBanner,
  Button,
  ConfirmModal,
  DataTable,
  ListState,
  PageHeader,
  type Column,
} from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { deviceKindLabel } from "../features/auth/roles";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { deviceName, shiftText, suggestName } from "../features/devices/devices";
import { errorText } from "../features/errors";
import { formatTime } from "../features/format";
import { PAGE_SIZE, usePagedList } from "../features/list/usePagedList";

export function DeviceBatchApprovePage({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { api } = useAuth();
  const { busy, run } = useAsyncAction();
  const list = usePagedList<AdminDevice, DevicePage>(
    useCallback(
      (cursor) => api.listAdminDevices({ status: "PENDING", limit: PAGE_SIZE, cursor }),
      [api],
    ),
  );
  // Mặc định chọn hết; chỉ ghi lại máy người dùng bỏ chọn hoặc sửa tên.
  const [skipped, setSkipped] = useState<Record<string, boolean>>({});
  const [names, setNames] = useState<Record<string, string>>({});
  const [target, setTarget] = useState<AdminDevice | null>(null);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const chosen = list.items.filter((d) => !skipped[d.id]);
  const nameOf = (d: AdminDevice) => names[d.id] ?? suggestName(d);

  async function approve() {
    if (!chosen.length) return;
    if (chosen.some((d) => !nameOf(d).trim()))
      return setMsg({ tone: "error", text: "Máy đã chọn phải có tên." });
    setMsg(null);
    await run(async () => {
      try {
        const res = await api.approveAdminDevices({
          items: chosen.map((d) => ({ device_id: d.id, name: nameOf(d).trim() })),
        });
        const failed = res.results.filter((r) => !r.ok).length;
        setMsg(
          failed
            ? {
                tone: "error",
                text: `${res.results.length - failed} máy đã duyệt, ${failed} máy không duyệt được.`,
              }
            : { tone: "ok", text: `Đã duyệt ${res.results.length} máy mới.` },
        );
        await list.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không duyệt được các máy đã chọn.") });
      }
    });
  }

  async function reject(reason: string) {
    if (!target) return;
    setMsg(null);
    await run(async () => {
      try {
        await api.rejectAdminDevice(target.id, { reason });
        setMsg({ tone: "ok", text: `Đã từ chối máy ${deviceName(target)}.` });
        await list.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không từ chối được máy.") });
      }
      setTarget(null);
    });
  }

  const columns: Column<AdminDevice>[] = [
    {
      key: "code",
      header: "Mã trên máy",
      width: 156,
      render: (d) => (
        <label className="tb-check-label">
          <input
            type="checkbox"
            checked={!skipped[d.id]}
            onChange={(e) => setSkipped((prev) => ({ ...prev, [d.id]: !e.target.checked }))}
          />
          <strong>{deviceName(d)}</strong>
        </label>
      ),
    },
    { key: "kind", header: "Loại", width: 142, render: (d) => deviceKindLabel(d.kind) },
    {
      key: "name",
      header: "Tên máy",
      width: 160,
      render: (d) => (
        <input
          aria-label={`Tên máy cho ${deviceName(d)}`}
          className="tb-input tb-input--compact"
          value={nameOf(d)}
          onChange={(e) => setNames((prev) => ({ ...prev, [d.id]: e.target.value }))}
        />
      ),
    },
    {
      key: "who",
      header: "Người đăng nhập, ca hôm nay",
      width: 324,
      render: (d) =>
        [d.last_user_name, shiftText(d.requested_shift)].filter(Boolean).join(", ") || "—",
    },
    { key: "since", header: "Chờ từ", width: 210, render: (d) => formatTime(d.enrolled_at) },
    {
      key: "actions",
      header: "",
      align: "right",
      width: 128,
      render: (d) => (
        <Button
          size="table"
          variant="danger"
          aria-label={`Từ chối máy ${deviceName(d)}`}
          onClick={() => setTarget(d)}
        >
          Từ chối
        </Button>
      ),
    },
  ];

  const count =
    list.loading || list.error ? "" : ` (${list.items.length}${list.nextCursor ? "+" : ""})`;

  return (
    <section className="tb-page" aria-labelledby="af12-title">
      <PageHeader
        id="af12-title"
        title={`Máy chờ duyệt${count}`}
        subtitle="Yêu cầu quá 24 giờ tự hết hiệu lực, máy phải đăng nhập lại"
      >
        <Button variant="secondary" onClick={() => onNavigate("/it/devices")}>
          Quay lại
        </Button>
      </PageHeader>

      {msg ? <AlertBanner tone={msg.tone}>{msg.text}</AlertBanner> : null}

      <ListState list={list} emptyTitle="Không có máy nào đang chờ duyệt">
        <DataTable columns={columns} rows={list.items} caption="Máy đang chờ duyệt" />
        <div className="tb-action-bar">
          <div className="tb-action-group tb-action-group--end">
            <Button size="lg" disabled={busy || !chosen.length} onClick={() => void approve()}>
              {busy ? "Đang duyệt..." : `Duyệt ${chosen.length} máy đã chọn`}
            </Button>
          </div>
        </div>
      </ListState>

      <ConfirmModal
        open={target !== null}
        title="Từ chối máy mới?"
        description={
          target ? `Máy ${deviceName(target)} sẽ không được cấp chứng chỉ hay token.` : ""
        }
        confirmLabel="Từ chối máy"
        danger
        requireReason
        busy={busy}
        onCancel={() => setTarget(null)}
        onConfirm={(reason) => void reject(reason)}
      />
    </section>
  );
}

import React, { useCallback, useState } from "react";
import type { AdminDevice, DeviceKind, DeviceStatus, DevicePage } from "@ticketbus/api-client";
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
  ReadOnlyBanner,
  type Column,
} from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { deviceKindLabel, deviceStatusMeta } from "../features/auth/roles";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { deviceName } from "../features/devices/devices";
import { errorText } from "../features/errors";
import { formatRecent, lowerFirst } from "../features/format";
import { PAGE_SIZE, usePagedList } from "../features/list/usePagedList";

const SILENT_AFTER_MS = 24 * 3600_000;

/** Đầu đọc cửa ra không giữ phiên nên không cảnh báo, tránh báo nhầm. */
const isSilent = (d: AdminDevice) =>
  d.status === "ACTIVE" &&
  d.kind !== "EXIT_READER" &&
  Boolean(d.last_contact_at) &&
  Date.now() - new Date(d.last_contact_at as string).getTime() > SILENT_AFTER_MS;

export function DevicesPage({
  mode,
  onNavigate,
}: {
  mode: "it" | "company" | "center";
  onNavigate: (path: string) => void;
}) {
  const { api } = useAuth();
  const { busy, run } = useAsyncAction();
  const [status, setStatus] = useState<DeviceStatus | "">("");
  const [kind, setKind] = useState<DeviceKind | "">("");
  const list = usePagedList<AdminDevice, DevicePage>(
    useCallback(
      (cursor) =>
        api.listAdminDevices({
          status: status || undefined,
          kind: kind || undefined,
          limit: PAGE_SIZE,
          cursor,
        }),
      [api, status, kind],
    ),
  );
  const [target, setTarget] = useState<AdminDevice | null>(null);
  const [again, setAgain] = useState<AdminDevice | null>(null);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const counts = list.last?.counts;

  async function reject(reason: string) {
    if (!target) return;
    setMsg(null);
    await run(async () => {
      try {
        await api.rejectAdminDevice(target.id, { reason });
        setMsg({ tone: "ok", text: `Đã từ chối máy ${deviceName(target)}.` });
        void list.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không từ chối được máy.") });
      }
      setTarget(null);
    });
  }

  async function approveAgain() {
    if (!again) return;
    setMsg(null);
    await run(async () => {
      const fail = "Không duyệt lại được máy.";
      try {
        const res = await api.approveAdminDevices({
          items: [{ device_id: again.id, name: deviceName(again) }],
        });
        const item = res.results[0];
        setMsg(
          item?.ok
            ? { tone: "ok", text: `Đã duyệt lại máy ${deviceName(again)}.` }
            : { tone: "error", text: errorText({ problem: { code: item?.error_code } }, fail) },
        );
        void list.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, fail) });
      }
      setAgain(null);
    });
  }

  const base = `/${mode}/devices`;
  const columns: Column<AdminDevice>[] = [
    {
      key: "name",
      header: "Máy",
      width: 142,
      render: (d) => (
        <>
          <strong className="tb-nowrap">{deviceName(d)}</strong>
          {d.approved_in_emergency ? <div className="tb-muted">Duyệt khẩn cấp</div> : null}
        </>
      ),
    },
    { key: "kind", header: "Loại", width: 142, render: (d) => deviceKindLabel(d.kind) },
    { key: "attached", header: "Gắn với", width: 132, render: (d) => d.attached_to || "Kho chung" },
    {
      key: "used",
      header: "Dùng gần nhất",
      width: 290,
      render: (d) => {
        const at = d.last_used_at ? formatRecent(d.last_used_at) : null;
        const used =
          [d.last_user_name, at && (d.last_user_name ? lowerFirst(at) : at)].filter(Boolean).join(", ") ||
          "Chưa dùng";
        const report = [
          d.app_version ? `bản ${d.app_version}` : null,
          d.battery_pct != null ? `pin ${d.battery_pct}%` : null,
          d.pending_count != null ? `${d.pending_count} lượt chưa gửi` : null,
        ].filter(Boolean);
        return (
          <>
            {used}
            {d.last_contact_at ? (
              <div className="tb-muted">
                {[`Liên lạc ${lowerFirst(formatRecent(d.last_contact_at))}`, ...report].join(", ")}
              </div>
            ) : null}
            {isSilent(d) ? <Badge tone="xau">Lâu không liên lạc</Badge> : null}
          </>
        );
      },
    },
    {
      key: "status",
      header: "Tình trạng",
      width: 150,
      render: (d) => {
        const meta = deviceStatusMeta(d.status, d.suspicious);
        return <Badge tone={meta.tone}>{meta.label}</Badge>;
      },
    },
  ];
  if (mode !== "center") {
    columns.push({
      key: "actions",
      header: "",
      align: "right",
      width: 264,
      render: (d) => (
        <div className="tb-table-actions">
          {d.status === "PENDING" ? (
            <>
              <Button
                size="table"
                aria-label={`Duyệt máy ${deviceName(d)}`}
                onClick={() => onNavigate(`${base}/${d.id}/approve`)}
              >
                {mode === "company" ? "Duyệt khẩn cấp" : "Duyệt"}
              </Button>
              {mode === "it" ? (
                <Button
                  size="table"
                  variant="danger"
                  aria-label={`Từ chối máy ${deviceName(d)}`}
                  onClick={() => setTarget(d)}
                >
                  Từ chối
                </Button>
              ) : null}
            </>
          ) : null}
          {d.status === "REJECTED" && mode === "it" ? (
            <Button
              size="table"
              aria-label={`Duyệt lại ${deviceName(d)}`}
              onClick={() => setAgain(d)}
            >
              Duyệt lại
            </Button>
          ) : null}
          {d.status === "ACTIVE" ? (
            <Button
              size="table"
              variant="danger"
              aria-label={`Thu hồi ${deviceName(d)}`}
              onClick={() => onNavigate(`${base}/${d.id}/revoke`)}
            >
              Thu hồi
            </Button>
          ) : null}
        </div>
      ),
    });
  }

  const summary = counts
    ? `${counts.POS} máy POS, ${counts.EXIT_READER} đầu đọc cửa ra, ${counts.COUNTER} máy quầy`
    : "Thiết bị nghiệp vụ";

  return (
    <section className="tb-page" aria-labelledby="devices-title">
      <PageHeader
        id="devices-title"
        title="Thiết bị"
        subtitle={
          mode === "company"
            ? `${summary}. IT đơn vị quản lý, bạn chỉ thu hồi khi khẩn cấp`
            : summary
        }
      >
        {mode === "it" && counts && counts.PENDING > 0 ? (
          <Button onClick={() => onNavigate("/it/devices/pending")}>
            Máy chờ duyệt ({counts.PENDING})
          </Button>
        ) : null}
      </PageHeader>

      {mode === "center" ? <ReadOnlyBanner owner="IT đơn vị" /> : null}

      <FilterBar>
        <FilterSelect
          label="Trạng thái"
          value={status}
          onChange={setStatus}
          options={[
            ["", "Mọi trạng thái"],
            ["PENDING", "Chờ duyệt"],
            ["ACTIVE", "Đang dùng"],
            ["REJECTED", "Từ chối"],
            ["REVOKED", "Đã thu hồi"],
          ]}
        />
        <FilterSelect
          label="Loại máy"
          value={kind}
          onChange={setKind}
          options={[
            ["", "Mọi loại máy"],
            ["POS", "Máy POS"],
            ["EXIT_READER", "Đầu đọc cửa ra"],
            ["COUNTER", "Máy quầy"],
          ]}
        />
      </FilterBar>

      {msg ? <AlertBanner tone={msg.tone}>{msg.text}</AlertBanner> : null}

      <ListState list={list} emptyTitle="Không có máy nào phù hợp">
        <DataTable columns={columns} rows={list.items} caption="Danh sách thiết bị" />
      </ListState>

      <ConfirmModal
        open={again !== null}
        title="Duyệt lại máy đã từ chối?"
        description={
          again
            ? `Chỉ duyệt khi chắc máy ${deviceName(again)} thuộc đơn vị. Lý do từ chối: ${again.decision_note ?? "không ghi"}.`
            : ""
        }
        confirmLabel="Duyệt lại"
        busy={busy}
        onCancel={() => setAgain(null)}
        onConfirm={() => void approveAgain()}
      />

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

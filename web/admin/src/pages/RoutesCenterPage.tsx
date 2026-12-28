import React, { useCallback, useState } from "react";
import type { ChangeMetaRoute, ChangeRequestMeta } from "@ticketbus/api-client";
import {
  AlertBanner,
  Badge,
  Button,
  DataTable,
  FormField,
  Modal,
  PageHeader,
  paginate,
  Pagination,
  RoutePlate,
  StateView,
  type Column,
} from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { useResource } from "../features/list/useResource";
import { RouteVersionsModal } from "../features/qaReportModals";
import { buildRouteAfter, methodList } from "../features/routes/routeChange";

function nextDayIso(baseIso: string, addDays = 1): string {
  const d = new Date(`${baseIso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + addDays);
  return d.toISOString().slice(0, 10);
}

export function RoutesCenterPage() {
  const { api } = useAuth();
  const res = useResource<ChangeRequestMeta>(useCallback(() => api.getChangeRequestMeta(), [api]));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [composeOpen, setComposeOpen] = useState(false);
  const [suspendTarget, setSuspendTarget] = useState<ChangeMetaRoute | null>(null);
  const [suspendMethod, setSuspendMethod] = useState<"APP" | "READER">("APP");
  const [suspendReason, setSuspendReason] = useState("");
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const { busy, run } = useAsyncAction();

  // AB10 form state
  const [formName, setFormName] = useState("");
  const [formFareGroupId, setFormFareGroupId] = useState("");
  const [formFareMode, setFormFareMode] = useState<"FLAT" | "STOP_COUNT">("FLAT");
  const [formExitMethods, setFormExitMethods] = useState("APP,READER");
  const [formEffective, setFormEffective] = useState("");
  const [formReason, setFormReason] = useState("");
  const [formReenable, setFormReenable] = useState<string[]>([]);

  if (res.loading && !res.data) return <StateView kind="loading" />;
  if (res.error || !res.data) {
    return (
      <section className="tb-page">
        <StateView kind="error" message={errorText(res.error, "Không tải được danh sách tuyến.")} />
      </section>
    );
  }

  const meta = res.data;
  const routes = meta.routes;
  const q = search.trim().toLowerCase();
  const filteredRoutes = q
    ? routes.filter(
        (r) =>
          r.ref.toLowerCase().includes(q) ||
          r.name.toLowerCase().includes(q) ||
          (r.fare_group_name ?? "").toLowerCase().includes(q),
      )
    : routes;
  const routePage = paginate(filteredRoutes, page, 15);
  const selected = routes.find((r) => r.id === selectedId) ?? filteredRoutes[0] ?? routes[0] ?? null;

  function openCompose() {
    if (!selected) return;
    setFormName(selected.name);
    setFormFareGroupId(selected.fare_group_id ?? meta.fare_groups[0]?.id ?? "");
    setFormFareMode((selected.fare_mode === "STOP_COUNT" ? "STOP_COUNT" : "FLAT"));
    setFormExitMethods(selected.exit_methods ?? "");
    setFormReenable([]);
    setFormEffective(nextDayIso(meta.today, 7));
    setFormReason("");
    setComposeOpen(true);
  }

  async function submitRouteChange(submit: boolean) {
    if (!selected) return;
    setMsg(null);
    await run(async () => {
      try {
        await api.createChangeRequest({
          kind: "ROUTE",
          target_key: `route:${selected.id}`,
          after: buildRouteAfter(selected, {
            name: formName,
            fareGroupId: formFareGroupId,
            fareMode: formFareMode,
            exitMethods: formExitMethods,
            reenable: formReenable,
          }),
          reason: formReason.trim() || `Cập nhật cấu hình tuyến ${selected.ref}`,
          effective_from: formEffective,
          submit,
        });
        setComposeOpen(false);
        setMsg({
          tone: "ok",
          text: submit ? "Đã gửi yêu cầu thay đổi tuyến chờ Admin duyệt." : "Đã lưu bản nháp thay đổi tuyến.",
        });
        await res.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không thể tạo yêu cầu thay đổi tuyến.") });
      }
    });
  }

  async function confirmSuspend() {
    if (!suspendTarget || !suspendReason.trim()) return;
    setMsg(null);
    await run(async () => {
      try {
        const cur = (suspendTarget.exit_methods_suspended ?? "")
          .split(",")
          .map((x) => x.trim().toUpperCase())
          .filter((x): x is "APP" | "READER" => x === "APP" || x === "READER");
        const next = Array.from(new Set([...cur, suspendMethod]));
        await api.suspendRouteExitMethods(suspendTarget.id, next, suspendReason.trim());
        setSuspendTarget(null);
        setSuspendReason("");
        setMsg({ tone: "ok", text: `Đã tắt khẩn cấp ${suspendMethod} cho tuyến ${suspendTarget.ref}.` });
        await res.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không thể tắt khẩn cấp.") });
      }
    });
  }

  const cols: Column<ChangeMetaRoute>[] = [
    { key: "ref", header: "Tuyến", width: 90, render: (r) => <RoutePlate routeRef={r.ref} /> },
    { key: "name", header: "Tên tuyến", width: 220, render: (r) => <strong>{r.name}</strong> },
    { key: "fg", header: "Nhóm giá", width: 140, render: (r) => r.fare_group_name ?? "—" },
    { key: "mode", header: "Cách tính", width: 120, render: (r) => (r.fare_mode === "STOP_COUNT" ? "Theo số trạm" : "Đồng giá") },
    {
      key: "pick",
      header: "",
      width: 80,
      align: "right",
      render: (r) => (
        <Button
          size="table"
          variant={selected?.id === r.id ? "primary" : "secondary"}
          onClick={(e) => {
            e.stopPropagation();
            setSelectedId(r.id);
          }}
        >
          {selected?.id === r.id ? "Đang xem" : "Xem"}
        </Button>
      ),
    },
  ];

  const suspList = (selected?.exit_methods_suspended ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

  return (
    <section className="tb-page" aria-labelledby="ab1-title">
      <PageHeader id="ab1-title" title="Tuyến" subtitle={`${routes.length} tuyến`}>
        <Button variant="primary" disabled={!selected} onClick={openCompose}>
          Soạn thay đổi
        </Button>
      </PageHeader>

      {msg ? (
        <div style={{ marginBottom: 16 }}>
          <AlertBanner tone={msg.tone === "ok" ? "ok" : "error"}>{msg.text}</AlertBanner>
        </div>
      ) : null}

      <div className="tb-split-2" style={{ alignItems: "start" }}>
        <div>
          <div style={{ marginBottom: 12 }}>
            <label style={{ display: "block" }}>
              <span className="tb-sr-only">Tìm tuyến theo số, tên hoặc nhóm giá</span>
              <input
                type="search"
                className="tb-input"
                placeholder="Tìm số tuyến, tên tuyến hoặc nhóm giá..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
              />
            </label>
          </div>
          {filteredRoutes.length === 0 ? (
            <StateView kind="empty" title="Không tìm thấy tuyến phù hợp." />
          ) : (
            <>
              <DataTable
                className="tb-table--r68"
                columns={cols}
                rows={routePage.pageItems}
                rowClassName={(r) => (selected?.id === r.id ? "tb-row--active" : "")}
                caption="Danh sách tuyến xe"
                onRowClick={(r) => setSelectedId(r.id)}
              />
              <Pagination
                page={routePage.currentPage}
                totalItems={filteredRoutes.length}
                pageSize={15}
                onPageChange={setPage}
                label="Phân trang danh sách tuyến"
              />
            </>
          )}
        </div>

        {selected ? (
          <div style={{ background: "var(--mau-trang-nga)", border: "1px solid var(--mau-duong-ke)", borderRadius: 20, padding: 24 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 16, flexWrap: "wrap" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <RoutePlate routeRef={selected.ref} />
                <h2 style={{ fontSize: 20 }}>{selected.name}</h2>
              </div>
              <Button size="table" variant="secondary" onClick={() => setVersionsOpen(true)}>
                Lịch sử phiên bản
              </Button>
            </div>

            <div style={{ display: "grid", gap: 12, marginBottom: 20 }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span className="tb-muted">Nhóm giá</span>
                <strong>{selected.fare_group_name ?? "—"}</strong>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span className="tb-muted">Cách tính giá</span>
                <strong>{selected.fare_mode === "STOP_COUNT" ? "Theo số trạm" : "Đồng giá"}</strong>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span className="tb-muted">Xác nhận xuống cấu hình</span>
                <strong>{selected.exit_methods || "Không áp dụng"}</strong>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span className="tb-muted">Tắt khẩn cấp</span>
                {suspList.length > 0 ? (
                  <Badge tone="xau">Đã tắt: {suspList.join(", ")}</Badge>
                ) : (
                  <Badge tone="tot">Bình thường</Badge>
                )}
              </div>
            </div>

            {selected.fare_mode === "STOP_COUNT" ? (
              <div style={{ borderTop: "1px solid var(--mau-duong-ke)", paddingTop: 16 }}>
                <p className="tb-muted" style={{ marginBottom: 10 }}>
                  Tắt khẩn cấp có hiệu lực ngay, bật lại phải qua Admin duyệt.
                </p>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setSuspendMethod("APP");
                      setSuspendTarget(selected);
                    }}
                  >
                    Tắt khẩn cấp xác nhận trên app
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setSuspendMethod("READER");
                      setSuspendTarget(selected);
                    }}
                  >
                    Tắt khẩn cấp đầu đọc cửa ra
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {versionsOpen && selected ? (
        <RouteVersionsModal
          routeId={selected.id}
          routeRef={selected.ref}
          routeName={selected.name}
          onClose={() => setVersionsOpen(false)}
        />
      ) : null}

      {composeOpen && selected ? (
        <Modal title={`Soạn thay đổi tuyến ${selected.ref}`} busy={busy} onClose={() => setComposeOpen(false)}>
          <div style={{ display: "grid", gap: 14 }}>
            <FormField id="ab10-name" label="Tên tuyến (tên mới dùng từ ngày hiệu lực)">
              <input id="ab10-name" className="tb-input" value={formName} onChange={(e) => setFormName(e.target.value)} />
            </FormField>
            <FormField id="ab10-fg" label="Nhóm giá">
              <select id="ab10-fg" className="tb-input" value={formFareGroupId} onChange={(e) => setFormFareGroupId(e.target.value)}>
                {meta.fare_groups.map((fg) => (
                  <option key={fg.id} value={fg.id}>
                    {fg.name} ({fg.base_fare.toLocaleString("vi-VN")}đ)
                  </option>
                ))}
              </select>
            </FormField>
            <FormField id="ab10-mode" label="Cách tính giá">
              <select id="ab10-mode" className="tb-input" value={formFareMode} onChange={(e) => setFormFareMode(e.target.value as "FLAT" | "STOP_COUNT")}>
                <option value="FLAT">Đồng giá</option>
                <option value="STOP_COUNT">Theo số trạm</option>
              </select>
            </FormField>
            {formFareMode === "STOP_COUNT" ? (
              <FormField id="ab10-em" label="Cách xác nhận xuống">
                <select id="ab10-em" className="tb-input" value={formExitMethods} onChange={(e) => setFormExitMethods(e.target.value)}>
                  <option value="">Theo mặc định hệ thống</option>
                  <option value="APP,READER">Cả App GPS và đầu đọc cửa ra</option>
                  <option value="APP">Chỉ App GPS</option>
                  <option value="READER">Chỉ đầu đọc cửa ra</option>
                  <option value="NONE">Tắt hết (giữ giá tối đa)</option>
                </select>
              </FormField>
            ) : null}
            {formFareMode === "STOP_COUNT" && formExitMethods === "NONE" ? (
              <AlertBanner tone="error">Tắt hết: mọi lượt giữ giá bậc cao nhất, khách không được hoàn chênh.</AlertBanner>
            ) : null}
            {methodList(selected.exit_methods_suspended).map((m) => (
              <label key={m} htmlFor={`ab10-re-${m}`} style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <input
                  id={`ab10-re-${m}`}
                  type="checkbox"
                  checked={formReenable.includes(m)}
                  onChange={(e) =>
                    setFormReenable((cur) => (e.target.checked ? [...cur, m] : cur.filter((x) => x !== m)))
                  }
                />
                Bật lại {m} đang bị tắt khẩn cấp (hiệu lực ngay khi Admin duyệt)
              </label>
            ))}
            <FormField id="ab10-eff" label="Ngày hiệu lực">
              <input id="ab10-eff" type="date" className="tb-input" value={formEffective} onChange={(e) => setFormEffective(e.target.value)} />
            </FormField>
            <FormField id="ab10-reason" label="Lý do thay đổi">
              <input id="ab10-reason" className="tb-input" value={formReason} onChange={(e) => setFormReason(e.target.value)} placeholder="VD: Bật lại xác nhận xuống trên app" />
            </FormField>
          </div>
          <div className="tb-modal-actions">
            <Button variant="secondary" disabled={busy} onClick={() => void submitRouteChange(false)}>
              Lưu nháp
            </Button>
            <Button variant="primary" disabled={busy} onClick={() => void submitRouteChange(true)}>
              Gửi Admin duyệt
            </Button>
          </div>
        </Modal>
      ) : null}

      {suspendTarget ? (
        <Modal title={`Tắt khẩn cấp ${suspendMethod} - Tuyến ${suspendTarget.ref}`} busy={busy} onClose={() => setSuspendTarget(null)}>
          <p className="tb-muted" style={{ marginBottom: 12 }}>
            Có hiệu lực ngay và ghi nhật ký kiểm toán. Muốn bật lại phải tạo yêu cầu thay đổi tuyến để Admin duyệt.
          </p>
          <FormField id="susp-reason" label="Lý do bắt buộc">
            <input id="susp-reason" className="tb-input" value={suspendReason} onChange={(e) => setSuspendReason(e.target.value)} />
          </FormField>
          <div className="tb-modal-actions">
            <Button variant="secondary" disabled={busy} onClick={() => setSuspendTarget(null)}>
              Hủy
            </Button>
            <Button variant="primary" disabled={busy || !suspendReason.trim()} onClick={() => void confirmSuspend()}>
              Xác nhận tắt ngay
            </Button>
          </div>
        </Modal>
      ) : null}
    </section>
  );
}

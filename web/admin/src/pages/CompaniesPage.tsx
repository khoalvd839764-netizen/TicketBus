import React, { useCallback, useState } from "react";
import type { CompanyDetailBe10, CompanySummaryBe10, RouteSummary } from "@ticketbus/api-client";
import { AlertBanner, Badge, Button, FormField, Modal, PageHeader, StateView, Tabs } from "../components";
import { CompanyProfile } from "../components/CompanyProfile";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { canReceiveRoute, transferError } from "../features/companies";
import { errorText } from "../features/errors";
import { todayIsoLocal } from "../features/format";
import { useResource } from "../features/list/useResource";
import { DispatchPage } from "./DispatchPage";
import { VehiclesPage } from "./VehiclesPage";

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("Không đọc được tệp ảnh."));
    reader.readAsDataURL(file);
  });
}

export interface CompanyLifecycleActionsProps {
  detail: CompanyDetailBe10;
  routes: RouteSummary[];
  onDone: (message: string) => Promise<void> | void;
  onError: (message: string) => void;
}

/** Nút vòng đời đơn vị vận tải: chỉ hiện đúng trạng thái (C2). */
export function CompanyLifecycleActions({ detail, routes, onDone, onError }: CompanyLifecycleActionsProps) {
  const { api } = useAuth();
  const { busy, run } = useAsyncAction();
  const [modal, setModal] = useState<"suspend" | "reopen" | "contract" | "terminate" | null>(null);
  const [reason, setReason] = useState("");
  const [cno, setCno] = useState("");
  const [awardType, setAwardType] = useState<"TENDER" | "ORDER">("TENDER");
  const [dno, setDno] = useState("");
  const [startsOn, setStartsOn] = useState("");
  const [endsOn, setEndsOn] = useState("");
  const [routeIds, setRouteIds] = useState<string[]>([]);
  const [localErr, setLocalErr] = useState<string | null>(null);

  if (detail.status === "TERMINATED") return null;

  const openModal = (kind: "suspend" | "reopen" | "contract" | "terminate") => {
    setModal(kind);
    setReason("");
    setCno("");
    setAwardType("TENDER");
    setDno("");
    setStartsOn("");
    setEndsOn("");
    setRouteIds([]);
    setLocalErr(null);
  };

  const toggleRoute = (rid: string) => {
    setRouteIds((prev) => (prev.includes(rid) ? prev.filter((x) => x !== rid) : [...prev, rid]));
  };

  const blockers = detail.termination_blockers;

  return (
    <>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 16 }}>
        {detail.status === "ACTIVE" || detail.status === "PENDING" ? (
          <Button variant="secondary" disabled={busy} onClick={() => openModal("suspend")}>
            Tạm ngừng ngay
          </Button>
        ) : null}
        {detail.status === "SUSPENDED" ? (
          <Button variant="primary" disabled={busy} onClick={() => openModal("reopen")}>
            Mở lại đơn vị
          </Button>
        ) : null}
        <Button variant="secondary" disabled={busy} onClick={() => openModal("contract")}>
          Hợp đồng mới
        </Button>
        <Button variant="secondary" disabled={busy} onClick={() => openModal("terminate")}>
          Chấm dứt đơn vị
        </Button>
      </div>

      {modal === "suspend" ? (
        <Modal
          title={`Tạm ngừng ${detail.name}`}
          description={`Đơn vị đang khai thác ${detail.active_routes_count ?? 0} tuyến và có ${detail.open_shifts_count ?? 0} ca đang chạy. Sau khi tạm ngừng sẽ không mở được ca mới; ca đang chạy vẫn tiếp tục kết ca và đối soát bình thường.`}
          busy={busy}
          onClose={() => setModal(null)}
        >
          <FormField id="c2-suspend-reason" label="Lý do tạm ngừng (bắt buộc)">
            <input
              id="c2-suspend-reason"
              className="tb-input"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ví dụ: Thu hồi giấy phép kinh doanh vận tải"
            />
          </FormField>
          {localErr ? <AlertBanner tone="error">{localErr}</AlertBanner> : null}
          <div className="tb-modal-actions">
            <Button variant="secondary" disabled={busy} onClick={() => setModal(null)}>
              Hủy
            </Button>
            <Button
              variant="primary"
              disabled={busy || !reason.trim()}
              onClick={() =>
                void run(async () => {
                  setLocalErr(null);
                  try {
                    await api.suspendCompany(detail.id, reason.trim());
                    setModal(null);
                    await onDone("Đã tạm ngừng đơn vị ngay lập tức và gửi thông báo tới Admin.");
                  } catch (err) {
                    const text = errorText(err, "Không thể tạm ngừng đơn vị.");
                    setLocalErr(text);
                    onError(text);
                  }
                })
              }
            >
              {busy ? "Đang lưu..." : "Xác nhận tạm ngừng"}
            </Button>
          </div>
        </Modal>
      ) : null}

      {modal === "reopen" ? (
        <Modal
          title={`Đề nghị mở lại ${detail.name}`}
          description="Yêu cầu mở lại sẽ được gửi lên Admin duyệt."
          busy={busy}
          onClose={() => setModal(null)}
        >
          <FormField id="c2-reopen-reason" label="Lý do mở lại (bắt buộc)">
            <input
              id="c2-reopen-reason"
              className="tb-input"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ví dụ: Đơn vị đã khắc phục và nộp lại giấy phép hợp lệ"
            />
          </FormField>
          {localErr ? <AlertBanner tone="error">{localErr}</AlertBanner> : null}
          <div className="tb-modal-actions">
            <Button variant="secondary" disabled={busy} onClick={() => setModal(null)}>
              Hủy
            </Button>
            <Button
              variant="primary"
              disabled={busy || !reason.trim()}
              onClick={() =>
                void run(async () => {
                  setLocalErr(null);
                  try {
                    await api.createChangeRequest({
                      kind: "COMPANY",
                      target_key: `company:${detail.id}:reopen`,
                      company_id: detail.id,
                      after: { reason: reason.trim() },
                      reason: reason.trim(),
                      submit: true,
                    });
                    setModal(null);
                    await onDone("Đã gửi yêu cầu mở lại đơn vị cho Admin duyệt.");
                  } catch (err) {
                    const text = errorText(err, "Không thể gửi yêu cầu mở lại.");
                    setLocalErr(text);
                    onError(text);
                  }
                })
              }
            >
              {busy ? "Đang gửi..." : "Gửi Admin duyệt"}
            </Button>
          </div>
        </Modal>
      ) : null}

      {modal === "contract" ? (
        <Modal
          title={`Hợp đồng mới — ${detail.name}`}
          description="Hợp đồng gia hạn hoặc bổ sung tuyến sẽ gửi Admin duyệt."
          busy={busy}
          onClose={() => setModal(null)}
        >
          <div style={{ display: "grid", gap: 10 }}>
            <FormField id="c2-ct-no" label="Số hợp đồng (bắt buộc)">
              <input id="c2-ct-no" className="tb-input" value={cno} onChange={(e) => setCno(e.target.value)} />
            </FormField>
            <FormField id="c2-ct-award" label="Hình thức giao tuyến">
              <select
                id="c2-ct-award"
                className="tb-select"
                value={awardType}
                onChange={(e) => setAwardType(e.target.value as "TENDER" | "ORDER")}
              >
                <option value="TENDER">Đấu thầu</option>
                <option value="ORDER">Đặt hàng</option>
              </select>
            </FormField>
            <FormField id="c2-ct-dno" label="Số quyết định (bắt buộc)">
              <input id="c2-ct-dno" className="tb-input" value={dno} onChange={(e) => setDno(e.target.value)} />
            </FormField>
            <div className="tb-form-grid-2">
              <FormField id="c2-ct-s" label="Từ ngày (bắt buộc)">
                <input id="c2-ct-s" type="date" className="tb-input" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} />
              </FormField>
              <FormField id="c2-ct-e" label="Đến ngày (bắt buộc)">
                <input id="c2-ct-e" type="date" className="tb-input" value={endsOn} onChange={(e) => setEndsOn(e.target.value)} />
              </FormField>
            </div>
            <FormField id="c2-ct-routes" label="Tuyến giao theo hợp đồng (chọn ít nhất 1 tuyến)">
              <div style={{ maxHeight: 150, overflowY: "auto", border: "1px solid var(--mau-duong-ke)", borderRadius: 8, padding: 8, display: "grid", gap: 6 }}>
                {routes.map((r) => (
                  <label key={r.id} style={{ display: "flex", gap: 8, alignItems: "center", cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={routeIds.includes(r.id)}
                      onChange={() => toggleRoute(r.id)}
                    />
                    <span>
                      Tuyến {r.ref} — {r.name}
                    </span>
                  </label>
                ))}
              </div>
            </FormField>
            <FormField id="c2-ct-reason" label="Lý do (bắt buộc)">
              <input
                id="c2-ct-reason"
                className="tb-input"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Ví dụ: Gia hạn hợp đồng khai thác tuyến"
              />
            </FormField>
          </div>
          {localErr ? <AlertBanner tone="error">{localErr}</AlertBanner> : null}
          <div className="tb-modal-actions">
            <Button variant="secondary" disabled={busy} onClick={() => setModal(null)}>
              Hủy
            </Button>
            <Button
              variant="primary"
              disabled={busy}
              onClick={() => {
                if (!cno.trim() || !dno.trim() || !startsOn || !endsOn || routeIds.length === 0 || !reason.trim()) {
                  setLocalErr("Vui lòng điền đủ số hợp đồng, số quyết định, thời hạn, ít nhất một tuyến và lý do.");
                  return;
                }
                if (endsOn < startsOn) {
                  setLocalErr("Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.");
                  return;
                }
                void run(async () => {
                  setLocalErr(null);
                  try {
                    await api.createChangeRequest({
                      kind: "COMPANY",
                      target_key: `company:${detail.id}:contract`,
                      company_id: detail.id,
                      after: {
                        contract_no: cno.trim(),
                        award_type: awardType,
                        decision_no: dno.trim(),
                        starts_on: startsOn,
                        ends_on: endsOn,
                        route_ids: routeIds,
                      },
                      reason: reason.trim(),
                      decision_no: dno.trim(),
                      submit: true,
                    });
                    setModal(null);
                    await onDone("Đã gửi yêu cầu hợp đồng mới cho Admin duyệt.");
                  } catch (err) {
                    const text = errorText(err, "Không thể gửi yêu cầu hợp đồng mới.");
                    setLocalErr(text);
                    onError(text);
                  }
                });
              }}
            >
              {busy ? "Đang gửi..." : "Gửi Admin duyệt"}
            </Button>
          </div>
        </Modal>
      ) : null}

      {modal === "terminate" ? (
        <Modal
          title={`Chấm dứt đơn vị ${detail.name}`}
          description="Khi Admin duyệt, hệ thống sẽ khóa tài khoản quản lý/IT, thu hồi thiết bị và gỡ vai trò nhân viên của đơn vị."
          busy={busy}
          onClose={() => setModal(null)}
        >
          {blockers && !blockers.can_terminate ? (
            <AlertBanner tone="error">
              <strong>Chưa đủ điều kiện chấm dứt — các mục còn vướng:</strong>
              <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
                {blockers.reasons.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            </AlertBanner>
          ) : null}
          <FormField id="c2-term-reason" label="Lý do chấm dứt (bắt buộc)">
            <input
              id="c2-term-reason"
              className="tb-input"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ví dụ: Hết hợp đồng và không gia hạn"
            />
          </FormField>
          {localErr ? <AlertBanner tone="error">{localErr}</AlertBanner> : null}
          <div className="tb-modal-actions">
            <Button variant="secondary" disabled={busy} onClick={() => setModal(null)}>
              Đóng
            </Button>
            <Button
              variant="primary"
              disabled={busy || !reason.trim() || (blockers ? !blockers.can_terminate : false)}
              onClick={() =>
                void run(async () => {
                  setLocalErr(null);
                  try {
                    await api.createChangeRequest({
                      kind: "COMPANY",
                      target_key: `company:${detail.id}:terminate`,
                      company_id: detail.id,
                      after: { reason: reason.trim() },
                      reason: reason.trim(),
                      submit: true,
                    });
                    setModal(null);
                    await onDone("Đã gửi yêu cầu chấm dứt đơn vị cho Admin duyệt.");
                  } catch (err) {
                    const detailMsg = (err as { problem?: { detail?: string } })?.problem?.detail;
                    const text = detailMsg || errorText(err, "Không thể gửi yêu cầu chấm dứt đơn vị.");
                    setLocalErr(text);
                    onError(text);
                  }
                })
              }
            >
              {busy ? "Đang gửi..." : "Gửi Admin duyệt"}
            </Button>
          </div>
        </Modal>
      ) : null}
    </>
  );
}

/** `readOnly`: Admin chỉ xem, lập hồ sơ, chuyển giao và tạm ngừng là việc của Trung tâm vận hành. */
export function CompaniesPage({
  readOnly = false,
  onNavigate,
}: {
  readOnly?: boolean;
  onNavigate?: (path: string) => void;
}) {
  const { api } = useAuth();
  const { busy, run } = useAsyncAction();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<"info" | "dispatch" | "vehicles">("info");
  const [showNew, setShowNew] = useState(false);
  const [showTransfer, setShowTransfer] = useState(false);
  const [trRouteId, setTrRouteId] = useState("");
  const [trToCompanyId, setTrToCompanyId] = useState("");
  const [trHandoverDate, setTrHandoverDate] = useState(todayIsoLocal);
  const [trEndsOn, setTrEndsOn] = useState("");
  const [trReason, setTrReason] = useState("");
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  // Biểu mẫu lập hồ sơ mới — không có giá trị giả điền sẵn (C1)
  const [name, setName] = useState("");
  const [businessCode, setBusinessCode] = useState("");
  const [address, setAddress] = useState("");
  const [rep, setRep] = useState("");
  const [licenseNo, setLicenseNo] = useState("");
  const [licenseIssued, setLicenseIssued] = useState("");
  const [licenseIssuer, setLicenseIssuer] = useState("");
  const [hasBusType, setHasBusType] = useState(false);
  const [licenseDocKey, setLicenseDocKey] = useState("");
  const [licenseFileName, setLicenseFileName] = useState("");
  const [uploadBusy, setUploadBusy] = useState(false);
  const [contractNo, setContractNo] = useState("");
  const [awardType, setAwardType] = useState<"TENDER" | "ORDER">("TENDER");
  const [decisionNo, setDecisionNo] = useState("");
  const [startsOn, setStartsOn] = useState("");
  const [endsOn, setEndsOn] = useState("");
  const [selectedRouteIds, setSelectedRouteIds] = useState<string[]>([]);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const listRes = useResource<{ items: CompanySummaryBe10[] }>(useCallback(() => api.listCompaniesBe10(), [api]));
  const routesRes = useResource<{ items: RouteSummary[] }>(useCallback(() => api.listPublicRoutes(), [api]));
  const detailRes = useResource<CompanyDetailBe10 | null>(
    useCallback(() => (selectedId ? api.getCompanyDetail(selectedId) : Promise.resolve(null)), [api, selectedId]),
  );

  async function onUploadLicense(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadBusy(true);
    setFieldErrors((prev) => ({ ...prev, licenseDoc: "" }));
    try {
      const b64 = await fileToBase64(file);
      const res = await api.uploadCompanyDocument(b64);
      setLicenseDocKey(res.document_key);
      setLicenseFileName(file.name);
    } catch (err) {
      setLicenseDocKey("");
      setLicenseFileName("");
      setFieldErrors((prev) => ({
        ...prev,
        licenseDoc: errorText(err, "Tệp không hợp lệ. Chỉ nhận ảnh JPEG hoặc PNG đúng dung lượng."),
      }));
    } finally {
      setUploadBusy(false);
    }
  }

  function validateNewCompany(): Record<string, string> {
    const errs: Record<string, string> = {};
    if (!name.trim()) errs.name = "Bắt buộc nhập tên đơn vị.";
    if (!businessCode.trim()) errs.businessCode = "Bắt buộc nhập mã số doanh nghiệp.";
    if (!rep.trim()) errs.rep = "Bắt buộc nhập người đại diện pháp luật.";
    if (!address.trim()) errs.address = "Bắt buộc nhập địa chỉ trụ sở.";
    if (!licenseNo.trim()) errs.licenseNo = "Bắt buộc nhập số giấy phép vận tải.";
    if (!licenseIssuer.trim()) errs.licenseIssuer = "Bắt buộc nhập nơi cấp giấy phép.";
    if (!licenseIssued) errs.licenseIssued = "Bắt buộc chọn ngày cấp giấy phép.";
    if (!hasBusType) errs.hasBusType = "Cần xác nhận giấy phép có loại hình kinh doanh xe buýt.";
    if (!licenseDocKey) errs.licenseDoc = "Bắt buộc tải lên ảnh chụp giấy phép kinh doanh vận tải.";
    if (!contractNo.trim()) errs.contractNo = "Bắt buộc nhập số hợp đồng.";
    if (!decisionNo.trim()) errs.decisionNo = "Bắt buộc nhập số quyết định trúng thầu/đặt hàng.";
    if (!startsOn) errs.startsOn = "Bắt buộc chọn ngày bắt đầu hợp đồng.";
    if (!endsOn) errs.endsOn = "Bắt buộc chọn ngày kết thúc hợp đồng.";
    if (startsOn && endsOn && endsOn < startsOn) errs.endsOn = "Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.";
    if (selectedRouteIds.length === 0) errs.routes = "Phải chọn ít nhất một tuyến giao theo hợp đồng.";
    return errs;
  }

  async function onSubmitNewCompany(e: React.FormEvent) {
    e.preventDefault();
    const errs = validateNewCompany();
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) {
      setMsg({ tone: "error", text: "Vui lòng kiểm tra các mục còn thiếu bên dưới." });
      return;
    }
    setMsg(null);
    await run(async () => {
      try {
        await api.createChangeRequest({
          kind: "COMPANY",
          target_key: `company:new:${businessCode.trim()}`,
          after: {
            name: name.trim(),
            business_code: businessCode.trim(),
            address: address.trim(),
            legal_representative: rep.trim(),
            license_no: licenseNo.trim(),
            license_issued_at: licenseIssued,
            license_issuer: licenseIssuer.trim(),
            license_document_url: licenseDocKey,
            has_bus_type: hasBusType,
            contract: {
              contract_no: contractNo.trim(),
              award_type: awardType,
              decision_no: decisionNo.trim(),
              starts_on: startsOn,
              ends_on: endsOn,
              route_ids: selectedRouteIds,
            },
          },
          reason: `Lập hồ sơ đơn vị vận tải ${name.trim()}`,
          decision_no: decisionNo.trim(),
          submit: true,
        });
        setMsg({ tone: "ok", text: "Đã gửi hồ sơ đơn vị vận tải cho Admin duyệt." });
        setShowNew(false);
        setName("");
        setBusinessCode("");
        setAddress("");
        setRep("");
        setLicenseNo("");
        setLicenseIssued("");
        setLicenseIssuer("");
        setHasBusType(false);
        setLicenseDocKey("");
        setLicenseFileName("");
        setContractNo("");
        setDecisionNo("");
        setStartsOn("");
        setEndsOn("");
        setSelectedRouteIds([]);
        setFieldErrors({});
        await listRes.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không thể gửi hồ sơ đơn vị vận tải.") });
      }
    });
  }

  const items = listRes.data?.items ?? [];
  const detail = detailRes.data && detailRes.data.id === selectedId ? detailRes.data : null;

  return (
    <section className="tb-page" aria-labelledby="companies-title">
      <PageHeader
        id="companies-title"
        title="Đơn vị vận tải"
        subtitle={
          readOnly
            ? "Chỉ xem. Hồ sơ Trung tâm gửi lên duyệt ở mục Chờ duyệt"
            : "Lập hồ sơ, hợp đồng mới, mở lại, chấm dứt qua Admin duyệt; tạm ngừng thực hiện ngay"
        }
      >
        {readOnly ? null : (
          <>
            <Button variant="primary" onClick={() => setShowNew((v) => !v)}>
              {showNew ? "Đóng biểu mẫu" : "Lập hồ sơ đơn vị mới"}
            </Button>
            <Button variant="secondary" onClick={() => setShowTransfer((v) => !v)}>
              {showTransfer ? "Đóng chuyển giao" : "Chuyển giao tuyến"}
            </Button>
          </>
        )}
      </PageHeader>

      {showTransfer ? (
        <form
          className="tb-card"
          style={{ marginBottom: 20, padding: 20 }}
          onSubmit={(e) => {
            e.preventDefault();
            const invalid = transferError(
              { routeId: trRouteId, toCompanyId: trToCompanyId, handoverDate: trHandoverDate, endsOn: trEndsOn },
              todayIsoLocal(),
            );
            if (invalid) {
              setMsg({ tone: "error", text: invalid });
              return;
            }
            void run(async () => {
              try {
                await api.createChangeRequest({
                  kind: "COMPANY",
                  target_key: `route_transfer:${trRouteId}`,
                  after: {
                    to_company_id: trToCompanyId,
                    handover_date: trHandoverDate,
                    ends_on: trEndsOn,
                  },
                  reason: trReason.trim() || "Chuyển giao tuyến giữa đơn vị vận tải",
                  submit: true,
                });
                setMsg({
                  tone: "ok",
                  text: "Đã gửi yêu cầu chuyển giao tuyến chờ Admin duyệt. Dữ liệu lịch sử trước ngày bàn giao được giữ nguyên theo đơn vị cũ.",
                });
                setShowTransfer(false);
              } catch (err) {
                setMsg({ tone: "error", text: errorText(err, "Không thể tạo yêu cầu chuyển giao tuyến.") });
              }
            });
          }}
        >
          <h3 style={{ marginTop: 0 }}>Chuyển giao tuyến giữa đơn vị vận tải</h3>
          <div className="tb-form-grid-4">
            <FormField id="tr-route" label="Tuyến chuyển giao">
              <select
                id="tr-route"
                className="tb-select"
                value={trRouteId}
                onChange={(e) => setTrRouteId(e.target.value)}
              >
                <option value="">— Chọn tuyến —</option>
                {(routesRes.data?.items ?? []).map((r) => (
                  <option key={r.id} value={r.id}>
                    Tuyến {r.ref} — {r.name}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField id="tr-comp" label="Đơn vị vận tải nhận">
              <select
                id="tr-comp"
                className="tb-select"
                value={trToCompanyId}
                onChange={(e) => setTrToCompanyId(e.target.value)}
              >
                <option value="">— Chọn đơn vị —</option>
                {(listRes.data?.items ?? []).filter((c) => canReceiveRoute(c.status)).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.status})
                  </option>
                ))}
              </select>
            </FormField>
            <FormField id="tr-date" label="Ngày bàn giao">
              <input
                id="tr-date"
                type="date"
                className="tb-input"
                min={todayIsoLocal()}
                value={trHandoverDate}
                onChange={(e) => setTrHandoverDate(e.target.value)}
              />
            </FormField>
            <FormField id="tr-end" label="Hợp đồng mới đến ngày">
              <input
                id="tr-end"
                type="date"
                className="tb-input"
                min={trHandoverDate}
                value={trEndsOn}
                onChange={(e) => setTrEndsOn(e.target.value)}
              />
            </FormField>
          </div>
          <div style={{ marginTop: 12, display: "flex", gap: 10, alignItems: "end", flexWrap: "wrap" }}>
            <div style={{ flex: 1, minWidth: 220 }}>
              <FormField id="tr-reason" label="Lý do chuyển giao">
                <input
                  id="tr-reason"
                  className="tb-input"
                  value={trReason}
                  onChange={(e) => setTrReason(e.target.value)}
                  placeholder="Ví dụ: Bàn giao tuyến theo hợp đồng đấu thầu mới..."
                />
              </FormField>
            </div>
            <Button type="submit" variant="primary" disabled={busy}>
              Gửi Admin duyệt
            </Button>
          </div>
        </form>
      ) : null}

      {msg ? (
        <div style={{ marginBottom: 16 }}>
          <AlertBanner tone={msg.tone === "ok" ? "ok" : "error"}>{msg.text}</AlertBanner>
        </div>
      ) : null}

      {showNew ? (
        <form onSubmit={(e) => void onSubmitNewCompany(e)} className="tb-card" style={{ marginBottom: 20, padding: 20 }}>
          <h3 style={{ marginTop: 0 }}>Lập hồ sơ đơn vị vận tải mới</h3>
          <div className="tb-form-grid-3">
            <FormField id="c-name" label="Tên đơn vị" error={fieldErrors.name}>
              <input id="c-name" className="tb-input" value={name} onChange={(e) => setName(e.target.value)} />
            </FormField>
            <FormField id="c-bc" label="Mã số doanh nghiệp" error={fieldErrors.businessCode}>
              <input id="c-bc" className="tb-input" value={businessCode} onChange={(e) => setBusinessCode(e.target.value)} />
            </FormField>
            <FormField id="c-rep" label="Người đại diện pháp luật" error={fieldErrors.rep}>
              <input id="c-rep" className="tb-input" value={rep} onChange={(e) => setRep(e.target.value)} />
            </FormField>
            <FormField id="c-addr" label="Địa chỉ trụ sở" error={fieldErrors.address}>
              <input id="c-addr" className="tb-input" value={address} onChange={(e) => setAddress(e.target.value)} />
            </FormField>
            <FormField id="c-ln" label="Số giấy phép vận tải" error={fieldErrors.licenseNo}>
              <input id="c-ln" className="tb-input" value={licenseNo} onChange={(e) => setLicenseNo(e.target.value)} />
            </FormField>
            <FormField id="c-issuer" label="Nơi cấp giấy phép" error={fieldErrors.licenseIssuer}>
              <input id="c-issuer" className="tb-input" value={licenseIssuer} onChange={(e) => setLicenseIssuer(e.target.value)} />
            </FormField>
            <FormField id="c-issued" label="Ngày cấp giấy phép" error={fieldErrors.licenseIssued}>
              <input id="c-issued" type="date" className="tb-input" value={licenseIssued} onChange={(e) => setLicenseIssued(e.target.value)} />
            </FormField>
            <FormField id="c-doc" label="Bản chụp giấy phép (JPEG/PNG)" error={fieldErrors.licenseDoc}>
              <input
                id="c-doc"
                type="file"
                accept="image/jpeg,image/png"
                className="tb-input"
                disabled={uploadBusy}
                onChange={(e) => void onUploadLicense(e)}
              />
              {uploadBusy ? <span className="tb-muted">Đang tải ảnh lên...</span> : null}
              {licenseDocKey ? <span className="tb-muted">Đã tải: {licenseFileName || "Bản chụp hợp lệ"}</span> : null}
            </FormField>
            <FormField id="c-bustype" label="Xác nhận loại hình" error={fieldErrors.hasBusType}>
              <label style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 40, cursor: "pointer" }}>
                <input
                  id="c-bustype"
                  type="checkbox"
                  checked={hasBusType}
                  onChange={(e) => setHasBusType(e.target.checked)}
                />
                <span>Giấy phép có loại hình xe buýt</span>
              </label>
            </FormField>
            <FormField id="c-cno" label="Số hợp đồng" error={fieldErrors.contractNo}>
              <input id="c-cno" className="tb-input" value={contractNo} onChange={(e) => setContractNo(e.target.value)} />
            </FormField>
            <FormField id="c-award" label="Hình thức giao tuyến">
              <select
                id="c-award"
                className="tb-select"
                value={awardType}
                onChange={(e) => setAwardType(e.target.value as "TENDER" | "ORDER")}
              >
                <option value="TENDER">Đấu thầu</option>
                <option value="ORDER">Đặt hàng</option>
              </select>
            </FormField>
            <FormField id="c-dno" label="Số quyết định trúng thầu/đặt hàng" error={fieldErrors.decisionNo}>
              <input id="c-dno" className="tb-input" value={decisionNo} onChange={(e) => setDecisionNo(e.target.value)} />
            </FormField>
            <FormField id="c-s" label="Hợp đồng từ ngày" error={fieldErrors.startsOn}>
              <input id="c-s" type="date" className="tb-input" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} />
            </FormField>
            <FormField id="c-e" label="Hợp đồng đến ngày" error={fieldErrors.endsOn}>
              <input id="c-e" type="date" className="tb-input" value={endsOn} onChange={(e) => setEndsOn(e.target.value)} />
            </FormField>
          </div>
          <div style={{ marginTop: 12 }}>
            <FormField id="c-routes" label="Các tuyến giao theo hợp đồng" error={fieldErrors.routes}>
              <div style={{ maxHeight: 160, overflowY: "auto", border: "1px solid var(--mau-duong-ke)", borderRadius: 8, padding: 10, display: "grid", gap: 6 }}>
                {(routesRes.data?.items ?? []).map((r) => (
                  <label key={r.id} style={{ display: "flex", gap: 8, alignItems: "center", cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={selectedRouteIds.includes(r.id)}
                      onChange={() =>
                        setSelectedRouteIds((prev) =>
                          prev.includes(r.id) ? prev.filter((x) => x !== r.id) : [...prev, r.id],
                        )
                      }
                    />
                    <span>
                      Tuyến {r.ref} — {r.name}
                    </span>
                  </label>
                ))}
              </div>
            </FormField>
          </div>
          <div style={{ marginTop: 16 }}>
            <Button type="submit" variant="primary" disabled={busy || uploadBusy}>
              Gửi Admin duyệt
            </Button>
          </div>
        </form>
      ) : null}

      {listRes.loading && !listRes.data ? (
        <StateView kind="loading" />
      ) : listRes.error ? (
        <StateView kind="error" message={errorText(listRes.error, "Không tải được danh sách đơn vị.")} />
      ) : (
        <div className="tb-table-wrap" style={{ marginBottom: 24 }}>
          <table className="tb-table">
            <thead>
              <tr>
                <th>Tên đơn vị</th>
                <th>Mã DN</th>
                <th>Tuyến</th>
                <th>Xe</th>
                <th>Trạng thái</th>
                <th>Chi tiết</th>
              </tr>
            </thead>
            <tbody>
              {items.map((c) => (
                <tr key={c.id}>
                  <td>
                    <strong>{c.name}</strong>
                  </td>
                  <td className="tb-num">{c.business_code}</td>
                  <td className="tb-num">{c.active_routes_count}</td>
                  <td className="tb-num">{c.vehicle_count}</td>
                  <td>
                    <Badge tone={c.status === "ACTIVE" ? "tot" : c.status === "PENDING" ? "cho" : "xau"}>
                      {c.status === "ACTIVE"
                        ? "Đang hoạt động"
                        : c.status === "PENDING"
                          ? "Chờ kích hoạt"
                          : c.status === "SUSPENDED"
                            ? "Tạm ngừng"
                            : "Đã chấm dứt"}
                    </Badge>
                  </td>
                  <td>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        if (!readOnly && onNavigate) {
                          onNavigate(`/center/companies/${c.id}`);
                        } else {
                          setSelectedId(c.id);
                          setDetailTab("info");
                        }
                      }}
                    >
                      Xem
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selectedId && !detail ? (
        detailRes.error ? (
          <StateView kind="error" message={errorText(detailRes.error, "Không tải được hồ sơ đơn vị.")} />
        ) : (
          <StateView kind="loading" />
        )
      ) : null}

      {detail ? (
        <div className="tb-card" style={{ padding: 20 }}>
          <div className="tb-company-head">
            <h3 style={{ margin: 0 }}>{detail.name}</h3>
            <div className="tb-tabs-scroll">
              <Tabs
                label="Chi tiết đơn vị"
                items={[
                  { value: "info", label: "Hồ sơ & Điều kiện" },
                  { value: "dispatch", label: "Điều độ (chỉ xem)" },
                  { value: "vehicles", label: "Xe (chỉ xem)" },
                ]}
                value={detailTab}
                onChange={setDetailTab}
              />
            </div>
          </div>

          {detailTab === "info" ? (
            <>
              <CompanyProfile detail={detail} />
              {!readOnly ? (
                <CompanyLifecycleActions
                  detail={detail}
                  routes={routesRes.data?.items ?? []}
                  onDone={async (text) => {
                    setMsg({ tone: "ok", text });
                    await Promise.all([listRes.reload(), detailRes.reload()]);
                  }}
                  onError={(text) => setMsg({ tone: "error", text })}
                />
              ) : null}
            </>
          ) : detailTab === "dispatch" ? (
            <DispatchPage readOnly companyId={detail.id} />
          ) : (
            <VehiclesPage readOnly companyId={detail.id} />
          )}
        </div>
      ) : null}
    </section>
  );
}

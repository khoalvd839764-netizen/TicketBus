import React, { useCallback, useState } from "react";
import type { CompanyDetailBe10, CompanySummaryBe10, RouteSummary } from "@ticketbus/api-client";
import { AlertBanner, Badge, Button, FormField, PageHeader, StateView } from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { useResource } from "../features/list/useResource";
import { canReceiveRoute, transferError } from "../features/companies";
import { todayIsoLocal } from "../features/format";
import { DispatchPage } from "./DispatchPage";
import { VehiclesPage } from "./VehiclesPage";

/** `readOnly`: Admin chỉ xem, lập hồ sơ, chuyển giao và tạm ngừng là việc của Trung tâm vận hành. */
export function CompaniesPage({ readOnly = false }: { readOnly?: boolean }) {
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
  const [suspendReason, setSuspendReason] = useState("");
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  // AB22 form fields
  const [name, setName] = useState("");
  const [businessCode, setBusinessCode] = useState("");
  const [address, setAddress] = useState("");
  const [rep, setRep] = useState("");
  const [licenseNo, setLicenseNo] = useState("");
  const [licenseIssued, setLicenseIssued] = useState("2025-01-01");
  const [licenseIssuer, setLicenseIssuer] = useState("Sở GTVT TP.HCM");
  const [contractNo, setContractNo] = useState("");
  const [decisionNo, setDecisionNo] = useState("");
  const [startsOn, setStartsOn] = useState(todayIsoLocal);
  const [endsOn, setEndsOn] = useState("2028-12-31");
  const [routeId, setRouteId] = useState("");

  const listRes = useResource<{ items: CompanySummaryBe10[] }>(useCallback(() => api.listCompaniesBe10(), [api]));
  const routesRes = useResource<{ items: RouteSummary[] }>(useCallback(() => api.listPublicRoutes(), [api]));
  const detailRes = useResource<CompanyDetailBe10 | null>(
    useCallback(() => (selectedId ? api.getCompanyDetail(selectedId) : Promise.resolve(null)), [api, selectedId]),
  );

  async function onSubmitNewCompany(e: React.FormEvent) {
    e.preventDefault();
    const rid = routeId || routesRes.data?.items[0]?.id;
    if (!name.trim() || !businessCode.trim() || !licenseNo.trim() || !contractNo.trim() || !rid) {
      setMsg({ tone: "error", text: "Vui lòng điền đầy đủ thông tin hồ sơ, giấy phép, hợp đồng và tuyến." });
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
            address: address.trim() || "TP.HCM",
            legal_representative: rep.trim() || "Người đại diện",
            license_no: licenseNo.trim(),
            license_issued_at: licenseIssued,
            license_issuer: licenseIssuer.trim(),
            has_bus_type: true,
            contract: {
              contract_no: contractNo.trim(),
              award_type: "TENDER",
              decision_no: decisionNo.trim() || "QĐ-HĐ",
              starts_on: startsOn,
              ends_on: endsOn,
              route_ids: [rid],
            },
          },
          reason: `Lập hồ sơ đơn vị vận tải ${name.trim()}`,
          decision_no: decisionNo.trim() || null,
          submit: true,
        });
        setMsg({ tone: "ok", text: "Đã gửi hồ sơ đơn vị vận tải cho Admin duyệt." });
        setShowNew(false);
        await listRes.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không thể gửi hồ sơ đơn vị vận tải.") });
      }
    });
  }

  async function onSuspend() {
    if (!selectedId || !suspendReason.trim()) {
      setMsg({ tone: "error", text: "Bắt buộc nhập lý do tạm ngừng." });
      return;
    }
    setMsg(null);
    await run(async () => {
      try {
        await api.suspendCompany(selectedId, suspendReason.trim());
        setMsg({ tone: "ok", text: "Đã tạm ngừng đơn vị ngay lập tức và gửi thông báo tới Admin." });
        setSuspendReason("");
        await Promise.all([listRes.reload(), detailRes.reload()]);
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không thể tạm ngừng đơn vị.") });
      }
    });
  }

  const items = listRes.data?.items ?? [];
  const detail = detailRes.data;

  return (
    <section className="tb-page" aria-labelledby="ab21-title">
      <PageHeader
        id="ab21-title"
        title="Đơn vị vận tải"
        subtitle={readOnly ? "Chỉ xem. Hồ sơ Trung tâm gửi lên duyệt ở mục Chờ duyệt" : "Lập hồ sơ, mở lại, chấm dứt qua Admin duyệt; tạm ngừng thực hiện ngay"}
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
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: 12 }}>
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
          <div style={{ marginTop: 12, display: "flex", gap: 10, alignItems: "end" }}>
            <div style={{ flex: 1 }}>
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
          <h3 style={{ marginTop: 0 }}>Lập hồ sơ đơn vị vận tải (AB22)</h3>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
            <FormField id="c-name" label="Tên đơn vị">
              <input id="c-name" className="tb-input" value={name} onChange={(e) => setName(e.target.value)} />
            </FormField>
            <FormField id="c-bc" label="Mã số doanh nghiệp">
              <input id="c-bc" className="tb-input" value={businessCode} onChange={(e) => setBusinessCode(e.target.value)} />
            </FormField>
            <FormField id="c-rep" label="Người đại diện">
              <input id="c-rep" className="tb-input" value={rep} onChange={(e) => setRep(e.target.value)} />
            </FormField>
            <FormField id="c-addr" label="Địa chỉ">
              <input id="c-addr" className="tb-input" value={address} onChange={(e) => setAddress(e.target.value)} />
            </FormField>
            <FormField id="c-ln" label="Số giấy phép vận tải (loại xe buýt)">
              <input id="c-ln" className="tb-input" value={licenseNo} onChange={(e) => setLicenseNo(e.target.value)} />
            </FormField>
            <FormField id="c-li" label="Nơi cấp / Ngày cấp">
              <div style={{ display: "flex", gap: 8 }}>
                <input className="tb-input" value={licenseIssuer} onChange={(e) => setLicenseIssuer(e.target.value)} />
                <input type="date" className="tb-input" value={licenseIssued} onChange={(e) => setLicenseIssued(e.target.value)} />
              </div>
            </FormField>
            <FormField id="c-cno" label="Số hợp đồng">
              <input id="c-cno" className="tb-input" value={contractNo} onChange={(e) => setContractNo(e.target.value)} />
            </FormField>
            <FormField id="c-dno" label="Số quyết định trúng thầu/đặt hàng">
              <input id="c-dno" className="tb-input" value={decisionNo} onChange={(e) => setDecisionNo(e.target.value)} />
            </FormField>
            <FormField id="c-route" label="Tuyến giao theo hợp đồng">
              <select id="c-route" className="tb-input" value={routeId || routesRes.data?.items[0]?.id || ""} onChange={(e) => setRouteId(e.target.value)}>
                {(routesRes.data?.items ?? []).map((r) => (
                  <option key={r.id} value={r.id}>
                    Tuyến {r.ref} — {r.name}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField id="c-s" label="Hợp đồng từ ngày">
              <input id="c-s" type="date" className="tb-input" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} />
            </FormField>
            <FormField id="c-e" label="Hợp đồng đến ngày">
              <input id="c-e" type="date" className="tb-input" value={endsOn} onChange={(e) => setEndsOn(e.target.value)} />
            </FormField>
          </div>
          <div style={{ marginTop: 16 }}>
            <Button type="submit" variant="primary" disabled={busy}>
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
        <table className="tb-table" style={{ marginBottom: 24 }}>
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
                    {c.status === "ACTIVE" ? "Đang hoạt động" : c.status === "PENDING" ? "Chờ kích hoạt" : c.status === "SUSPENDED" ? "Tạm ngừng" : "Đã chấm dứt"}
                  </Badge>
                </td>
                <td>
                  <Button variant="secondary" onClick={() => { setSelectedId(c.id); setDetailTab("info"); }}>
                    Xem
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {detail ? (
        <div className="tb-card" style={{ padding: 20 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
            <div>
              <h3 style={{ margin: 0 }}>{detail.name}</h3>
              <span className="tb-muted">
                MST: {detail.business_code} · GP: {detail.license_no} ({detail.license_issuer})
              </span>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <Button variant={detailTab === "info" ? "primary" : "secondary"} onClick={() => setDetailTab("info")}>
                Hồ sơ & Điều kiện
              </Button>
              <Button variant={detailTab === "dispatch" ? "primary" : "secondary"} onClick={() => setDetailTab("dispatch")}>
                Điều độ (chỉ xem)
              </Button>
              <Button variant={detailTab === "vehicles" ? "primary" : "secondary"} onClick={() => setDetailTab("vehicles")}>
                Xe (chỉ xem)
              </Button>
            </div>
          </div>

          {detailTab === "info" ? (
            <>
              {detail.status === "PENDING" ? (
                <div style={{ marginBottom: 16 }}>
                  <AlertBanner tone="error">
                    <strong>Đơn vị chờ kích hoạt tự động — còn thiếu:</strong>{" "}
                    {detail.readiness.missing.join("; ") || "Đủ điều kiện"}
                  </AlertBanner>
                </div>
              ) : null}

              <h4>Hợp đồng ({detail.contracts.length})</h4>
              {detail.contracts.map((ct) => (
                <div key={ct.id} style={{ padding: 12, borderBottom: "1px solid var(--mau-duong-ke)" }}>
                  <strong>{ct.contract_no}</strong> ({ct.starts_on} → {ct.ends_on}) — Tuyến:{" "}
                  {ct.routes.map((r) => `Tuyến ${r.ref}`).join(", ") || "Chưa có"}
                </div>
              ))}

              {!readOnly && (detail.status === "ACTIVE" || detail.status === "PENDING") ? (
                <div style={{ marginTop: 20, display: "flex", gap: 12, alignItems: "end" }}>
                  <div style={{ flex: 1 }}>
                    <FormField id="ab25-reason" label="Tạm ngừng đơn vị ngay (AB25)">
                      <input
                        id="ab25-reason"
                        className="tb-input"
                        value={suspendReason}
                        onChange={(e) => setSuspendReason(e.target.value)}
                        placeholder="Nhập lý do tạm ngừng (vd: thu hồi giấy phép)..."
                      />
                    </FormField>
                  </div>
                  <Button variant="secondary" disabled={busy} onClick={() => void onSuspend()}>
                    Tạm ngừng ngay
                  </Button>
                </div>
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

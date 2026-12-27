import React, { useCallback, useState } from "react";
import type {
  AdminUser,
  PayAdjustmentItem,
  PayAdjustmentKind,
  PayBonusRuleItem,
  PayNextMilestone,
  PayRateItem,
  PayrollPreview,
  PayrollPreviewItem,
} from "@ticketbus/api-client";
import {
  AlertBanner,
  Badge,
  Button,
  ConfirmModal,
  FormField,
  LoadError,
  Modal,
  MoneyInput,
  PageHeader,
  StateView,
  Tabs,
} from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { formatMoney, formatSignedMoney, formatVnDate, todayIsoLocal } from "../features/format";
import { useResource } from "../features/list/useResource";

const DUTY_LABELS: Record<string, string> = {
  DRIVER: "Tài xế",
  ATTENDANT: "Tiếp viên",
  CASHIER: "Thu ngân",
};

const ADJUSTMENT_KIND_LABELS: Record<PayAdjustmentKind, string> = {
  ALLOWANCE: "Phụ cấp",
  BONUS: "Thưởng thêm",
  BACKPAY: "Bù thiếu",
  CORRECTION: "Trừ khoản cộng nhầm",
};

const ADJUSTMENT_STATUS_LABELS: Record<PayAdjustmentItem["status"], string> = {
  PENDING: "Chờ duyệt",
  APPROVED: "Đã duyệt",
  REJECTED: "Từ chối",
  WITHDRAWN: "Đã rút",
  VOIDED: "Đã hủy",
};

/** "2026-12" thành "12/2026". */
const monthLabel = (m: string) => `${m.slice(5, 7)}/${m.slice(0, 4)}`;

function milestoneHint(m: PayNextMilestone): string {
  const unit = m.metric === "TRIPS" ? "chuyến" : "ngày công";
  return `Còn ${m.remaining} ${unit} nữa đạt mốc ${m.threshold}`;
}

function bonusLineText(b: {
  metric: "TRIPS" | "DAYS";
  threshold: number;
  unit_amount: number;
  achieved_value: number;
  amount: number;
}): string {
  if (b.metric === "TRIPS") {
    return `Mốc ${b.threshold} chuyến: ${formatMoney(b.unit_amount)} × ${b.achieved_value} chuyến = ${formatMoney(b.amount)}`;
  }
  return `Mốc ${b.threshold} ngày công (đạt ${b.achieved_value} ngày): +${formatMoney(b.amount)}`;
}

type PayrollTab = "sheet" | "rates";

export function PayrollPage({ readOnly = false }: { readOnly?: boolean }) {
  const { api, adminMe } = useAuth();
  const { busy, run } = useAsyncAction();
  const currentUserId = adminMe?.session.user_id ?? "";
  const isManagerCompany = Boolean(
    adminMe?.session.roles.some((r) => r.role === "MANAGER" && r.scope === "COMPANY"),
  );
  const canEdit = !readOnly && isManagerCompany;

  const [tab, setTab] = useState<PayrollTab>("sheet");
  const [month, setMonth] = useState(() => todayIsoLocal().slice(0, 7));
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  // Đơn giá
  const [duty, setDuty] = useState<"DRIVER" | "ATTENDANT" | "CASHIER">("ATTENDANT");
  const [unit, setUnit] = useState<"TRIP" | "HOUR">("TRIP");
  const [rate, setRate] = useState("");
  const [validFrom, setValidFrom] = useState(() => todayIsoLocal());
  const [confirmRate, setConfirmRate] = useState(false);

  // Mốc thưởng
  const [bDuty, setBDuty] = useState<"DRIVER" | "ATTENDANT" | "CASHIER">("ATTENDANT");
  const [bMetric, setBMetric] = useState<"TRIPS" | "DAYS">("TRIPS");
  const [bThreshold, setBThreshold] = useState("");
  const [bAmount, setBAmount] = useState("");
  const [bValidMonth, setBValidMonth] = useState(() => todayIsoLocal().slice(0, 7));
  const [confirmBonus, setConfirmBonus] = useState(false);
  const [closingRule, setClosingRule] = useState<PayBonusRuleItem | null>(null);

  // Bảng lương chi tiết & khoản riêng
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [addingForUser, setAddingForUser] = useState<{ id: string; name: string } | null>(null);
  const [adjKind, setAdjKind] = useState<PayAdjustmentKind>("ALLOWANCE");
  const [adjAmount, setAdjAmount] = useState("");
  const [adjReason, setAdjReason] = useState("");
  const [adjCorrectsId, setAdjCorrectsId] = useState("");

  // Duyệt / từ chối / rút / hủy khoản riêng
  const [approveAdj, setApproveAdj] = useState<PayAdjustmentItem | null>(null);
  const [rejectAdj, setRejectAdj] = useState<PayAdjustmentItem | null>(null);
  const [withdrawAdj, setWithdrawAdj] = useState<PayAdjustmentItem | null>(null);
  const [voidAdj, setVoidAdj] = useState<PayAdjustmentItem | null>(null);

  const ratesRes = useResource<{ items: PayRateItem[] }>(useCallback(() => api.listPayRates(), [api]));
  const bonusRes = useResource<{ items: PayBonusRuleItem[] }>(
    useCallback(() => api.listPayBonusRules(), [api]),
  );
  const payrollRes = useResource<PayrollPreview>(
    useCallback(() => api.getPayrollPreview(month), [api, month]),
  );
  const staffRes = useResource<{ items: AdminUser[] }>(
    useCallback(
      () =>
        canEdit
          ? api.listAdminUsers({ status: "ACTIVE", limit: 100 }).then((p) => ({ items: p.items }))
          : Promise.resolve({ items: [] }),
      [api, canEdit],
    ),
  );

  const today = todayIsoLocal();
  const allRates = ratesRes.data?.items ?? [];
  const activeRates = allRates.filter((r) => r.valid_from <= today && (!r.valid_to || r.valid_to >= today));
  const upcomingRates = allRates.filter((r) => r.valid_from > today);
  const expiredRates = allRates.filter((r) => Boolean(r.valid_to) && r.valid_to! < today);

  const hasRate = allRates.some((r) => r.duty === duty);
  const currentRate = activeRates.find((r) => r.duty === duty);
  const parsedRate = Number(rate);
  const canSaveRate = rate.trim() !== "" && Number.isFinite(parsedRate) && parsedRate > 0 && Boolean(validFrom);

  const allRules = bonusRes.data?.items ?? [];
  const hasRuleForDutyMetric = allRules.some((r) => r.duty === bDuty && r.metric === bMetric);
  const parsedThreshold = Number(bThreshold);
  const parsedBonusAmount = Number(bAmount);
  const canSaveBonus =
    Number.isInteger(parsedThreshold) &&
    parsedThreshold > 0 &&
    Number.isInteger(parsedBonusAmount) &&
    parsedBonusAmount > 0 &&
    Boolean(bValidMonth);

  const payrollItems = payrollRes.data?.items ?? [];
  const pendingAdjustments = payrollRes.data?.pending_adjustments ?? [];
  const missingDuties = payrollRes.data?.missing_rate_duties ?? [];
  const selectedItem: PayrollPreviewItem | null =
    payrollItems.find((x) => x.user_id === selectedUserId) ?? null;

  const approvedPositiveForTarget = (addingForUser
    ? (payrollItems.find((x) => x.user_id === addingForUser.id)?.approved_adjustments ?? [])
    : []
  ).filter((a) => a.status === "APPROVED" && a.kind !== "CORRECTION");

  async function reloadAll() {
    await Promise.all([ratesRes.reload(), bonusRes.reload(), payrollRes.reload()]);
  }

  function onRequestSaveRate(e: React.FormEvent) {
    e.preventDefault();
    if (!canSaveRate) return;
    setMsg(null);
    setConfirmRate(true);
  }

  async function onConfirmSaveRate() {
    if (!canSaveRate) return;
    setMsg(null);
    await run(async () => {
      try {
        await api.createPayRate({ duty, unit, rate: parsedRate, valid_from: validFrom });
        setConfirmRate(false);
        setRate("");
        setMsg({ tone: "ok", text: "Đã lưu đơn giá lương mới." });
        await reloadAll();
      } catch (err) {
        setConfirmRate(false);
        setMsg({ tone: "error", text: errorText(err, "Không lưu được đơn giá lương.") });
      }
    });
  }

  function onRequestSaveBonus(e: React.FormEvent) {
    e.preventDefault();
    if (!canSaveBonus) return;
    setMsg(null);
    setConfirmBonus(true);
  }

  async function onConfirmSaveBonus() {
    if (!canSaveBonus) return;
    setMsg(null);
    await run(async () => {
      try {
        await api.createPayBonusRule({
          duty: bDuty,
          metric: bMetric,
          threshold: parsedThreshold,
          amount: parsedBonusAmount,
          valid_from: `${bValidMonth}-01`,
        });
        setConfirmBonus(false);
        setBThreshold("");
        setBAmount("");
        setMsg({ tone: "ok", text: "Đã lưu mốc thưởng mới." });
        await reloadAll();
      } catch (err) {
        setConfirmBonus(false);
        setMsg({ tone: "error", text: errorText(err, "Không lưu được mốc thưởng.") });
      }
    });
  }

  async function onConfirmCloseRule() {
    if (!closingRule) return;
    setMsg(null);
    await run(async () => {
      try {
        await api.closePayBonusRule(closingRule.id);
        setClosingRule(null);
        setMsg({ tone: "ok", text: "Đã đóng hạn mốc thưởng." });
        await reloadAll();
      } catch (err) {
        setClosingRule(null);
        setMsg({ tone: "error", text: errorText(err, "Không đóng hạn được mốc thưởng.") });
      }
    });
  }

  async function onSubmitAdjustment(e: React.FormEvent) {
    e.preventDefault();
    if (!addingForUser) return;
    const rawAmt = Number(adjAmount);
    if (!Number.isFinite(rawAmt) || rawAmt <= 0 || !adjReason.trim()) return;
    if (adjKind === "CORRECTION" && !adjCorrectsId) return;
    const signedAmt = adjKind === "CORRECTION" ? -Math.abs(rawAmt) : Math.abs(rawAmt);
    setMsg(null);
    await run(async () => {
      try {
        await api.createPayAdjustment({
          user_id: addingForUser.id,
          month,
          kind: adjKind,
          amount: signedAmt,
          reason: adjReason.trim(),
          corrects_id: adjKind === "CORRECTION" ? adjCorrectsId : undefined,
        });
        setAddingForUser(null);
        setAdjAmount("");
        setAdjReason("");
        setAdjCorrectsId("");
        setMsg({
          tone: "ok",
          text: "Đã tạo khoản lương riêng. Cần một Quản lý đơn vị khác duyệt trước khi cộng vào tạm tính.",
        });
        await payrollRes.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không tạo được khoản lương riêng.") });
      }
    });
  }

  async function onApproveAdj() {
    if (!approveAdj) return;
    setMsg(null);
    await run(async () => {
      try {
        await api.reviewPayAdjustment(approveAdj.id, { decision: "APPROVED" });
        setApproveAdj(null);
        setMsg({ tone: "ok", text: `Đã duyệt khoản lương cho ${approveAdj.user_name}.` });
        await payrollRes.reload();
      } catch (err) {
        setApproveAdj(null);
        setMsg({ tone: "error", text: errorText(err, "Không duyệt được khoản lương.") });
      }
    });
  }

  async function onRejectAdj(note: string) {
    if (!rejectAdj) return;
    setMsg(null);
    await run(async () => {
      try {
        await api.reviewPayAdjustment(rejectAdj.id, { decision: "REJECTED", note });
        setRejectAdj(null);
        setMsg({ tone: "ok", text: `Đã từ chối khoản lương của ${rejectAdj.user_name}.` });
        await payrollRes.reload();
      } catch (err) {
        setRejectAdj(null);
        setMsg({ tone: "error", text: errorText(err, "Không từ chối được khoản lương.") });
      }
    });
  }

  async function onWithdrawAdj() {
    if (!withdrawAdj) return;
    setMsg(null);
    await run(async () => {
      try {
        await api.withdrawPayAdjustment(withdrawAdj.id);
        setWithdrawAdj(null);
        setMsg({ tone: "ok", text: "Đã rút khoản chờ duyệt." });
        await payrollRes.reload();
      } catch (err) {
        setWithdrawAdj(null);
        setMsg({ tone: "error", text: errorText(err, "Không rút được khoản này.") });
      }
    });
  }

  async function onVoidAdj(reason: string) {
    if (!voidAdj) return;
    setMsg(null);
    await run(async () => {
      try {
        await api.voidPayAdjustment(voidAdj.id, { reason });
        setVoidAdj(null);
        setMsg({ tone: "ok", text: `Đã hủy khoản lương của ${voidAdj.user_name}.` });
        await payrollRes.reload();
      } catch (err) {
        setVoidAdj(null);
        setMsg({ tone: "error", text: errorText(err, "Không hủy được khoản lương.") });
      }
    });
  }

  function openAddModal(u: { id: string; name: string }) {
    setMsg(null);
    setAddingForUser(u);
    setAdjKind("ALLOWANCE");
    setAdjAmount("");
    setAdjReason("");
    setAdjCorrectsId("");
  }

  return (
    <section className="tb-page" aria-labelledby="ad10-title">
      <PageHeader
        id="ad10-title"
        title="Lương tạm tính"
        subtitle="Tạm tính theo ca, mốc thưởng và khoản riêng đã duyệt · Số chính thức theo bảng lương của đơn vị"
      >
        <input
          type="month"
          className="tb-input"
          value={month}
          onChange={(e) => {
            setMonth(e.target.value);
            setSelectedUserId(null);
          }}
          aria-label="Tháng lương"
        />
        <Tabs
          label="Mục lương"
          value={tab}
          onChange={setTab}
          items={[
            { value: "sheet", label: "Bảng lương" },
            { value: "rates", label: "Đơn giá, thưởng" },
          ]}
        />
      </PageHeader>

      {msg ? (
        <div style={{ marginBottom: 16 }}>
          <AlertBanner tone={msg.tone === "ok" ? "ok" : "error"}>{msg.text}</AlertBanner>
        </div>
      ) : null}

      {tab === "sheet" ? (
        <>
          <div className="tb-kpi-strip" style={{ marginBottom: 18 }}>
            <div className="tb-card tb-kpi-mini">
              <span className="tb-muted">Tổng tạm tính tháng {monthLabel(month)}</span>
              <strong className="tb-num" style={{ fontSize: 22 }}>
                {formatMoney(payrollRes.data?.total_estimated_pay ?? 0)}
              </strong>
            </div>
            <div className="tb-card tb-kpi-mini">
              <span className="tb-muted">Khoản chờ duyệt</span>
              <strong className="tb-num" style={{ fontSize: 22 }}>
                {pendingAdjustments.length}
              </strong>
            </div>
            {canEdit ? (
              <div className="tb-card tb-kpi-mini" style={{ justifyContent: "center" }}>
                <Button
                  variant="primary"
                  disabled={busy || (staffRes.data?.items.length ?? 0) === 0}
                  onClick={() => {
                    const first = staffRes.data?.items[0];
                    if (first) openAddModal({ id: first.id, name: first.full_name || first.username || "" });
                  }}
                >
                  Thêm khoản riêng
                </Button>
              </div>
            ) : null}
          </div>

          {missingDuties.length > 0 ? (
            <div style={{ marginBottom: 16 }}>
              <AlertBanner tone="warn">
                Chưa có đơn giá cho chức danh: {missingDuties.map((d) => DUTY_LABELS[d] ?? d).join(", ")}. Các ca thuộc chức danh này chưa được cộng tiền.
              </AlertBanner>
            </div>
          ) : null}

          {pendingAdjustments.length > 0 ? (
            <div className="tb-card" style={{ padding: 18, marginBottom: 20 }}>
              <h3 style={{ marginTop: 0 }}>Khoản riêng chờ duyệt ({pendingAdjustments.length})</h3>
              <div className="tb-table-wrap">
                <table className="tb-table">
                  <thead>
                    <tr>
                      <th>Nhân viên</th>
                      <th>Loại</th>
                      <th>Số tiền</th>
                      <th>Lý do</th>
                      <th>Người tạo</th>
                      {canEdit ? <th>Thao tác</th> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {pendingAdjustments.map((a) => {
                      const isCreator = a.created_by === currentUserId;
                      return (
                        <tr key={a.id}>
                          <td><strong>{a.user_name}</strong></td>
                          <td>{ADJUSTMENT_KIND_LABELS[a.kind]}</td>
                          <td className="tb-num">{formatSignedMoney(a.amount)}</td>
                          <td>{a.reason}</td>
                          <td>{a.created_by_name}</td>
                          {canEdit ? (
                            <td>
                              {isCreator ? (
                                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                                  <span className="tb-muted">Chờ Quản lý khác duyệt</span>
                                  <Button
                                    size="table"
                                    variant="secondary"
                                    disabled={busy}
                                    onClick={() => setWithdrawAdj(a)}
                                  >
                                    Rút lại
                                  </Button>
                                </div>
                              ) : (
                                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                                  <Button
                                    size="table"
                                    variant="secondary"
                                    disabled={busy}
                                    onClick={() => setApproveAdj(a)}
                                  >
                                    Duyệt
                                  </Button>
                                  <Button
                                    size="table"
                                    variant="secondary"
                                    disabled={busy}
                                    onClick={() => setRejectAdj(a)}
                                  >
                                    Từ chối
                                  </Button>
                                </div>
                              )}
                            </td>
                          ) : null}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          {payrollRes.loading && !payrollRes.data ? (
            <StateView kind="loading" />
          ) : payrollRes.error ? (
            <LoadError error={payrollRes.error} onRetry={() => void payrollRes.reload()} />
          ) : payrollItems.length === 0 ? (
            <StateView kind="empty" message="Chưa có dữ liệu công hoặc khoản lương trong tháng này." />
          ) : (
            <div className={selectedItem ? "tb-split-layout" : ""}>
              <div className="tb-table-wrap">
                <table className="tb-table">
                  <caption className="tb-sr-only">Bảng lương tạm tính tháng {monthLabel(month)}</caption>
                  <thead>
                    <tr>
                      <th>Nhân viên</th>
                      <th>Lương chuyến/giờ</th>
                      <th>Thưởng mốc</th>
                      <th>Khoản riêng</th>
                      <th>Tạm tính</th>
                    </tr>
                  </thead>
                  <tbody>
                    {payrollItems.map((p) => {
                      const dutiesText = (p.duties?.length ? p.duties : [p.duty])
                        .map((d) => DUTY_LABELS[d] ?? d)
                        .join(", ");
                      const nearHint = p.next_milestones?.[0];
                      const active = selectedItem?.user_id === p.user_id;
                      return (
                        <tr
                          key={p.user_id}
                          className={active ? "tb-row--active" : ""}
                          onClick={() => setSelectedUserId(p.user_id)}
                          style={{ cursor: "pointer" }}
                        >
                          <td>
                            <button type="button" className="tb-row-btn" aria-pressed={active}>
                              <strong>{p.full_name}</strong>
                            </button>
                            <div className="tb-muted">{dutiesText}</div>
                            {nearHint ? (
                              <div className="tb-muted" style={{ fontSize: 12 }}>
                                {milestoneHint(nearHint)}
                              </div>
                            ) : null}
                          </td>
                          <td className="tb-num">
                            {p.missing_rate ? (
                              <Badge tone="cho">Thiếu đơn giá</Badge>
                            ) : (
                              formatMoney(p.base_pay ?? p.estimated_pay)
                            )}
                          </td>
                          <td className="tb-num">{formatMoney(p.bonus_pay ?? 0)}</td>
                          <td className="tb-num">
                            {p.adjustment_pay ? formatSignedMoney(p.adjustment_pay) : "0đ"}
                          </td>
                          <td className="tb-num">
                            <strong>{formatMoney(p.estimated_pay)}</strong>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {selectedItem ? (
                <aside className="tb-side-panel" aria-label={`Chi tiết lương của ${selectedItem.full_name}`}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    <h3 style={{ margin: 0 }}>{selectedItem.full_name}</h3>
                    <Button size="table" variant="secondary" onClick={() => setSelectedUserId(null)}>
                      Đóng
                    </Button>
                  </div>
                  <p className="tb-muted" style={{ margin: "4px 0 12px" }}>
                    Tổng tạm tính: <strong className="tb-num">{formatMoney(selectedItem.estimated_pay)}</strong>
                  </p>

                  <div className="tb-info-box" style={{ marginBottom: 12 }}>
                    <h4 style={{ marginTop: 0 }}>Lương theo chức danh</h4>
                    {(selectedItem.by_duty ?? []).length === 0 ? (
                      <p className="tb-muted">Chưa có ca được tính công trong tháng.</p>
                    ) : (
                      (selectedItem.by_duty ?? []).map((d) => (
                        <div key={d.duty} style={{ marginBottom: 10 }}>
                          <div>
                            <strong>{DUTY_LABELS[d.duty] ?? d.duty}</strong>:{" "}
                            {d.missing_rate ? (
                              <Badge tone="cho">Thiếu đơn giá</Badge>
                            ) : (
                              <span className="tb-num">{formatMoney(d.base_pay)}</span>
                            )}
                          </div>
                          <div className="tb-muted" style={{ fontSize: 13 }}>
                            {d.shifts_count} ca · {d.trips_count} chuyến · {d.hours} giờ · {d.work_days} ngày công
                          </div>
                          {d.bonuses.map((b) => (
                            <div key={b.rule_id} style={{ fontSize: 13 }}>
                              {bonusLineText(b)}
                            </div>
                          ))}
                          {d.next_milestones.map((nm) => (
                            <div key={nm.rule_id} className="tb-muted" style={{ fontSize: 12 }}>
                              {milestoneHint(nm)}
                            </div>
                          ))}
                        </div>
                      ))
                    )}
                  </div>

                  <div className="tb-info-box" style={{ marginBottom: 12 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                      <h4 style={{ margin: 0 }}>Khoản riêng trong tháng</h4>
                      {canEdit ? (
                        <Button
                          size="table"
                          variant="secondary"
                          onClick={() => openAddModal({ id: selectedItem.user_id, name: selectedItem.full_name })}
                        >
                          Thêm khoản
                        </Button>
                      ) : null}
                    </div>
                    {(selectedItem.adjustments ?? []).length === 0 ? (
                      <p className="tb-muted" style={{ margin: 0 }}>Chưa có khoản riêng nào.</p>
                    ) : (
                      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 10 }}>
                        {(selectedItem.adjustments ?? []).map((a) => (
                          <div key={a.id} style={{ borderTop: "1px solid var(--mau-duong-ke)", paddingTop: 8 }}>
                            <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                              <strong>{ADJUSTMENT_KIND_LABELS[a.kind]}</strong>
                              <span className="tb-num">{formatSignedMoney(a.amount)}</span>
                            </div>
                            <div style={{ fontSize: 13 }}>{a.reason}</div>
                            <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 4, flexWrap: "wrap" }}>
                              <Badge
                                tone={
                                  a.status === "APPROVED"
                                    ? "tot"
                                    : a.status === "PENDING"
                                      ? "cho"
                                      : a.status === "REJECTED"
                                        ? "xau"
                                        : "trung-tinh"
                                }
                              >
                                {ADJUSTMENT_STATUS_LABELS[a.status]}
                              </Badge>
                              {canEdit && a.status === "APPROVED" && a.created_by !== currentUserId ? (
                                <Button
                                  size="table"
                                  variant="danger"
                                  disabled={busy}
                                  onClick={() => setVoidAdj(a)}
                                >
                                  Hủy khoản
                                </Button>
                              ) : null}
                              {canEdit && a.status === "PENDING" && a.created_by === currentUserId ? (
                                <Button
                                  size="table"
                                  variant="secondary"
                                  disabled={busy}
                                  onClick={() => setWithdrawAdj(a)}
                                >
                                  Rút lại
                                </Button>
                              ) : null}
                            </div>
                            {a.void_reason ? (
                              <div className="tb-muted" style={{ fontSize: 12 }}>
                                Đã hủy: {a.void_reason}
                              </div>
                            ) : null}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </aside>
              ) : null}
            </div>
          )}
        </>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 24 }}>
          <div className="tb-payroll-grid">
            {canEdit ? (
              <form onSubmit={onRequestSaveRate} className="tb-card" style={{ padding: 20 }}>
                <h3 style={{ marginTop: 0 }}>Đặt đơn giá lương</h3>
                <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 12 }}>
                  <FormField id="pr-duty" label="Chức danh">
                    <select
                      id="pr-duty"
                      className="tb-select"
                      value={duty}
                      onChange={(e) => setDuty(e.target.value as typeof duty)}
                    >
                      <option value="DRIVER">Tài xế</option>
                      <option value="ATTENDANT">Tiếp viên</option>
                      <option value="CASHIER">Thu ngân</option>
                    </select>
                  </FormField>
                  <FormField id="pr-unit" label="Đơn vị tính">
                    <select
                      id="pr-unit"
                      className="tb-select"
                      value={unit}
                      onChange={(e) => setUnit(e.target.value as typeof unit)}
                    >
                      <option value="TRIP">Theo chuyến</option>
                      <option value="HOUR">Theo giờ</option>
                    </select>
                  </FormField>
                  <FormField id="pr-rate" label="Đơn giá (đồng)">
                    <MoneyInput id="pr-rate" className="tb-input" value={rate} onChange={setRate} placeholder="Nhập đơn giá..." />
                  </FormField>
                  <FormField id="pr-vf" label="Hiệu lực từ">
                    <input
                      id="pr-vf"
                      type="date"
                      className="tb-input"
                      min={hasRate ? today : undefined}
                      value={validFrom}
                      onChange={(e) => setValidFrom(e.target.value)}
                    />
                  </FormField>
                  <Button type="submit" variant="primary" disabled={busy || !canSaveRate}>
                    Lưu đơn giá mới
                  </Button>
                </div>
              </form>
            ) : null}

            <div className="tb-card" style={{ padding: 20 }}>
              <h3 style={{ marginTop: 0 }}>Danh sách đơn giá</h3>
              {ratesRes.loading && !ratesRes.data ? (
                <StateView kind="loading" />
              ) : ratesRes.error ? (
                <LoadError error={ratesRes.error} onRetry={() => void ratesRes.reload()} />
              ) : allRates.length === 0 ? (
                <StateView kind="empty" message="Chưa có đơn giá lương nào." />
              ) : (
                <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 16 }}>
                  {(
                    [
                      { title: "Đang áp dụng", rows: activeRates },
                      { title: "Sắp áp dụng", rows: upcomingRates },
                      { title: "Đã hết hạn", rows: expiredRates },
                    ] as const
                  )
                    .filter((g) => g.rows.length > 0)
                    .map((group) => (
                      <div key={group.title}>
                        <h4 style={{ margin: "0 0 8px" }}>{group.title}</h4>
                        <div className="tb-table-wrap">
                          <table className="tb-table">
                            <thead>
                              <tr>
                                <th>Chức danh</th>
                                <th>Đơn vị</th>
                                <th>Đơn giá</th>
                                <th>Hiệu lực</th>
                              </tr>
                            </thead>
                            <tbody>
                              {group.rows.map((r) => (
                                <tr key={r.id}>
                                  <td>{DUTY_LABELS[r.duty] ?? r.duty}</td>
                                  <td>{r.unit === "TRIP" ? "Chuyến" : "Giờ"}</td>
                                  <td className="tb-num">{formatMoney(r.rate)}</td>
                                  <td className="tb-num">
                                    {formatVnDate(r.valid_from)}
                                    {r.valid_to ? ` – ${formatVnDate(r.valid_to)}` : ""}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </div>

          <div className="tb-payroll-grid">
            {canEdit ? (
              <form onSubmit={onRequestSaveBonus} className="tb-card" style={{ padding: 20 }}>
                <h3 style={{ marginTop: 0 }}>Thêm mốc thưởng</h3>
                <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 12 }}>
                  <FormField id="br-duty" label="Chức danh">
                    <select
                      id="br-duty"
                      className="tb-select"
                      value={bDuty}
                      onChange={(e) => setBDuty(e.target.value as typeof bDuty)}
                    >
                      <option value="DRIVER">Tài xế</option>
                      <option value="ATTENDANT">Tiếp viên</option>
                      <option value="CASHIER">Thu ngân</option>
                    </select>
                  </FormField>
                  <FormField id="br-metric" label="Loại mốc">
                    <select
                      id="br-metric"
                      className="tb-select"
                      value={bMetric}
                      onChange={(e) => setBMetric(e.target.value as typeof bMetric)}
                    >
                      <option value="TRIPS">Theo số chuyến (cộng thêm mỗi chuyến)</option>
                      <option value="DAYS">Theo ngày công (cộng một lần)</option>
                    </select>
                  </FormField>
                  <FormField id="br-th" label={bMetric === "TRIPS" ? "Mốc số chuyến" : "Mốc số ngày công"}>
                    <input
                      id="br-th"
                      type="number"
                      min={1}
                      className="tb-input"
                      value={bThreshold}
                      onChange={(e) => setBThreshold(e.target.value)}
                      placeholder={bMetric === "TRIPS" ? "Ví dụ: 200" : "Ví dụ: 22"}
                    />
                  </FormField>
                  <FormField
                    id="br-amt"
                    label={bMetric === "TRIPS" ? "Cộng thêm mỗi chuyến (đồng)" : "Thưởng một lần (đồng)"}
                  >
                    <MoneyInput id="br-amt" className="tb-input" value={bAmount} onChange={setBAmount} placeholder="Nhập số tiền..." />
                  </FormField>
                  <FormField id="br-month" label="Hiệu lực từ tháng (ngày mùng 1)">
                    <input
                      id="br-month"
                      type="month"
                      className="tb-input"
                      min={hasRuleForDutyMetric ? today.slice(0, 7) : undefined}
                      value={bValidMonth}
                      onChange={(e) => setBValidMonth(e.target.value)}
                    />
                  </FormField>
                  <Button type="submit" variant="secondary" disabled={busy || !canSaveBonus}>
                    Lưu mốc thưởng
                  </Button>
                </div>
              </form>
            ) : null}

            <div className="tb-card" style={{ padding: 20 }}>
              <h3 style={{ marginTop: 0 }}>Danh sách mốc thưởng</h3>
              {bonusRes.loading && !bonusRes.data ? (
                <StateView kind="loading" />
              ) : bonusRes.error ? (
                <LoadError error={bonusRes.error} onRetry={() => void bonusRes.reload()} />
              ) : allRules.length === 0 ? (
                <StateView kind="empty" message="Chưa đặt mốc thưởng nào." />
              ) : (
                <div className="tb-table-wrap">
                  <table className="tb-table">
                    <thead>
                      <tr>
                        <th>Chức danh</th>
                        <th>Mốc</th>
                        <th>Mức thưởng</th>
                        <th>Hiệu lực</th>
                        {canEdit ? <th>Thao tác</th> : null}
                      </tr>
                    </thead>
                    <tbody>
                      {allRules.map((r) => (
                        <tr key={r.id}>
                          <td>{DUTY_LABELS[r.duty] ?? r.duty}</td>
                          <td className="tb-num">
                            {r.threshold} {r.metric === "TRIPS" ? "chuyến" : "ngày công"}
                          </td>
                          <td className="tb-num">
                            {formatMoney(r.amount)}
                            {r.metric === "TRIPS" ? "/chuyến" : " (1 lần)"}
                          </td>
                          <td className="tb-num">
                            {formatVnDate(r.valid_from)}
                            {r.valid_to ? ` – ${formatVnDate(r.valid_to)}` : ""}
                          </td>
                          {canEdit ? (
                            <td>
                              {!r.valid_to ? (
                                <Button
                                  size="table"
                                  variant="secondary"
                                  disabled={busy}
                                  onClick={() => setClosingRule(r)}
                                >
                                  Đóng hạn
                                </Button>
                              ) : (
                                <span className="tb-muted">Đã đóng</span>
                              )}
                            </td>
                          ) : null}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {addingForUser ? (
        <Modal
          title={`Thêm khoản lương riêng — tháng ${monthLabel(month)}`}
          busy={busy}
          onClose={() => setAddingForUser(null)}
        >
          <form onSubmit={(e) => void onSubmitAdjustment(e)} style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 12 }}>
            <FormField id="adj-user" label="Nhân viên">
              <select
                id="adj-user"
                className="tb-select"
                value={addingForUser.id}
                onChange={(e) => {
                  const found = (staffRes.data?.items ?? []).find((u) => u.id === e.target.value);
                  setAddingForUser({
                    id: e.target.value,
                    name: found?.full_name || found?.username || addingForUser.name,
                  });
                  setAdjCorrectsId("");
                }}
              >
                {(staffRes.data?.items ?? []).map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.full_name || u.username}
                  </option>
                ))}
                {!(staffRes.data?.items ?? []).some((u) => u.id === addingForUser.id) ? (
                  <option value={addingForUser.id}>{addingForUser.name}</option>
                ) : null}
              </select>
            </FormField>
            <FormField id="adj-kind" label="Loại khoản">
              <select
                id="adj-kind"
                className="tb-select"
                value={adjKind}
                onChange={(e) => {
                  setAdjKind(e.target.value as PayAdjustmentKind);
                  setAdjCorrectsId("");
                }}
              >
                <option value="ALLOWANCE">Phụ cấp (+)</option>
                <option value="BONUS">Thưởng thêm (+)</option>
                <option value="BACKPAY">Bù thiếu (+)</option>
                <option value="CORRECTION">Trừ khoản cộng nhầm (-)</option>
              </select>
            </FormField>
            {adjKind === "CORRECTION" ? (
              <FormField id="adj-corrects" label="Khoản đã duyệt cần trừ lại *">
                {approvedPositiveForTarget.length === 0 ? (
                  <AlertBanner tone="warn">
                    Nhân viên này chưa có khoản cộng đã duyệt trong tháng {monthLabel(month)} để trừ lại.
                  </AlertBanner>
                ) : (
                  <select
                    id="adj-corrects"
                    className="tb-select"
                    value={adjCorrectsId}
                    onChange={(e) => setAdjCorrectsId(e.target.value)}
                    required
                  >
                    <option value="">— Chọn khoản gốc —</option>
                    {approvedPositiveForTarget.map((a) => (
                      <option key={a.id} value={a.id}>
                        {ADJUSTMENT_KIND_LABELS[a.kind]} {formatMoney(a.amount)} — {a.reason}
                      </option>
                    ))}
                  </select>
                )}
              </FormField>
            ) : null}
            <FormField id="adj-amount" label="Số tiền (đồng) *">
              <MoneyInput id="adj-amount" className="tb-input" value={adjAmount} onChange={setAdjAmount} placeholder="Nhập số tiền..." />
            </FormField>
            <FormField id="adj-reason" label="Lý do (bắt buộc) *">
              <input
                id="adj-reason"
                className="tb-input"
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
                placeholder="Ví dụ: Phụ cấp trực lễ 30/4"
                required
              />
            </FormField>
            {msg?.tone === "error" ? <AlertBanner tone="error">{msg.text}</AlertBanner> : null}
            <div className="tb-modal-actions">
              <Button variant="secondary" disabled={busy} onClick={() => setAddingForUser(null)}>
                Hủy
              </Button>
              <Button
                type="submit"
                variant="primary"
                disabled={
                  busy ||
                  !(Number(adjAmount) > 0) ||
                  !adjReason.trim() ||
                  (adjKind === "CORRECTION" && !adjCorrectsId)
                }
              >
                Tạo khoản chờ duyệt
              </Button>
            </div>
          </form>
        </Modal>
      ) : null}

      <ConfirmModal
        open={confirmRate}
        title="Xác nhận lưu đơn giá mới?"
        description={`Chức danh ${DUTY_LABELS[duty] ?? duty}: giá cũ ${
          currentRate
            ? `${formatMoney(currentRate.rate)}/${currentRate.unit === "TRIP" ? "chuyến" : "giờ"}`
            : "chưa đặt"
        }, giá mới ${formatMoney(parsedRate)}/${unit === "TRIP" ? "chuyến" : "giờ"}, áp dụng từ ${formatVnDate(validFrom)}.`}
        confirmLabel="Xác nhận lưu"
        busy={busy}
        onCancel={() => setConfirmRate(false)}
        onConfirm={() => void onConfirmSaveRate()}
      />

      <ConfirmModal
        open={confirmBonus}
        title="Xác nhận lưu mốc thưởng mới?"
        description={`${DUTY_LABELS[bDuty] ?? bDuty}: đạt ${parsedThreshold} ${
          bMetric === "TRIPS" ? "chuyến" : "ngày công"
        } thưởng ${formatMoney(parsedBonusAmount)}${bMetric === "TRIPS" ? "/chuyến" : " (1 lần)"}, hiệu lực từ 01/${bValidMonth.slice(5, 7)}/${bValidMonth.slice(0, 4)}.`}
        confirmLabel="Xác nhận lưu"
        busy={busy}
        onCancel={() => setConfirmBonus(false)}
        onConfirm={() => void onConfirmSaveBonus()}
      />

      <ConfirmModal
        open={closingRule !== null}
        title="Đóng hạn mốc thưởng?"
        description={
          closingRule
            ? `Đóng hạn mốc ${closingRule.threshold} ${closingRule.metric === "TRIPS" ? "chuyến" : "ngày công"} (${DUTY_LABELS[closingRule.duty] ?? closingRule.duty}) vào cuối tháng hiện tại.`
            : ""
        }
        confirmLabel="Đóng hạn"
        busy={busy}
        onCancel={() => setClosingRule(null)}
        onConfirm={() => void onConfirmCloseRule()}
      />

      <ConfirmModal
        open={approveAdj !== null}
        title="Duyệt khoản lương này?"
        description={
          approveAdj
            ? `${approveAdj.user_name}: ${ADJUSTMENT_KIND_LABELS[approveAdj.kind]} ${formatSignedMoney(approveAdj.amount)} (${approveAdj.reason}).`
            : ""
        }
        confirmLabel="Duyệt khoản"
        busy={busy}
        onCancel={() => setApproveAdj(null)}
        onConfirm={() => void onApproveAdj()}
      />

      <ConfirmModal
        open={rejectAdj !== null}
        title="Từ chối khoản lương này?"
        description={rejectAdj ? `Từ chối khoản ${formatSignedMoney(rejectAdj.amount)} của ${rejectAdj.user_name}.` : ""}
        confirmLabel="Từ chối"
        danger
        requireReason
        busy={busy}
        onCancel={() => setRejectAdj(null)}
        onConfirm={(note) => void onRejectAdj(note)}
      />

      <ConfirmModal
        open={withdrawAdj !== null}
        title="Rút khoản đang chờ duyệt?"
        description={withdrawAdj ? `Rút khoản ${formatSignedMoney(withdrawAdj.amount)} của ${withdrawAdj.user_name}.` : ""}
        confirmLabel="Rút lại"
        busy={busy}
        onCancel={() => setWithdrawAdj(null)}
        onConfirm={() => void onWithdrawAdj()}
      />

      <ConfirmModal
        open={voidAdj !== null}
        title="Hủy khoản đã duyệt?"
        description={
          voidAdj
            ? `Hủy khoản ${formatSignedMoney(voidAdj.amount)} của ${voidAdj.user_name}. Nhân viên sẽ nhận thông báo.`
            : ""
        }
        confirmLabel="Hủy khoản"
        danger
        requireReason
        busy={busy}
        onCancel={() => setVoidAdj(null)}
        onConfirm={(reason) => void onVoidAdj(reason)}
      />
    </section>
  );
}

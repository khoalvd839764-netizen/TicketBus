import React from "react";
import type { CompanyDetailBe10 } from "@ticketbus/api-client";
import { companyConditions, companyProfileRows } from "../features/companies";
import { formatVnDate } from "../features/format";
import { AlertBanner } from "./AlertBanner";
import { Badge } from "./Badge";

/** Tab "Hồ sơ & Điều kiện" của một đơn vị vận tải. */
export function CompanyProfile({ detail }: { detail: CompanyDetailBe10 }) {
  const conditions = companyConditions(detail.readiness);
  const missing = conditions.filter((c) => !c.ok).length;
  return (
    <>
      {detail.status_reason ? <AlertBanner tone="warn">Lý do: {detail.status_reason}</AlertBanner> : null}
      <div className="tb-company-grid">
        <section aria-labelledby="company-profile">
          <h4 id="company-profile">Hồ sơ</h4>
          <dl className="tb-company-facts">
            {companyProfileRows(detail).map(([label, value]) => (
              <React.Fragment key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </React.Fragment>
            ))}
          </dl>
        </section>
        <section aria-labelledby="company-conditions">
          <h4 id="company-conditions">
            Điều kiện hoạt động{" "}
            <Badge tone={missing ? "cho" : "tot"}>{missing ? `Thiếu ${missing}` : "Đủ"}</Badge>
          </h4>
          <ul className="tb-company-conditions">
            {conditions.map((c) => (
              <li key={c.label}>
                <span>
                  <strong>{c.label}</strong>
                  <span className="tb-muted">{c.detail}</span>
                </span>
                <Badge tone={c.ok ? "tot" : "xau"}>{c.ok ? "Đạt" : "Chưa đạt"}</Badge>
              </li>
            ))}
          </ul>
          {detail.status === "PENDING" ? (
            <p className="tb-muted">Đủ cả 4 điều kiện thì đơn vị tự chuyển sang Đang hoạt động.</p>
          ) : null}
        </section>
      </div>

      <h4>Hợp đồng ({detail.contracts.length})</h4>
      {detail.contracts.length === 0 ? (
        <p className="tb-muted">Chưa có hợp đồng.</p>
      ) : (
        <div className="tb-table-wrap">
          <table className="tb-table">
            <caption className="tb-sr-only">Hợp đồng của đơn vị</caption>
            <thead>
              <tr>
                <th scope="col">Số hợp đồng</th>
                <th scope="col">Hình thức</th>
                <th scope="col">Số quyết định</th>
                <th scope="col">Thời hạn</th>
                <th scope="col">Tuyến được giao</th>
              </tr>
            </thead>
            <tbody>
              {detail.contracts.map((ct) => (
                <tr key={ct.id}>
                  <td>
                    <strong>{ct.contract_no}</strong>
                  </td>
                  <td>{ct.award_type === "TENDER" ? "Đấu thầu" : "Đặt hàng"}</td>
                  <td>{ct.decision_no}</td>
                  <td>
                    {formatVnDate(ct.starts_on)} – {formatVnDate(ct.ends_on)}
                  </td>
                  <td>{ct.routes.map((r) => `Tuyến ${r.ref}`).join(", ") || "Chưa có"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

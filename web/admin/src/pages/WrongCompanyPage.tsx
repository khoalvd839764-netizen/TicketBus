import React, { useCallback, useState } from "react";
import { AlertBanner, Button, FormField, LoadError } from "../components";
import { AuthShell } from "../features/auth/AuthShell";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { useResource } from "../features/list/useResource";

export function WrongCompanyPage({
  onBack,
  onLoggedOut,
}: {
  onBack: () => void;
  onLoggedOut: () => void;
}) {
  const { api, adminMe, lastUsername, endLocalSession } = useAuth();
  const { busy, run } = useAsyncAction();
  const companies = useResource(useCallback(() => api.listAdminCompanies(), [api]));
  const [chosen, setChosen] = useState("");
  const [error, setError] = useState<string | null>(null);

  const others = companies.data?.items.filter((c) => c.id !== adminMe?.company?.id) ?? [];
  const selected = chosen || others[0]?.id || "";

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setError(null);
    await run(async () => {
      try {
        await api.reportWrongCompany({ claimed_company_id: selected });
        endLocalSession();
        onLoggedOut();
      } catch (err) {
        setError(errorText(err, "Không gửi được báo cáo."));
      }
    });
  }

  return (
    <AuthShell>
      <h1 className="tb-auth-title">Sai đơn vị?</h1>
      <p className="tb-auth-subtitle">Đơn vị do tài khoản quyết định, không chọn lại ở đây được</p>
      <AlertBanner tone="warn">
        Tài khoản {lastUsername} đang thuộc {adminMe?.company?.name ?? "một đơn vị chưa rõ tên"}.
      </AlertBanner>
      {companies.error ? (
        <LoadError error={companies.error} onRetry={() => void companies.reload()} />
      ) : null}
      <form onSubmit={handleSubmit}>
        <FormField id="claimed-company" label="Bạn thuộc đơn vị nào">
          <select
            id="claimed-company"
            className="tb-select"
            value={selected}
            onChange={(e) => setChosen(e.target.value)}
            required
          >
            {others.length === 0 ? (
              <option value="">{companies.loading ? "Đang tải..." : "Không có đơn vị khác"}</option>
            ) : null}
            {others.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </FormField>
        {error ? <AlertBanner tone="error">{error}</AlertBanner> : null}
        <div className="tb-stack">
          <Button type="submit" size="lg" fullWidth disabled={busy || !selected}>
            {busy ? "Đang gửi..." : "Báo Admin và đăng xuất"}
          </Button>
          <Button variant="secondary" size="lg" fullWidth onClick={onBack}>
            Quay lại
          </Button>
        </div>
      </form>
    </AuthShell>
  );
}

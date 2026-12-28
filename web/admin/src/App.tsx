import React, { useCallback, useEffect, useState } from "react";
import { Sidebar, Splash } from "./components";
import { CommandPalette } from "./components/CommandPalette";
import { TrustedBrowsersModal } from "./components/TrustedBrowsersModal";
import { AttentionProvider, useAttention } from "./features/attention/AttentionContext";
import { AuthProvider, useAuth } from "./features/auth/AuthContext";
import { centerScopes, getRoleMeta } from "./features/auth/roles";
import { WelcomeSplash } from "./features/auth/WelcomeSplash";
import { IncidentAlerts } from "./features/incidents/IncidentAlerts";
import { resolveRoute, type PageName } from "./features/auth/routing";
import { AbsencesPage } from "./pages/AbsencesPage";
import { AdminSessionsPage } from "./pages/AdminSessionsPage";
import { AdminUserFormPage } from "./pages/AdminUserFormPage";
import { AdminUsersPage } from "./pages/AdminUsersPage";
import { AuditLogsPage } from "./pages/AuditLogsPage";
import { PassengerLookupPage } from "./pages/PassengerLookupPage";
import { BlockedItemsPage } from "./pages/BlockedItemsPage";
import { CardDetailPage } from "./pages/CardDetailPage";
import { ChangeRequestDetailPage } from "./pages/ChangeRequestDetailPage";
import { ChangeRequestsPage } from "./pages/ChangeRequestsPage";
import { CenterRequestsPage } from "./pages/CenterRequestsPage";
import { CompaniesPage } from "./pages/CompaniesPage";
import { CompanyDetailCenterPage } from "./pages/CompanyDetailCenterPage";
import { CompanyStaffDetailPage } from "./pages/CompanyStaffDetailPage";
import { ComplaintDetailPage } from "./pages/ComplaintDetailPage";
import { ComplaintsPage } from "./pages/ComplaintsPage";
import { ConcessionsPage } from "./pages/ConcessionsPage";
import { EkycReviewsPage } from "./pages/EkycReviewsPage";
import { DashboardPage } from "./pages/DashboardPage";
import { DispatchPage } from "./pages/DispatchPage";
import { FaresPoliciesPage } from "./pages/FaresPoliciesPage";
import { OpsReferralsPage } from "./pages/OpsReferralsPage";
import { OpsSettingsPage } from "./pages/OpsSettingsPage";
import { PayrollPage } from "./pages/PayrollPage";
import { RoutesCenterPage } from "./pages/RoutesCenterPage";
import { SupportTicketsPage } from "./pages/SupportTicketsPage";
import { TimetablesPage } from "./pages/TimetablesPage";
import { VehiclesPage } from "./pages/VehiclesPage";
import { DeviceApprovePage } from "./pages/DeviceApprovePage";
import { DeviceBatchApprovePage } from "./pages/DeviceBatchApprovePage";
import { DeviceDetailPage } from "./pages/DeviceDetailPage";
import { DeviceRevokePage } from "./pages/DeviceRevokePage";
import { DevicesPage } from "./pages/DevicesPage";
import { EmergencyLockUserPage } from "./pages/EmergencyLockUserPage";
import { ForceCloseShiftPage } from "./pages/ForceCloseShiftPage";
import { ForgotPasswordPage } from "./pages/ForgotPasswordPage";
import { ItSessionsPage } from "./pages/ItSessionsPage";
import { LoginPage } from "./pages/LoginPage";
import { ForbiddenPage, NotFoundPage } from "./pages/MissingPages";
import { PayeeAccountPage } from "./pages/PayeeAccountPage";
import { ReceiveCashPage } from "./pages/ReceiveCashPage";
import { ReportsPage } from "./pages/ReportsPage";
import { ReviewFlagDetailPage } from "./pages/ReviewFlagDetailPage";
import { ReviewFlagsPage } from "./pages/ReviewFlagsPage";
import { SosPage } from "./pages/SosPage";
import { SessionConfirmPage } from "./pages/SessionConfirmPage";
import { ShiftReconciliationPage } from "./pages/ShiftReconciliationPage";
import { StaffFormPage } from "./pages/StaffFormPage";
import { StaffListPage } from "./pages/StaffListPage";
import { StaffOffboardPage } from "./pages/StaffOffboardPage";
import { WeeklySchedulePage } from "./pages/WeeklySchedulePage";
import { BankDepositsPage } from "./pages/BankDepositsPage";
import { FeedbackPage } from "./pages/FeedbackPage";
import { UnitAuditPage } from "./pages/UnitAuditPage";
import { WrongCompanyPage } from "./pages/WrongCompanyPage";

type Navigate = (path: string, replace?: boolean) => void;

const PAGES: Record<PageName, (id: string, go: Navigate, search: string) => React.ReactElement> = {
  "admin-dashboard": (_, go) => <DashboardPage mode="admin" onNavigate={go} />,
  "admin-sos": () => <SosPage center readOnly />,
  "admin-companies": () => <CompaniesPage readOnly />,
  "center-sos": () => <SosPage center />,
  "company-sos": () => <SosPage center={false} />,
  "admin-change-requests": (_, go) => <ChangeRequestsPage onNavigate={go} />,
  "admin-change-request-detail": (id, go) => <ChangeRequestDetailPage requestId={id} onNavigate={go} />,
  "admin-reports": (_, go, search) => <ReportsPage mode="admin" search={search} onNavigate={go} />,
  "admin-users": (_, go) => <AdminUsersPage onNavigate={go} />,
  "admin-user-form": (id, go) => <AdminUserFormPage userId={id || null} onNavigate={go} />,
  "admin-sessions": (_, go) => <AdminSessionsPage onNavigate={go} />,
  "admin-audit-logs": () => <AuditLogsPage />,
  "it-staff": (_, go) => <StaffListPage mode="it" onNavigate={go} />,
  "it-staff-form": (id, go) => <StaffFormPage userId={id || null} onNavigate={go} />,
  "it-offboard": (id, go) => <StaffOffboardPage userId={id} onNavigate={go} />,
  "it-devices": (_, go) => <DevicesPage mode="it" onNavigate={go} />,
  "it-device-detail": (id, go) => <DeviceDetailPage deviceId={id} mode="it" onNavigate={go} />,
  "it-vehicles": () => <VehiclesPage readOnly />,
  "it-devices-pending": (_, go) => <DeviceBatchApprovePage onNavigate={go} />,
  "it-device-approve": (id, go) => <DeviceApprovePage deviceId={id} mode="it" onNavigate={go} />,
  "it-device-revoke": (id, go) => <DeviceRevokePage deviceId={id} mode="it" onNavigate={go} />,
  "it-sessions": (_, go) => <ItSessionsPage onNavigate={go} />,
  "it-support": () => <SupportTicketsPage mode="it" />,
  "it-audit-logs": () => <UnitAuditPage />,
  "company-dashboard": (_, go) => <DashboardPage mode="company" onNavigate={go} />,
  "company-dispatch": (_, _go, search) => <DispatchPage key={search} search={search} />,
  "company-schedule": () => <WeeklySchedulePage />,
  "company-absences": () => <AbsencesPage />,
  "company-payroll": () => <PayrollPage />,
  "company-vehicles": () => <VehiclesPage />,
  "company-support": () => <SupportTicketsPage mode="company" />,
  "company-feedback": () => <FeedbackPage mode="company" />,
  "company-bank-deposits": () => <BankDepositsPage />,
  "center-feedback": () => <FeedbackPage mode="center" />,
  "company-staff": (_, go) => <StaffListPage mode="company" onNavigate={go} />,
  "company-staff-detail": (id, go) => <CompanyStaffDetailPage userId={id} onNavigate={go} />,
  "company-staff-lock": (id, go) => <EmergencyLockUserPage userId={id} onNavigate={go} />,
  "company-devices": (_, go) => <DevicesPage mode="company" onNavigate={go} />,
  "company-device-detail": (id, go) => <DeviceDetailPage deviceId={id} mode="company" onNavigate={go} />,
  "company-device-approve": (id, go) => (
    <DeviceApprovePage deviceId={id} mode="company" onNavigate={go} />
  ),
  "company-device-revoke": (id, go) => (
    <DeviceRevokePage deviceId={id} mode="company" onNavigate={go} />
  ),
  "company-shifts": (_, go) => <ShiftReconciliationPage onNavigate={go} />,
  "company-shift-receive": (id, go) => <ReceiveCashPage shiftId={id} onNavigate={go} />,
  "company-shift-force-close": (_, go) => <ForceCloseShiftPage onNavigate={go} />,
  "company-reports": (_, go, search) => <ReportsPage mode="company" search={search} onNavigate={go} />,
  "center-dashboard": (_, go) => <DashboardPage mode="center" onNavigate={go} />,
  "center-routes": () => <RoutesCenterPage />,
  "center-fares": () => <FaresPoliciesPage />,
  "center-payee": () => <PayeeAccountPage />,
  "center-timetables": () => <TimetablesPage />,
  "center-ops-settings": () => <OpsSettingsPage />,
  "center-requests": () => <CenterRequestsPage />,
  "center-ops-referrals": () => <OpsReferralsPage />,
  "center-audit-logs": () => <AuditLogsPage />,
  "center-passengers": (_, go) => <PassengerLookupPage onNavigate={go} />,
  "center-blocked": (_, go) => <BlockedItemsPage onNavigate={go} />,
  "center-card-detail": (id) => <CardDetailPage cardId={id} />,
  "center-concessions": () => <ConcessionsPage />,
  "center-ekyc": () => <EkycReviewsPage />,
  "center-complaints": (_, go) => <ComplaintsPage onNavigate={go} />,
  "center-complaint-detail": (id, go) => <ComplaintDetailPage complaintId={id} onNavigate={go} />,
  "center-review-flags": (_, go) => <ReviewFlagsPage onNavigate={go} />,
  "center-review-flag-detail": (id, go) => <ReviewFlagDetailPage flagId={id} onNavigate={go} />,
  "center-reports": (_, go, search) => <ReportsPage mode="center" search={search} onNavigate={go} />,
  "center-staff": (_, go) => <StaffListPage mode="center" onNavigate={go} />,
  "center-devices": (_, go) => <DevicesPage mode="center" onNavigate={go} />,
  "center-device-detail": (id, go) => <DeviceDetailPage deviceId={id} mode="center" onNavigate={go} />,
  "center-companies": (_, go) => <CompaniesPage onNavigate={go} />,
  "center-company-detail": (id, go) => <CompanyDetailCenterPage companyId={id} onNavigate={go} />,
};

function Redirect({
  to,
  onNavigate,
}: {
  to: string;
  onNavigate: (path: string, replace?: boolean) => void;
}) {
  useEffect(() => onNavigate(to, true), [to, onNavigate]);
  return null;
}

function RouterView() {
  const { adminMe, primaryRole, sessionConfirmed, restoring, logout } = useAuth();
  const { data: attention, companyData, reloadCompany, centerData, reloadCenter } = useAttention();
  const [loc, setLoc] = useState(() => ({
    pathname: window.location.pathname || "/",
    search: window.location.search || "",
  }));
  const { pathname, search } = loc;
  const [showWelcome, setShowWelcome] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [securityOpen, setSecurityOpen] = useState(false);

  const navigate = useCallback((next: string, replace = false) => {
    const url = new URL(next, window.location.origin);
    const nextPath = url.pathname || "/";
    const nextSearch = url.search || "";
    const target = `${nextPath}${nextSearch}`;
    const prevPath = window.location.pathname;
    const current = `${prevPath}${window.location.search}`;
    if (current !== target) {
      window.history[replace ? "replaceState" : "pushState"]({}, "", target);
    }
    setLoc({ pathname: nextPath, search: nextSearch });
    if (!replace || nextPath !== prevPath) {
      window.scrollTo({ top: 0 });
    }
  }, []);

  // Giữ màn chờ đủ cho xe chạy một lượt.
  const [lit, setLit] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setLit(true), 2200);
    return () => clearTimeout(id);
  }, []);

  // Vừa xử lý xong rồi sang trang khác thì số việc trên menu cập nhật ngay, không đợi lượt hỏi 30 giây
  useEffect(() => {
    void reloadCompany();
    void reloadCenter();
  }, [pathname, reloadCompany, reloadCenter]);

  useEffect(() => {
    const onPop = () =>
      setLoc({
        pathname: window.location.pathname || "/",
        search: window.location.search || "",
      });
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (restoring || !lit) return <Splash />;

  if (!adminMe || !primaryRole) {
    return pathname === "/forgot-password" ? (
      <ForgotPasswordPage onNavigate={navigate} />
    ) : (
      <LoginPage
        onNavigate={navigate}
        onAuthenticated={() => {
          setShowWelcome(true);
          navigate("/session-confirm");
        }}
      />
    );
  }

  const scopes = centerScopes(adminMe.session.roles);
  const meta = getRoleMeta(primaryRole, adminMe.company?.name ?? null, scopes);
  const companyRole = primaryRole === "MANAGER_COMPANY" || primaryRole === "IT";

  if (showWelcome) {
    return (
      <WelcomeSplash
        name={adminMe.session.full_name || adminMe.session.phone_masked}
        subtitle={meta.scopeLabel}
        onDone={() => setShowWelcome(false)}
      />
    );
  }

  if (!sessionConfirmed || pathname === "/session-confirm" || pathname === "/wrong-company") {
    if (pathname === "/wrong-company" && companyRole) {
      return (
        <WrongCompanyPage
          onBack={() => navigate("/session-confirm")}
          onLoggedOut={() => navigate("/login")}
        />
      );
    }
    return (
      <SessionConfirmPage
        onEnter={() => navigate(meta.defaultPath)}
        onWrongCompany={() => navigate("/wrong-company")}
      />
    );
  }

  // Kiểm vai trò trước khi dựng màn, nên màn của vai khác không gọi API nào.
  const route = resolveRoute(primaryRole, pathname, meta.defaultPath, scopes);
  if (route.kind === "redirect") return <Redirect to={route.to} onNavigate={navigate} />;

  const goHome = () => navigate(meta.defaultPath);
  const activeNavItem = meta.navItems.find((i) =>
    [i.path, ...(i.also ?? [])].some((p) => pathname === p || pathname.startsWith(`${p}/`)),
  );
  const sectionTabs = activeNavItem?.section
    ? meta.navItems.filter(
        (i) => i.section === activeNavItem.section && i.group === activeNavItem.group,
      )
    : [];

  const navItems =
    primaryRole === "ADMIN" && attention
      ? meta.navItems.map((item) => {
          if (item.path === "/admin/sos" && attention.open_sos > 0) {
            return {
              ...item,
              badge: attention.open_sos,
              badgeTone: "danger" as const,
              badgeLabel: `${attention.open_sos} báo động SOS đang mở`,
            };
          }
          if (item.path === "/admin/change-requests" && attention.change_requests.total > 0) {
            return {
              ...item,
              badge: attention.change_requests.total,
              badgeTone: "warn" as const,
              badgeLabel: `${attention.change_requests.total} yêu cầu chờ duyệt`,
            };
          }
          return item;
        })
      : primaryRole === "MANAGER_COMPANY" && companyData
        ? meta.navItems.map((item) => {
            const c = companyData.counts;
            if (item.path === "/company/sos" && c.sos > 0) {
              return {
                ...item,
                badge: c.sos,
                badgeTone: "danger" as const,
                badgeLabel: `${c.sos} báo động SOS đang mở`,
              };
            }
            if (item.path === "/company/dispatch" && c.dispatch > 0) {
              return {
                ...item,
                badge: c.dispatch,
                badgeTone: "warn" as const,
                badgeLabel: `${c.dispatch} việc điều độ cần xử lý`,
              };
            }
            if (item.path === "/company/shifts" && c.cash > 0) {
              return {
                ...item,
                badge: c.cash,
                badgeTone: "warn" as const,
                badgeLabel: `${c.cash} ca tiền cần xử lý`,
              };
            }
            if (item.path === "/company/payroll" && c.payroll > 0) {
              return {
                ...item,
                badge: c.payroll,
                badgeTone: "warn" as const,
                badgeLabel: `${c.payroll} khoản lương chờ bạn duyệt`,
              };
            }
            if (item.path === "/company/staff" && c.staff > 0) {
              return {
                ...item,
                badge: c.staff,
                badgeTone: "warn" as const,
                badgeLabel: `${c.staff} đề nghị đổi số chờ xác nhận`,
              };
            }
            return item;
          })
        : primaryRole === "MANAGER_CENTER" && centerData
          ? meta.navItems.map((item) => {
              const opsC = centerData.ops?.counts;
              const careC = centerData.care?.counts;
              const sosCount = opsC?.sos ?? careC?.sos ?? 0;
              if (item.path === "/center/sos" && sosCount > 0) {
                return {
                  ...item,
                  badge: sosCount,
                  badgeTone: "danger" as const,
                  badgeLabel: `${sosCount} báo động SOS đang mở`,
                };
              }
              if (opsC) {
                if (item.path === "/center/routes" && opsC.routes > 0) {
                  return { ...item, badge: opsC.routes, badgeTone: "warn" as const, badgeLabel: `${opsC.routes} tuyến bỏ chuyến hôm nay` };
                }
                if (item.path === "/center/companies" && opsC.companies > 0) {
                  return { ...item, badge: opsC.companies, badgeTone: "warn" as const, badgeLabel: `${opsC.companies} đơn vị hoặc hợp đồng cần chú ý` };
                }
                if (item.path === "/center/requests" && opsC.requests > 0) {
                  return { ...item, badge: opsC.requests, badgeTone: "warn" as const, badgeLabel: `${opsC.requests} yêu cầu quá hạn hoặc bị từ chối` };
                }
                if (item.path === "/center/ops-referrals" && (opsC.referrals ?? 0) > 0) {
                  const refCount = opsC.referrals ?? 0;
                  return { ...item, badge: refCount, badgeTone: "warn" as const, badgeLabel: `${refCount} yêu cầu chuyển từ CSKH` };
                }
              }
              if (careC) {
                if (item.path === "/center/complaints" && careC.complaints > 0) {
                  return { ...item, badge: careC.complaints, badgeTone: "warn" as const, badgeLabel: `${careC.complaints} khiếu nại đang mở` };
                }
                if (item.path === "/center/review-flags" && careC.review_flags > 0) {
                  return { ...item, badge: careC.review_flags, badgeTone: "warn" as const, badgeLabel: `${careC.review_flags} lượt nghi vấn chờ xem` };
                }
                if (item.path === "/center/concessions" && careC.concessions > 0) {
                  return { ...item, badge: careC.concessions, badgeTone: "warn" as const, badgeLabel: `${careC.concessions} hồ sơ HSSV chờ duyệt` };
                }
                if (item.path === "/center/ekyc" && careC.ekyc > 0) {
                  return { ...item, badge: careC.ekyc, badgeTone: "warn" as const, badgeLabel: `${careC.ekyc} hồ sơ CCCD chờ duyệt` };
                }
              }
              return item;
            })
          : meta.navItems;

  return (
    <div className={`tb-app-shell tb-app-shell--${meta.theme}`}>
      <a className="tb-skip-link" href="#main-content">
        Chuyển tới nội dung chính
      </a>
      <Sidebar
        theme={meta.theme}
        roleTitle={meta.roleTitle}
        scopeLabel={meta.scopeLabel}
        userName={adminMe.session.full_name || adminMe.session.phone_masked}
        items={navItems}
        currentPath={pathname}
        onNavigate={navigate}
        onOpenSearch={() => setCmdOpen(true)}
        onOpenSecurity={() => setSecurityOpen(true)}
        onLogout={() => {
          void logout().then(() => navigate("/login"));
        }}
      />
      <main id="main-content" className="tb-main" tabIndex={-1}>
        {sectionTabs.length > 1 ? (
          <nav className="tb-subnav" aria-label={activeNavItem?.section}>
            {sectionTabs.map((tab) => {
              const active = tab.path === activeNavItem?.path;
              return (
                <button
                  key={tab.path}
                  type="button"
                  className={`tb-subnav-tab${active ? " tb-subnav-tab--active" : ""}`}
                  aria-current={active ? "page" : undefined}
                  onClick={() => navigate(tab.path)}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>
        ) : null}
        {/* key: đổi bản ghi thì dựng màn mới, không giữ dữ liệu của bản ghi trước */}
        <React.Fragment key={pathname}>
          {route.kind === "page" ? (
            PAGES[route.page](route.id ?? "", navigate, search)
          ) : route.kind === "forbidden" ? (
            <ForbiddenPage onGoHome={goHome} />
          ) : (
            <NotFoundPage onGoHome={goHome} />
          )}
        </React.Fragment>
      </main>
      <CommandPalette
        open={cmdOpen}
        items={navItems}
        onSelect={navigate}
        onClose={() => setCmdOpen(false)}
      />
      <TrustedBrowsersModal open={securityOpen} onClose={() => setSecurityOpen(false)} />
      {primaryRole === "MANAGER_COMPANY" || primaryRole === "MANAGER_CENTER" ? (
        <IncidentAlerts center={primaryRole === "MANAGER_CENTER"} onNavigate={navigate} hideDock={pathname.endsWith("/sos")} />
      ) : null}
    </div>
  );
}

export function App() {
  return (
    <AuthProvider>
      <AttentionProvider>
        <RouterView />
      </AttentionProvider>
    </AuthProvider>
  );
}

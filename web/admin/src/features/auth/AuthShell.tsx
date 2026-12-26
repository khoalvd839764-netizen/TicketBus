import React from "react";

export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="tb-auth-layout">
      <div className="tb-auth-brand">
        <img src="/assets/logo-chinh-512.png" alt="" />
        <div className="tb-auth-name">TicketBus</div>
        <p>Quản trị xe buýt TP.HCM</p>
      </div>
      <main className="tb-auth-panel" id="main-content">
        <div className="tb-auth-card">{children}</div>
      </main>
    </div>
  );
}

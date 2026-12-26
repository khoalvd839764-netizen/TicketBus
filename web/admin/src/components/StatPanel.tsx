import React from "react";

export interface Stat {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  accent?: boolean;
  /** Số chính, cỡ lớn hơn. */
  main?: boolean;
}

/** Tấm xanh đậm viền vàng có trống đồng bên phải. */
export function StatPanel({ stats, className = "" }: { stats: Stat[]; className?: string }) {
  return (
    <div className={`tb-glass tb-stats tb-stats--panel ${className}`}>
      <img src="/assets/trong-dong-chim-xanh.png" alt="" />
      {stats.map((s) => (
        <dl key={s.label} className={s.main ? "tb-stat tb-stat--main" : "tb-stat"}>
          <dt>{s.label}</dt>
          <dd className={s.accent ? "tb-stat--accent" : undefined}>{s.value}</dd>
          {s.sub ? <dd className="tb-stat-sub">{s.sub}</dd> : null}
        </dl>
      ))}
    </div>
  );
}

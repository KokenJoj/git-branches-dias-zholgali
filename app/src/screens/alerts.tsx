import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { Card, EmptyState, Pill, ScreenHeader } from "../components/ui";
import { alertRank, alertRoute } from "../lib/automation";
import { describeAlert, formatWhen } from "../lib/format";
import { useSession } from "../store/useStore";

const filters = ["All", "Active", "Resolved"] as const;

export function AlertsScreen() {
  const { user, greenhouse } = useSession();
  const navigate = useNavigate();
  const [filter, setFilter] = useState<(typeof filters)[number]>("All");
  if (!user) return <Navigate to="/signin" replace />;
  if (!greenhouse) {
    return (
      <div className="px-5 pt-4">
        <ScreenHeader eyebrow="Log" title="Alerts" back />
        <EmptyState title="No greenhouse yet" body="Alerts appear after a greenhouse is paired." />
      </div>
    );
  }
  const items = greenhouse.alerts
    .filter((alert) => {
      if (filter === "Active") return alert.status === "active";
      if (filter === "Resolved") return alert.status === "resolved";
      return true;
    })
    .sort((a, b) => {
      if (a.status !== b.status) return a.status === "active" ? -1 : 1;
      if (a.status === "active") return alertRank[a.kind] - alertRank[b.kind];
      return (b.resolvedAt ?? b.at) - (a.resolvedAt ?? a.at);
    });
  const activeCount = greenhouse.alerts.filter((alert) => alert.status === "active").length;
  return (
    <div className="px-5 pt-2 pb-8">
      <ScreenHeader eyebrow={`${greenhouse.name} · ${activeCount} active`} title="Alerts" back />
      <div className="mt-2 flex gap-2">
        {filters.map((item) => (
          <Pill key={item} active={filter === item} onClick={() => setFilter(item)}>{item}</Pill>
        ))}
      </div>
      {!greenhouse.notifications ? (
        <button type="button" onClick={() => navigate("/settings")} className="mt-3 block text-left text-[13px] font-semibold text-forest">
          Turn on phone notifications in Settings →
        </button>
      ) : null}
      <div className="mt-4 grid gap-3">
        {items.length === 0 ? (
          <EmptyState title="All calm" body="When a reading leaves its range, or Automatic switches a device, it shows up here." />
        ) : items.map((alert) => {
          const copy = describeAlert(alert, greenhouse.unit);
          const active = alert.status === "active";
          return (
            <Card key={alert.id} onClick={() => navigate(alertRoute(alert))} className={active ? "border-terracotta/30" : ""}>
              <div className="flex items-start justify-between gap-3">
                <p className={`text-[15px] font-semibold ${active ? "text-terracotta" : ""}`}>{copy.title}</p>
                <Pill tone={active ? "alert" : "ok"}>{active ? "Active" : "Resolved"}</Pill>
              </div>
              <p className="mt-1 text-[13px] leading-[18px] text-muted">{copy.detail}</p>
              <p className="mt-2 text-[11px] font-semibold tracking-[0.08em] text-muted uppercase">
                {active ? `Since ${formatWhen(alert.at)}` : `Started ${formatWhen(alert.at)} · ended ${formatWhen(alert.resolvedAt ?? alert.at)}`}
              </p>
              <p className="mt-2 text-[12px] font-semibold text-forest">{alert.kind === "irrigation" || alert.kind === "ventilation" ? "Open controls →" : alert.kind === "system" ? "Open home →" : "Open the chart →"}</p>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

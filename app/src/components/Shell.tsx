import { useEffect } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { Network } from "@capacitor/network";
import { Banner, IconBell, IconControls, IconGear, IconHistory, IconHome, IconLeaf, PhoneFrame } from "./ui";
import { alertRoute } from "../lib/automation";
import { describeAlert, formatSynced } from "../lib/format";
import { onNotificationTap, useSession, useStore } from "../store/useStore";

const tabs = [
  { to: "/home", label: "Home", icon: IconHome },
  { to: "/controls", label: "Controls", icon: IconControls },
  { to: "/history", label: "History", icon: IconHistory },
  { to: "/plants", label: "Plants", icon: IconLeaf },
];

/** M8 banner on every screen: offline with the last sync time, then a short "back online" note. */
function ConnectionBanner() {
  const { online, lastSyncedAt } = useSession();
  const reconnectedAt = useStore((state) => state.reconnectedAt);
  const now = useStore((state) => state.now);
  const setOnline = useStore((state) => state.setOnline);

  if (!online) {
    return (
      <div className="px-5 pt-3">
        <Banner
          tone="offline"
          title="No internet connection"
          action={
            <button
              type="button"
              className="text-[13px] font-semibold text-forest"
              onClick={() => {
                void Network.getStatus()
                  .then((status) => setOnline(status.connected))
                  .catch(() => setOnline(navigator.onLine));
              }}
            >
              Check again
            </button>
          }
        >
          Showing data from {lastSyncedAt ? formatSynced(lastSyncedAt) : "the last sync"}. Controls are paused; the app reconnects by itself.
        </Banner>
      </div>
    );
  }
  if (reconnectedAt && Math.max(now, Date.now()) - reconnectedAt < 6000) {
    return (
      <div className="px-5 pt-3">
        <div className="rounded-[20px] border border-ok/20 bg-ok/10 px-4 py-3 text-[14px] font-semibold text-ok" role="status">
          Back online · live data again
        </div>
      </div>
    );
  }
  return null;
}

/** M5: a new alert pops up on whatever screen is open; tapping opens the right screen. */
function AlertToast() {
  const toast = useStore((state) => state.toast);
  const dismiss = useStore((state) => state.dismissToast);
  const { greenhouse } = useSession();
  const navigate = useNavigate();
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(dismiss, 8000);
    return () => window.clearTimeout(timer);
  }, [toast, dismiss]);
  if (!toast || !greenhouse) return null;
  const copy = describeAlert(toast, greenhouse.unit);
  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-30 px-4 pt-[max(12px,env(safe-area-inset-top))]">
      <button
        type="button"
        onClick={() => {
          dismiss();
          navigate(alertRoute(toast));
        }}
        className="pointer-events-auto flex w-full items-start gap-3 rounded-[20px] border border-terracotta/30 bg-card px-4 py-3 text-left shadow-[0_8px_24px_rgba(24,24,27,0.12)]"
      >
        <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-terracotta/10 text-terracotta">
          <IconBell />
        </span>
        <span className="min-w-0">
          <span className="block text-[14px] font-semibold text-terracotta">{copy.title}</span>
          <span className="block text-[12px] leading-4 text-muted">{copy.detail}</span>
        </span>
      </button>
    </div>
  );
}

export function AppShell() {
  const navigate = useNavigate();
  const { loaded } = useSession();
  useEffect(() => onNotificationTap((route) => navigate(route)), [navigate]);

  return (
    <PhoneFrame>
      <div className="relative flex min-h-0 flex-1 flex-col">
        <AlertToast />
        <ConnectionBanner />
        <main className="min-h-0 flex-1 overflow-y-auto">
          {loaded ? (
            <Outlet />
          ) : (
            <div className="grid h-full place-items-center px-5">
              <p className="text-[13px] font-semibold text-muted">Loading your greenhouse…</p>
            </div>
          )}
        </main>
      </div>
      <nav className="shrink-0 border-t border-hairline bg-card px-2 pt-2 pb-[max(8px,env(safe-area-inset-bottom))]">
        <div className="grid grid-cols-4">
          {tabs.map((tab) => (
            <NavLink key={tab.to} to={tab.to} className={({ isActive }) => `flex flex-col items-center gap-1 py-1 text-[11px] font-semibold ${isActive ? "text-forest" : "text-muted"}`}>
              {({ isActive }) => (
                <>
                  <span className={`grid h-8 place-items-center rounded-full px-3 ${isActive ? "bg-mint" : ""}`}>
                    <tab.icon />
                  </span>
                  {tab.label}
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>
    </PhoneFrame>
  );
}

export function HeaderActions() {
  const navigate = useNavigate();
  const { greenhouse } = useSession();
  const active = greenhouse?.alerts.filter((alert) => alert.status === "active").length ?? 0;
  return (
    <div className="flex gap-2">
      <button type="button" aria-label={`Alerts, ${active} active`} onClick={() => navigate("/alerts")} className="relative grid h-10 w-10 place-items-center rounded-full border border-hairline bg-card">
        <IconBell />
        {active > 0 ? (
          <span className="absolute -top-1 -right-1 grid h-5 min-w-5 place-items-center rounded-full bg-terracotta px-1 text-[10px] font-bold text-white">{active}</span>
        ) : null}
      </button>
      <button type="button" aria-label="Settings" onClick={() => navigate("/settings")} className="grid h-10 w-10 place-items-center rounded-full border border-hairline bg-card">
        <IconGear />
      </button>
    </div>
  );
}

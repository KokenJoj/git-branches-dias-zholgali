import { useEffect, useRef, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { Card, EmptyState, IconDrop, IconSun, IconWind, ScreenHeader, Segmented, Toggle } from "../components/ui";
import { formatClock, formatPercent, formatTemp, fromDisplayTemp, toDisplayTemp } from "../lib/format";
import { VENT_HYSTERESIS_C } from "../lib/thresholds";
import type { DeviceKey, Mode, Thresholds } from "../types";
import { ServiceError } from "../services";
import { useSession, useStore } from "../store/useStore";

const devices: { key: DeviceKey; label: string; body: string; icon: typeof IconDrop }[] = [
  { key: "irrigation", label: "Irrigation", body: "Beds and drip lines", icon: IconDrop },
  { key: "ventilation", label: "Ventilation", body: "Roof vents and the door", icon: IconWind },
  { key: "lighting", label: "Lighting", body: "Grow lamps", icon: IconSun },
];

type SaveStatus = { state: "saving" } | { state: "saved"; at: number } | { state: "error"; message: string };

function errorText(error: unknown) {
  return error instanceof ServiceError || error instanceof Error ? error.message : "Could not save. Try again.";
}

/** Shows "Saving…", then "Saved" once Firestore confirms the write (M3 confirmation). */
function useSaveStatus() {
  const [status, setStatus] = useState<Record<string, SaveStatus>>({});
  const timers = useRef<Record<string, number>>({});
  useEffect(() => () => Object.values(timers.current).forEach((timer) => window.clearTimeout(timer)), []);
  async function run(key: string, action: () => Promise<void>) {
    window.clearTimeout(timers.current[key]);
    setStatus((current) => ({ ...current, [key]: { state: "saving" } }));
    try {
      await action();
      setStatus((current) => ({ ...current, [key]: { state: "saved", at: Date.now() } }));
      timers.current[key] = window.setTimeout(() => setStatus((current) => {
        const next = { ...current };
        delete next[key];
        return next;
      }), 4000);
    } catch (error) {
      setStatus((current) => ({ ...current, [key]: { state: "error", message: errorText(error) } }));
    }
  }
  return { status, run };
}

function StatusLine({ status }: { status?: SaveStatus }) {
  if (!status) return null;
  if (status.state === "saving") return <span className="block text-[12px] font-semibold text-muted">Saving…</span>;
  if (status.state === "saved") return <span className="block text-[12px] font-semibold text-ok">✓ Saved to the greenhouse · {formatClock(status.at)}</span>;
  return <span className="block text-[12px] font-semibold text-terracotta">{status.message}</span>;
}

export function Controls() {
  const { user, greenhouse, online } = useSession();
  const setMode = useStore((state) => state.setMode);
  const setDevice = useStore((state) => state.setDevice);
  const navigate = useNavigate();
  const { status, run } = useSaveStatus();
  if (!user) return <Navigate to="/signin" replace />;
  if (!greenhouse) {
    return (
      <div className="px-5 pt-4">
        <ScreenHeader eyebrow="Devices" title="Controls" />
        <EmptyState title="No greenhouse yet" body="Pair a controller before changing irrigation, vents, or lights." />
      </div>
    );
  }
  const unit = greenhouse.unit;
  const t = greenhouse.thresholds;
  const auto = greenhouse.mode === "auto";
  return (
    <div className="px-5 pt-2 pb-8">
      <ScreenHeader eyebrow={greenhouse.name} title="Controls" />
      <Segmented
        value={greenhouse.mode}
        disabled={!online}
        options={[{ id: "manual", label: "Manual" }, { id: "auto", label: "Automatic" }]}
        onChange={(mode: Mode) => run("mode", () => setMode(mode))}
      />
      <div className="mt-1 min-h-4"><StatusLine status={status.mode} /></div>
      <Card className="mt-2 bg-mint/60">
        {auto ? (
          <p className="text-[13px] leading-[18px] text-ink">
            <span className="font-semibold">Automatic is on.</span> Water starts below {t.minSoil}% soil and stops at {t.maxSoil}% to save water.
            Vents open above {formatTemp(t.maxTempC, unit, 0)} and close at {formatTemp(t.maxTempC - VENT_HYSTERESIS_C, unit, 0)}.
          </p>
        ) : (
          <p className="text-[13px] leading-[18px] text-ink">
            <span className="font-semibold">Manual:</span> each device stays where you set it. Alerts still warn you when a reading crosses a limit.
          </p>
        )}
      </Card>
      <div className="mt-3 grid gap-3">
        {devices.map((device) => {
          const on = greenhouse.devices[device.key];
          const locked = auto && device.key !== "lighting";
          return (
            <Card key={device.key} className="flex items-center gap-3">
              <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-[12px] ${on ? "bg-forest text-white" : "bg-mint text-forest"}`}>
                <device.icon />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold">{device.label} · {on ? "On" : "Off"}</span>
                <span className="block text-[13px] text-muted">{locked ? "Controlled by Automatic" : device.body}</span>
                <StatusLine status={status[device.key]} />
              </span>
              <Toggle
                on={on}
                disabled={!online || locked || status[device.key]?.state === "saving"}
                label={device.label}
                onChange={(next) => run(device.key, () => setDevice(device.key, next))}
              />
            </Card>
          );
        })}
      </div>
      {!online ? (
        <p className="mt-3 text-[13px] font-medium text-terracotta">You are offline. Device controls are paused until the connection returns, so nothing is switched by mistake.</p>
      ) : auto ? (
        <p className="mt-3 text-[13px] text-muted">To switch irrigation or vents by hand, choose Manual first.</p>
      ) : null}
      <button type="button" onClick={() => navigate("/rules")} className="mt-4 text-[13px] font-semibold text-forest">Edit automatic rules →</button>
    </div>
  );
}

export function RulesScreen() {
  const { user, greenhouse, online } = useSession();
  const setThresholds = useStore((state) => state.setThresholds);
  const { status, run } = useSaveStatus();
  if (!user) return <Navigate to="/signin" replace />;
  if (!greenhouse) return <Navigate to="/home" replace />;
  const t = greenhouse.thresholds;
  const unit = greenhouse.unit;
  const unitLabel = unit === "F" ? "°F" : "°C";
  const save = (key: string, next: Thresholds) => run(key, () => setThresholds(next));
  const displayMax = Math.round(toDisplayTemp(t.maxTempC, unit));
  return (
    <div className="px-5 pt-2 pb-8">
      <ScreenHeader eyebrow="Automatic" title="Rules" back />
      <Card className="mt-3">
        <p className="text-[15px] font-semibold">Irrigation</p>
        <p className="mt-1 text-[13px] leading-[18px] text-muted">
          Starts when soil drops below {formatPercent(t.minSoil)} and stops at {formatPercent(t.maxSoil)}, so beds are never flooded.
        </p>
        <Stepper label="Start watering below" value={t.minSoil} suffix="%" min={0} max={t.maxSoil - 1} disabled={!online} onChange={(value) => save("minSoil", { ...t, minSoil: value })} />
        <StatusLine status={status.minSoil} />
        <Stepper label="Stop watering at" value={t.maxSoil} suffix="%" min={t.minSoil + 1} max={100} disabled={!online} onChange={(value) => save("maxSoil", { ...t, maxSoil: value })} />
        <StatusLine status={status.maxSoil} />
      </Card>
      <Card className="mt-3">
        <p className="text-[15px] font-semibold">Ventilation</p>
        <p className="mt-1 text-[13px] leading-[18px] text-muted">
          Opens above {formatTemp(t.maxTempC, unit, 0)} and closes again at {formatTemp(t.maxTempC - VENT_HYSTERESIS_C, unit, 0)}.
        </p>
        <Stepper
          label="Open vents above"
          value={displayMax}
          suffix={unitLabel}
          min={Math.ceil(toDisplayTemp(t.minTempC + VENT_HYSTERESIS_C + 1, unit))}
          max={unit === "F" ? 140 : 60}
          disabled={!online}
          onChange={(value) => save("maxTempC", { ...t, maxTempC: fromDisplayTemp(value, unit) })}
        />
        <StatusLine status={status.maxTempC} />
      </Card>
      <p className="mt-3 text-[13px] leading-[18px] text-muted">Lighting stays on the switch you set. These are the same limits as in Settings, where you can also set humidity, light and the watering schedule.</p>
    </div>
  );
}

function Stepper({ label, value, suffix, onChange, disabled, min, max }: { label: string; value: number; suffix: string; onChange: (value: number) => void; disabled?: boolean; min: number; max: number }) {
  return (
    <div className="mt-4">
      <p className="text-[11px] font-semibold tracking-[0.08em] text-muted uppercase">{label}</p>
      <div className="mt-2 flex items-center gap-3">
        <button type="button" disabled={disabled || value <= min} onClick={() => onChange(value - 1)} className="grid h-12 w-12 place-items-center rounded-[12px] border border-hairline bg-card text-[20px] disabled:opacity-40" aria-label={`Decrease ${label}`}>–</button>
        <p className="tabular flex-1 text-center text-[28px] leading-8 font-medium">{value}{suffix}</p>
        <button type="button" disabled={disabled || value >= max} onClick={() => onChange(value + 1)} className="grid h-12 w-12 place-items-center rounded-[12px] border border-hairline bg-card text-[20px] disabled:opacity-40" aria-label={`Increase ${label}`}>+</button>
      </div>
    </div>
  );
}

import { useEffect, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { Banner, Button, Card, Field, ScreenHeader, Segmented, Toggle } from "../components/ui";
import { formatClock, formatTemp, nextWatering } from "../lib/format";
import {
  SCHEDULE_WATERING_MINUTES,
  thresholdsToDraft,
  validateSchedule,
  validateThresholdDraft,
  VENT_HYSTERESIS_C,
  type ThresholdDraft,
  type ThresholdErrors,
} from "../lib/thresholds";
import type { Schedule, Unit } from "../types";
import { ServiceError } from "../services";
import { enableNotifications, useSession, useStore } from "../store/useStore";

const dayLabels = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function convertTempText(text: string, from: Unit, to: Unit) {
  const value = Number(text.replace(",", "."));
  if (text.trim() === "" || !Number.isFinite(value) || from === to) return text;
  const converted = to === "F" ? (value * 9) / 5 + 32 : ((value - 32) * 5) / 9;
  return String(Math.round(converted));
}

export function SettingsScreen() {
  const { user, greenhouse, online } = useSession();
  const thresholdsRepaired = useStore((state) => state.thresholdsRepaired);
  const saveSettings = useStore((state) => state.saveSettings);
  const setNotifications = useStore((state) => state.setNotifications);
  const signOut = useStore((state) => state.signOut);
  const unpair = useStore((state) => state.unpair);
  const navigate = useNavigate();

  const [unit, setUnit] = useState<Unit>(greenhouse?.unit ?? "C");
  const [draft, setDraft] = useState<ThresholdDraft | null>(greenhouse ? thresholdsToDraft(greenhouse.thresholds, greenhouse.unit) : null);
  const [schedule, setSchedule] = useState<Schedule | null>(greenhouse?.schedule ?? null);
  const [errors, setErrors] = useState<ThresholdErrors>({});
  const [scheduleError, setScheduleError] = useState("");
  const [status, setStatus] = useState<{ state: "idle" | "saving" | "saved" | "error"; message?: string; at?: number }>({ state: "idle" });
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removeError, setRemoveError] = useState("");
  const [notifyError, setNotifyError] = useState("");

  // Fill the form once the greenhouse arrives (e.g. opening Settings right after start).
  useEffect(() => {
    if (greenhouse && !draft) {
      setDraft(thresholdsToDraft(greenhouse.thresholds, greenhouse.unit));
      setSchedule(greenhouse.schedule);
      setUnit(greenhouse.unit);
    }
  }, [greenhouse, draft]);

  if (!user) return <Navigate to="/signin" replace />;

  async function logout() {
    await signOut();
    navigate("/");
  }

  function edit(key: keyof ThresholdDraft, value: string) {
    setDraft((current) => (current ? { ...current, [key]: value } : current));
    setErrors((current) => ({ ...current, [key]: undefined }));
    setStatus({ state: "idle" });
  }

  function changeUnit(next: Unit) {
    setDraft((current) =>
      current ? { ...current, minTemp: convertTempText(current.minTemp, unit, next), maxTemp: convertTempText(current.maxTemp, unit, next) } : current,
    );
    setUnit(next);
    setStatus({ state: "idle" });
  }

  async function save() {
    if (!draft || !schedule) return;
    const result = validateThresholdDraft(draft, unit);
    const scheduleProblem = validateSchedule(schedule);
    setErrors(result.errors);
    setScheduleError(scheduleProblem ?? "");
    if (!result.thresholds || scheduleProblem) {
      setStatus({ state: "error", message: "Nothing was saved. Fix the fields marked in red." });
      return;
    }
    setStatus({ state: "saving" });
    try {
      await saveSettings({ thresholds: result.thresholds, schedule, unit });
      setDraft(thresholdsToDraft(result.thresholds, unit));
      setStatus({ state: "saved", at: Date.now() });
    } catch (error) {
      setStatus({ state: "error", message: error instanceof ServiceError || error instanceof Error ? error.message : "Could not save settings." });
    }
  }

  const degrees = unit === "F" ? "°F" : "°C";

  return (
    <div className="px-5 pt-2 pb-10">
      <ScreenHeader eyebrow="GreenWeekend" title="Settings" back />
      {!greenhouse || !draft || !schedule ? (
        <p className="mt-3 text-[13px] text-muted">Pair a greenhouse to edit limits and the watering schedule.</p>
      ) : (
        <>
          {thresholdsRepaired ? (
            <div className="mt-3">
              <Banner tone="alert" title="Saved limits were not valid">
                The database had a limit outside the allowed range, so the app uses safe defaults. Press Save settings to store valid limits.
              </Banner>
            </div>
          ) : null}
          <Card className="mt-3">
            <p className="text-[15px] font-semibold">Soil and watering</p>
            <p className="mt-1 text-[13px] leading-[18px] text-muted">Automatic waters below the first value and stops at the second, so no water is wasted. Use 0–100%.</p>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <Field label="Start below, %" inputMode="decimal" value={draft.minSoil} onChange={(event) => edit("minSoil", event.target.value)} error={errors.minSoil} />
              <Field label="Stop at, %" inputMode="decimal" value={draft.maxSoil} onChange={(event) => edit("maxSoil", event.target.value)} error={errors.maxSoil} />
            </div>
          </Card>
          <Card className="mt-3">
            <p className="text-[15px] font-semibold">Air temperature</p>
            <p className="mt-1 text-[13px] leading-[18px] text-muted">
              Alerts outside this range. Vents open above the maximum and close {unit === "F" ? "7 °F" : `${VENT_HYSTERESIS_C} °C`} below it.
            </p>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <Field label={`Minimum, ${degrees}`} inputMode="decimal" value={draft.minTemp} onChange={(event) => edit("minTemp", event.target.value)} error={errors.minTemp} />
              <Field label={`Maximum, ${degrees}`} inputMode="decimal" value={draft.maxTemp} onChange={(event) => edit("maxTemp", event.target.value)} error={errors.maxTemp} />
            </div>
          </Card>
          <Card className="mt-3">
            <p className="text-[15px] font-semibold">Air humidity and light</p>
            <p className="mt-1 text-[13px] leading-[18px] text-muted">Alerts only. The light alert works in daytime (8:00–19:00) while the lamps are off.</p>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <Field label="Humidity min, %" inputMode="decimal" value={draft.minHumidity} onChange={(event) => edit("minHumidity", event.target.value)} error={errors.minHumidity} />
              <Field label="Humidity max, %" inputMode="decimal" value={draft.maxHumidity} onChange={(event) => edit("maxHumidity", event.target.value)} error={errors.maxHumidity} />
            </div>
            <div className="mt-3">
              <Field label="Light min, klx" inputMode="decimal" value={draft.minLightKlx} onChange={(event) => edit("minLightKlx", event.target.value)} error={errors.minLightKlx} />
            </div>
          </Card>
          <Card className="mt-3">
            <p className="text-[15px] font-semibold">Watering schedule</p>
            <p className="mt-1 text-[13px] leading-[18px] text-muted">
              In Automatic, waters for {SCHEDULE_WATERING_MINUTES} min at this time, but skips it when soil is already at the stop level.
            </p>
            <p className="mt-2 text-[13px] font-semibold text-forest">Next watering · {nextWatering(schedule.days, schedule.time)}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {dayLabels.map((label, index) => {
                const on = schedule.days.includes(index);
                return (
                  <button
                    key={label}
                    type="button"
                    aria-pressed={on}
                    onClick={() => {
                      setSchedule({ ...schedule, days: on ? schedule.days.filter((day) => day !== index) : [...schedule.days, index] });
                      setStatus({ state: "idle" });
                    }}
                    className={`h-10 min-w-10 rounded-full px-3 text-[12px] font-semibold ${on ? "bg-forest text-white" : "bg-mint text-forest"}`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            <label className="mt-3 grid gap-2">
              <span className="text-[11px] font-semibold tracking-[0.08em] text-muted uppercase">Time</span>
              <input
                className="h-12 rounded-[12px] border border-hairline bg-card px-3 text-[16px]"
                type="time"
                value={schedule.time}
                onChange={(event) => {
                  setSchedule({ ...schedule, time: event.target.value });
                  setScheduleError("");
                  setStatus({ state: "idle" });
                }}
              />
              {scheduleError ? <span className="text-[13px] font-medium text-terracotta">{scheduleError}</span> : null}
            </label>
          </Card>
          <Card className="mt-3">
            <p className="text-[15px] font-semibold">Units</p>
            <p className="mt-1 mb-3 text-[13px] text-muted">Temperature across the app, including alerts and charts.</p>
            <Segmented value={unit} options={[{ id: "C", label: "°C" }, { id: "F", label: "°F" }]} onChange={changeUnit} />
            <p className="mt-3 text-[13px] text-muted">Air is {formatTemp(greenhouse.metrics.airTempC, unit)} right now.</p>
          </Card>
          <div className="mt-4">
            <Button onClick={save} disabled={!online || status.state === "saving"}>
              {status.state === "saving" ? "Saving…" : "Save settings"}
            </Button>
            {!online ? <p className="mt-2 text-[13px] font-medium text-terracotta">You are offline. Settings can be saved when the connection returns.</p> : null}
            {status.state === "saved" ? (
              <p className="mt-2 text-[13px] font-semibold text-ok">✓ Saved at {formatClock(status.at ?? Date.now())}. Automatic uses the new limits now.</p>
            ) : null}
            {status.state === "error" ? <p className="mt-2 text-[13px] font-semibold text-terracotta">{status.message}</p> : null}
          </div>
          <Card className="mt-4 flex items-center justify-between gap-3">
            <div>
              <p className="text-[15px] font-semibold">Phone notifications</p>
              <p className="mt-1 text-[13px] leading-[18px] text-muted">A notice when a new alert starts, even if you are on another screen.</p>
              {notifyError ? <p className="mt-1 text-[13px] font-medium text-terracotta">{notifyError}</p> : null}
            </div>
            <Toggle
              on={greenhouse.notifications}
              label="Phone notifications"
              onChange={async (next) => {
                setNotifyError("");
                if (next) {
                  const granted = await enableNotifications();
                  if (!granted) setNotifyError("Allow notifications for GreenWeekend in the phone settings.");
                  await setNotifications(granted).catch(() => undefined);
                  return;
                }
                await setNotifications(false).catch(() => undefined);
              }}
            />
          </Card>
          <div className="mt-3">
            <Button
              variant="danger"
              disabled={!online}
              onClick={async () => {
                if (!confirmRemove) {
                  setConfirmRemove(true);
                  return;
                }
                try {
                  await unpair();
                  navigate("/home");
                } catch (error) {
                  setRemoveError(error instanceof Error ? error.message : "Could not remove the greenhouse.");
                }
              }}
            >
              {confirmRemove ? "Tap again to delete greenhouse data" : "Remove greenhouse"}
            </Button>
            {removeError ? <p className="mt-2 text-[13px] font-medium text-terracotta">{removeError}</p> : null}
          </div>
        </>
      )}
      <Card className="mt-4">
        <p className="text-[11px] font-semibold tracking-[0.08em] text-muted uppercase">Signed in</p>
        <p className="mt-1 text-[15px] font-semibold">{user.name}</p>
        <p className="text-[13px] text-muted">{user.email}</p>
      </Card>
      <div className="mt-3">
        <Button variant="danger" onClick={logout}>Logout</Button>
      </div>
    </div>
  );
}

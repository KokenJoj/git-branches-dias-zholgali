import type { AlertItem, AlertKind, Devices, Greenhouse, MetricKey, Schedule } from "../types";
import { SCHEDULE_WATERING_MINUTES, VENT_HYSTERESIS_C } from "./thresholds";

/**
 * GreenWeekend automation (M4) and alerts (M5).
 *
 * Everything here is a pure function of the greenhouse document, so the same
 * code runs for every Firestore snapshot (including edits made by hand in the
 * Firebase console), for every settings change, and on a 30 s timer for the
 * watering schedule. The store writes back only the fields that changed.
 */

export type DevicePatch = Partial<Devices>;

/** True while a scheduled watering window is open (scheduled day, within N minutes after the time). */
export function inScheduleWindow(schedule: Schedule, now: number, minutes = SCHEDULE_WATERING_MINUTES) {
  const [hh, mm] = schedule.time.split(":").map(Number);
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return false;
  const start = new Date(now);
  start.setHours(hh, mm, 0, 0);
  if (!schedule.days.includes(start.getDay())) return false;
  const from = start.getTime();
  return now >= from && now < from + minutes * 60_000;
}

/**
 * Rules for automatic mode. Returns only the devices that must change.
 *
 * Irrigation: on below minSoil; off once soil reaches maxSoil (water saving);
 *   during a scheduled window it also waters, but only while soil is under maxSoil.
 * Ventilation: open above maxTempC; close at maxTempC - 4 °C.
 * Lighting is never touched by automation.
 * In manual mode nothing changes.
 */
export function evaluateRules(g: Greenhouse, now = Date.now()): DevicePatch {
  if (g.mode !== "auto") return {};
  const { metrics, thresholds, devices } = g;
  const patch: DevicePatch = {};

  let irrigation = devices.irrigation;
  if (metrics.soilMoisture < thresholds.minSoil) irrigation = true;
  else if (metrics.soilMoisture >= thresholds.maxSoil) irrigation = false;
  else if (inScheduleWindow(g.schedule, now)) irrigation = true;
  if (irrigation !== devices.irrigation) patch.irrigation = irrigation;

  let ventilation = devices.ventilation;
  if (metrics.airTempC > thresholds.maxTempC) ventilation = true;
  else if (metrics.airTempC <= thresholds.maxTempC - VENT_HYSTERESIS_C) ventilation = false;
  if (ventilation !== devices.ventilation) patch.ventilation = ventilation;

  return patch;
}

interface Condition {
  key: string;
  kind: AlertKind;
  metric?: MetricKey;
  active: boolean;
  value?: number;
  limit?: number;
}

function isDaytime(now: number) {
  const hour = new Date(now).getHours();
  return hour >= 8 && hour < 19;
}

/** Every out-of-range rule, one per alert key. */
export function alertConditions(g: Greenhouse, now = Date.now()): Condition[] {
  const { metrics: m, thresholds: t, devices, mode } = g;
  return [
    { key: "heat", kind: "heat", metric: "temp", active: m.airTempC > t.maxTempC, value: m.airTempC, limit: t.maxTempC },
    { key: "cold", kind: "cold", metric: "temp", active: m.airTempC < t.minTempC, value: m.airTempC, limit: t.minTempC },
    { key: "dry", kind: "dry", metric: "soil", active: m.soilMoisture < t.minSoil, value: m.soilMoisture, limit: t.minSoil },
    { key: "wet", kind: "wet", metric: "soil", active: m.soilMoisture > 95, value: m.soilMoisture, limit: 95 },
    { key: "humid", kind: "humid", metric: "humidity", active: m.humidity > t.maxHumidity, value: m.humidity, limit: t.maxHumidity },
    { key: "dryAir", kind: "dryAir", metric: "humidity", active: m.humidity < t.minHumidity, value: m.humidity, limit: t.minHumidity },
    {
      key: "dark",
      kind: "dark",
      metric: "light",
      active: isDaytime(now) && !devices.lighting && m.lightKlx < t.minLightKlx,
      value: m.lightKlx,
      limit: t.minLightKlx,
    },
    { key: "bright", kind: "bright", metric: "light", active: m.lightKlx > 100, value: m.lightKlx, limit: 100 },
    // Automation notices: tell the user the app acted on its own.
    { key: "irrigation", kind: "irrigation", active: mode === "auto" && devices.irrigation, value: m.soilMoisture, limit: t.minSoil },
    { key: "ventilation", kind: "ventilation", active: mode === "auto" && devices.ventilation, value: m.airTempC, limit: t.maxTempC },
  ];
}

const MAX_RESOLVED = 30;

/**
 * Opens one alert per broken rule (no duplicates while it is active) and
 * resolves it once the value is back in range. Returns the same array object
 * when nothing changed, so callers can skip the database write.
 */
export function syncAlerts(g: Greenhouse, now = Date.now()): AlertItem[] {
  let changed = false;
  let list = g.alerts.slice();
  for (const condition of alertConditions(g, now)) {
    const index = list.findIndex((alert) => alert.key === condition.key && alert.status === "active");
    if (condition.active && index === -1) {
      list = [
        {
          id: `${condition.key}-${now}`,
          key: condition.key,
          kind: condition.kind,
          status: "active",
          at: now,
          ...(condition.metric ? { metric: condition.metric } : {}),
          ...(condition.value !== undefined ? { value: condition.value } : {}),
          ...(condition.limit !== undefined ? { limit: condition.limit } : {}),
        },
        ...list,
      ];
      changed = true;
    } else if (!condition.active && index !== -1) {
      list[index] = { ...list[index], status: "resolved", resolvedAt: now };
      changed = true;
    }
  }
  if (!changed) return g.alerts;
  const active = list.filter((alert) => alert.status === "active");
  const resolved = list
    .filter((alert) => alert.status === "resolved")
    .sort((a, b) => (b.resolvedAt ?? b.at) - (a.resolvedAt ?? a.at))
    .slice(0, MAX_RESOLVED);
  return [...active, ...resolved];
}

export interface EngineResult {
  devices: DevicePatch;
  alerts: AlertItem[] | null;
  greenhouse: Greenhouse;
}

/** Runs rules, then alerts on the result. `alerts` is null when unchanged. */
export function runEngine(g: Greenhouse, now = Date.now()): EngineResult {
  const devices = evaluateRules(g, now);
  const next: Greenhouse = Object.keys(devices).length ? { ...g, devices: { ...g.devices, ...devices } } : g;
  const alerts = syncAlerts(next, now);
  const alertsChanged = alerts !== next.alerts;
  return {
    devices,
    alerts: alertsChanged ? alerts : null,
    greenhouse: alertsChanged ? { ...next, alerts } : next,
  };
}

/** Where tapping an alert should take the user. */
export function alertRoute(alert: AlertItem) {
  if (alert.kind === "irrigation" || alert.kind === "ventilation") return "/controls";
  if (alert.kind === "system") return "/home";
  const metric: MetricKey | undefined =
    alert.metric ??
    (alert.kind === "heat" || alert.kind === "cold"
      ? "temp"
      : alert.kind === "dry" || alert.kind === "wet"
        ? "soil"
        : alert.kind === "humid" || alert.kind === "dryAir"
          ? "humidity"
          : "light");
  return `/sensor/${metric}`;
}

export const alertRank: Record<AlertKind, number> = {
  heat: 0,
  cold: 1,
  dry: 2,
  wet: 3,
  humid: 4,
  dryAir: 5,
  dark: 6,
  bright: 7,
  irrigation: 8,
  ventilation: 9,
  system: 10,
};

import type { AlertItem, AlertKind, Greenhouse, MetricKey, PhotoEntry, Reading } from "../types";
import { createGreenhouse, seedHistory } from "../lib/greenhouse";
import { sanitizeSchedule, sanitizeThresholds } from "../lib/thresholds";

/** Firestore documents are limited to 1 MiB; photos live inside the greenhouse document. */
export const MAX_PHOTOS = 6;
export const MAX_PHOTO_CHARS = 110_000;

/** Accepts numbers and numeric strings (the console makes it easy to save "20" as a string). */
function asNumber(value: unknown, fallback: number) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value.trim().replace(",", "."));
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function asBool(value: unknown, fallback: boolean) {
  if (typeof value === "boolean") return value;
  if (value === "true") return true;
  if (value === "false") return false;
  return fallback;
}

function asString(value: unknown, fallback: string) {
  return typeof value === "string" ? value : fallback;
}

/**
 * Test data for a new greenhouse: 7 days of hourly history (168 points) with
 * out-of-range values (a 45 °C spike and an 18 % dry spell) for alert demos.
 */
export function buildSeedGreenhouse(name: string, code: string, now = Date.now()): Greenhouse {
  const greenhouse = createGreenhouse(name, code, now);
  const history = seedHistory(now).map((point, index, list) => {
    if (index === Math.max(0, list.length - 20)) return { ...point, tempC: 45 };
    if (index === Math.max(0, list.length - 60)) return { ...point, soil: 18 };
    return point;
  });
  return {
    ...greenhouse,
    metrics: {
      airTempC: 24.5,
      humidity: 61,
      soilMoisture: 42,
      lightKlx: 16.2,
      updatedAt: now,
    },
    history,
  };
}

/** Full document for the first write (pairing). Later writes are field patches. */
export function greenhouseToFirestore(greenhouse: Greenhouse) {
  return {
    code: greenhouse.code,
    name: greenhouse.name,
    mode: greenhouse.mode,
    devices: greenhouse.devices,
    metrics: greenhouse.metrics,
    thresholds: greenhouse.thresholds,
    unit: greenhouse.unit,
    schedule: greenhouse.schedule,
    notifications: greenhouse.notifications,
    alerts: greenhouse.alerts,
    history: greenhouse.history,
    reminders: greenhouse.reminders,
    photos: photosToFirestore(greenhouse.photos),
    estimate: greenhouse.estimate,
    updatedAt: Date.now(),
  };
}

export function photosToFirestore(photos: PhotoEntry[]) {
  return photos.filter((photo) => photo.image.length <= MAX_PHOTO_CHARS).slice(0, MAX_PHOTOS);
}

const metricKeys: MetricKey[] = ["temp", "humidity", "soil", "light"];
const alertKinds: AlertKind[] = ["heat", "cold", "dry", "wet", "humid", "dryAir", "dark", "bright", "irrigation", "ventilation", "system"];

function toAlert(raw: unknown): AlertItem | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  const kind = alertKinds.includes(item.kind as AlertKind) ? (item.kind as AlertKind) : null;
  if (!kind) return null;
  const id = asString(item.id, `${kind}-${asNumber(item.at, 0)}`);
  const value = item.value ?? item.tempC ?? item.soil;
  const limit = item.limit ?? item.limitC ?? item.limitSoil;
  return {
    id,
    key: asString(item.key, id.split("-")[0] || kind),
    kind,
    status: item.status === "resolved" ? "resolved" : "active",
    at: asNumber(item.at, Date.now()),
    ...(item.resolvedAt !== undefined ? { resolvedAt: asNumber(item.resolvedAt, Date.now()) } : {}),
    ...(metricKeys.includes(item.metric as MetricKey) ? { metric: item.metric as MetricKey } : {}),
    ...(value !== undefined ? { value: asNumber(value, 0) } : {}),
    ...(limit !== undefined ? { limit: asNumber(limit, 0) } : {}),
  };
}

function toReading(raw: unknown): Reading | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  const t = asNumber(item.t, NaN);
  if (!Number.isFinite(t)) return null;
  return {
    t,
    tempC: asNumber(item.tempC, NaN),
    soil: asNumber(item.soil, NaN),
    humidity: asNumber(item.humidity, NaN),
    lightKlx: asNumber(item.lightKlx, NaN),
  };
}

export interface MappedGreenhouse {
  greenhouse: Greenhouse;
  /** True when thresholds in the database were invalid and defaults are used instead. */
  thresholdsRepaired: boolean;
}

export function firestoreToGreenhouse(raw: Record<string, unknown>, fallbackName = "Dacha greenhouse"): MappedGreenhouse {
  const base = createGreenhouse(fallbackName, "DW-12", Date.now());
  const metricsRaw = (raw.metrics ?? {}) as Record<string, unknown>;
  const devicesRaw = (raw.devices ?? {}) as Record<string, unknown>;
  const { thresholds, repaired } = sanitizeThresholds((raw.thresholds ?? {}) as Record<string, unknown>);
  const history = Array.isArray(raw.history)
    ? raw.history.map(toReading).filter((item): item is Reading => item !== null).sort((a, b) => a.t - b.t)
    : base.history;

  return {
    thresholdsRepaired: repaired,
    greenhouse: {
      code: asString(raw.code, base.code),
      name: asString(raw.name, base.name),
      mode: raw.mode === "manual" ? "manual" : "auto",
      devices: {
        irrigation: asBool(devicesRaw.irrigation, false),
        ventilation: asBool(devicesRaw.ventilation, false),
        lighting: asBool(devicesRaw.lighting, false),
      },
      metrics: {
        // A missing or non-numeric reading stays NaN and is shown as "—", never as a made-up value.
        airTempC: asNumber(metricsRaw.airTempC, NaN),
        humidity: asNumber(metricsRaw.humidity, NaN),
        soilMoisture: asNumber(metricsRaw.soilMoisture, NaN),
        lightKlx: asNumber(metricsRaw.lightKlx, NaN),
        updatedAt: asNumber(metricsRaw.updatedAt, 0),
      },
      thresholds,
      unit: raw.unit === "F" ? "F" : "C",
      schedule: sanitizeSchedule((raw.schedule ?? {}) as Record<string, unknown>),
      notifications: asBool(raw.notifications, false),
      alerts: Array.isArray(raw.alerts) ? raw.alerts.map(toAlert).filter((item): item is AlertItem => item !== null) : [],
      history,
      reminders: Array.isArray(raw.reminders) ? (raw.reminders as Greenhouse["reminders"]) : base.reminders,
      photos: Array.isArray(raw.photos)
        ? (raw.photos as PhotoEntry[]).filter((photo) => photo && typeof photo.image === "string" && photo.image.startsWith("data:image/"))
        : [],
      estimate: (raw.estimate as Greenhouse["estimate"]) ?? null,
    },
  };
}

import type { Schedule, Thresholds, Unit } from "../types";
import { fromDisplayTemp, round1 } from "./format";

/** Vents close this many °C under the upper temperature limit (Figma: open at 30 °C, close at 26 °C). */
export const VENT_HYSTERESIS_C = 4;
/** How long a scheduled watering runs, unless soil reaches the stop level first. */
export const SCHEDULE_WATERING_MINUTES = 15;

export const DEFAULT_THRESHOLDS: Thresholds = {
  minSoil: 30,
  maxSoil: 45,
  minTempC: 10,
  maxTempC: 30,
  minHumidity: 40,
  maxHumidity: 85,
  minLightKlx: 2,
};

export const DEFAULT_SCHEDULE: Schedule = { days: [5, 6, 0], time: "08:00" };

export const LIMITS = {
  percent: { min: 0, max: 100 },
  tempC: { min: -20, max: 60 },
  lightKlx: { min: 0, max: 150 },
} as const;

/** Values typed into the settings form, in the user's display unit. */
export interface ThresholdDraft {
  minSoil: string;
  maxSoil: string;
  minTemp: string;
  maxTemp: string;
  minHumidity: string;
  maxHumidity: string;
  minLightKlx: string;
}

export type ThresholdErrors = Partial<Record<keyof ThresholdDraft, string>>;

export class ThresholdError extends Error {
  errors: ThresholdErrors;
  constructor(errors: ThresholdErrors) {
    super(Object.values(errors)[0] ?? "Check the limits.");
    this.errors = errors;
  }
}

function parse(raw: string) {
  const text = raw.trim().replace(",", ".");
  if (text === "") return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

const tempLimitText = (unit: Unit) =>
  unit === "F" ? `-4…140 °F` : `${LIMITS.tempC.min}…${LIMITS.tempC.max} °C`;

/**
 * Checks the settings form and returns thresholds in °C, or the errors to show.
 * This is the single place that decides what a valid threshold is; the store
 * calls it again before every write, so no screen can save a bad value.
 */
export function validateThresholdDraft(draft: ThresholdDraft, unit: Unit): { thresholds?: Thresholds; errors: ThresholdErrors } {
  const errors: ThresholdErrors = {};
  const numbers: Partial<Record<keyof ThresholdDraft, number>> = {};

  for (const key of Object.keys(draft) as (keyof ThresholdDraft)[]) {
    const value = parse(draft[key]);
    if (value === null) {
      errors[key] = "Enter a number.";
      continue;
    }
    numbers[key] = value;
  }

  const percent = (key: "minSoil" | "maxSoil" | "minHumidity" | "maxHumidity", label: string) => {
    const value = numbers[key];
    if (value === undefined || errors[key]) return;
    if (value < 0) errors[key] = `${label} can't be negative. Use 0–100%.`;
    else if (value > 100) errors[key] = `${label} can't be above 100%.`;
  };
  percent("minSoil", "Soil moisture");
  percent("maxSoil", "Soil moisture");
  percent("minHumidity", "Humidity");
  percent("maxHumidity", "Humidity");

  for (const key of ["minTemp", "maxTemp"] as const) {
    const value = numbers[key];
    if (value === undefined || errors[key]) continue;
    const celsius = fromDisplayTemp(value, unit);
    if (celsius < LIMITS.tempC.min || celsius > LIMITS.tempC.max) {
      errors[key] = `A greenhouse limit must be between ${tempLimitText(unit)}.`;
    }
  }

  const light = numbers.minLightKlx;
  if (light !== undefined && !errors.minLightKlx) {
    if (light < LIMITS.lightKlx.min) errors.minLightKlx = "Light can't be negative.";
    else if (light > LIMITS.lightKlx.max) errors.minLightKlx = `Use 0–${LIMITS.lightKlx.max} klx.`;
  }

  const pair = (low: keyof ThresholdDraft, high: keyof ThresholdDraft, message: string) => {
    if (errors[low] || errors[high]) return;
    const a = numbers[low];
    const b = numbers[high];
    if (a !== undefined && b !== undefined && a >= b) errors[high] = message;
  };
  pair("minSoil", "maxSoil", "Stop watering must be higher than start watering.");
  pair("minTemp", "maxTemp", "The maximum must be higher than the minimum.");
  pair("minHumidity", "maxHumidity", "The maximum must be higher than the minimum.");

  if (!errors.maxTemp && !errors.minTemp && numbers.maxTemp !== undefined && numbers.minTemp !== undefined) {
    const maxC = fromDisplayTemp(numbers.maxTemp, unit);
    const minC = fromDisplayTemp(numbers.minTemp, unit);
    if (maxC - VENT_HYSTERESIS_C <= minC) {
      errors.maxTemp = `Leave at least ${unit === "F" ? "8 °F" : `${VENT_HYSTERESIS_C + 1} °C`} between the two temperature limits.`;
    }
  }

  if (Object.keys(errors).length) return { errors };

  return {
    errors,
    thresholds: {
      minSoil: Math.round(numbers.minSoil!),
      maxSoil: Math.round(numbers.maxSoil!),
      minTempC: round1(fromDisplayTemp(numbers.minTemp!, unit)),
      maxTempC: round1(fromDisplayTemp(numbers.maxTemp!, unit)),
      minHumidity: Math.round(numbers.minHumidity!),
      maxHumidity: Math.round(numbers.maxHumidity!),
      minLightKlx: round1(numbers.minLightKlx!),
    },
  };
}

/** Same rules for values that are already numbers (°C). Throws ThresholdError when invalid. */
export function assertValidThresholds(thresholds: Thresholds) {
  const result = validateThresholdDraft(
    {
      minSoil: String(thresholds.minSoil),
      maxSoil: String(thresholds.maxSoil),
      minTemp: String(thresholds.minTempC),
      maxTemp: String(thresholds.maxTempC),
      minHumidity: String(thresholds.minHumidity),
      maxHumidity: String(thresholds.maxHumidity),
      minLightKlx: String(thresholds.minLightKlx),
    },
    "C",
  );
  if (!result.thresholds) throw new ThresholdError(result.errors);
  return result.thresholds;
}

/** Repairs thresholds read from the database (e.g. edited by hand in the console). */
export function sanitizeThresholds(raw: Partial<Record<keyof Thresholds, unknown>>): { thresholds: Thresholds; repaired: boolean } {
  const pick = (key: keyof Thresholds) => {
    const value = raw[key];
    const number = typeof value === "string" ? Number(value) : value;
    return typeof number === "number" && Number.isFinite(number) ? number : DEFAULT_THRESHOLDS[key];
  };
  const candidate: Thresholds = {
    minSoil: pick("minSoil"),
    maxSoil: pick("maxSoil"),
    minTempC: pick("minTempC"),
    maxTempC: pick("maxTempC"),
    minHumidity: pick("minHumidity"),
    maxHumidity: pick("maxHumidity"),
    minLightKlx: pick("minLightKlx"),
  };
  try {
    return { thresholds: assertValidThresholds(candidate), repaired: false };
  } catch {
    return { thresholds: { ...DEFAULT_THRESHOLDS }, repaired: true };
  }
}

export function validateSchedule(schedule: Schedule): string | null {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(schedule.time)) return "Pick a time like 08:00.";
  if (schedule.days.some((day) => !Number.isInteger(day) || day < 0 || day > 6)) return "Pick days from the list.";
  return null;
}

export function sanitizeSchedule(raw: Record<string, unknown>): Schedule {
  const days = Array.isArray(raw.days)
    ? [...new Set(raw.days.map(Number).filter((day) => Number.isInteger(day) && day >= 0 && day <= 6))].sort()
    : DEFAULT_SCHEDULE.days;
  const time = typeof raw.time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(raw.time) ? raw.time : DEFAULT_SCHEDULE.time;
  return { days, time };
}

export function thresholdsToDraft(thresholds: Thresholds, unit: Unit): ThresholdDraft {
  const temp = (celsius: number) => String(Math.round(unit === "F" ? (celsius * 9) / 5 + 32 : celsius));
  return {
    minSoil: String(thresholds.minSoil),
    maxSoil: String(thresholds.maxSoil),
    minTemp: temp(thresholds.minTempC),
    maxTemp: temp(thresholds.maxTempC),
    minHumidity: String(thresholds.minHumidity),
    maxHumidity: String(thresholds.maxHumidity),
    minLightKlx: String(thresholds.minLightKlx),
  };
}

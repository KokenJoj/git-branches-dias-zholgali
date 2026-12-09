export type Unit = "C" | "F";
export type Mode = "manual" | "auto";
export type DeviceKey = "irrigation" | "ventilation" | "lighting";
export type CropId = "tomatoes" | "cucumbers" | "peppers" | "greens";
export type PhotoStatus = "ok" | "yellow" | "pests" | "other";
export type ReminderKind = "watering" | "planting" | "harvest";
export type MetricKey = "temp" | "humidity" | "soil" | "light";
export type AlertKind =
  | "heat"
  | "cold"
  | "dry"
  | "wet"
  | "humid"
  | "dryAir"
  | "dark"
  | "bright"
  | "irrigation"
  | "ventilation"
  | "system";

export interface UserRecord {
  id: string;
  name: string;
  email: string;
  password: string;
}

export interface Metrics {
  airTempC: number;
  humidity: number;
  soilMoisture: number;
  lightKlx: number;
  updatedAt: number;
}

export interface Devices {
  irrigation: boolean;
  ventilation: boolean;
  lighting: boolean;
}

/**
 * Limits the user sets in Settings. Temperatures are always stored in °C.
 * Soil: irrigation starts below minSoil and stops once soil reaches maxSoil.
 * Air: vents open above maxTempC and close again at maxTempC - VENT_HYSTERESIS_C.
 */
export interface Thresholds {
  minSoil: number;
  maxSoil: number;
  minTempC: number;
  maxTempC: number;
  minHumidity: number;
  maxHumidity: number;
  minLightKlx: number;
}

export interface Schedule {
  days: number[];
  time: string;
}

export interface Reading {
  t: number;
  tempC: number;
  soil: number;
  humidity: number;
  lightKlx: number;
}

export interface AlertItem {
  id: string;
  /** Stable rule key, e.g. "heat". Only one active alert per key exists at a time. */
  key: string;
  kind: AlertKind;
  status: "active" | "resolved";
  at: number;
  resolvedAt?: number;
  metric?: MetricKey;
  /** Reading that started the alert (°C for temperature). */
  value?: number;
  /** Limit that was crossed (°C for temperature). */
  limit?: number;
}

export interface Reminder {
  id: string;
  title: string;
  kind: ReminderKind;
  when: string;
  done: boolean;
}

export interface PhotoEntry {
  id: string;
  cropId: CropId;
  status: PhotoStatus;
  note: string;
  image: string;
  at: number;
}

export interface Estimate {
  cropId: CropId;
  plants: number;
  at: number;
}

export interface Greenhouse {
  code: string;
  name: string;
  mode: Mode;
  devices: Devices;
  metrics: Metrics;
  thresholds: Thresholds;
  unit: Unit;
  schedule: Schedule;
  notifications: boolean;
  alerts: AlertItem[];
  history: Reading[];
  reminders: Reminder[];
  photos: PhotoEntry[];
  estimate: Estimate | null;
}

export interface PersistedData {
  version: 1;
  users: UserRecord[];
  sessionUserId: string | null;
  online: boolean;
  /** Time the app last received data from the server (not from the offline cache). */
  lastSyncedAt: number | null;
  greenhouses: Record<string, Greenhouse>;
}

export const emptyData = (): PersistedData => ({
  version: 1,
  users: [],
  sessionUserId: null,
  online: true,
  lastSyncedAt: null,
  greenhouses: {},
});

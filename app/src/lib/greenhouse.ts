import type { Greenhouse, Metrics, Reading } from "../types";
import { DEFAULT_SCHEDULE, DEFAULT_THRESHOLDS } from "./thresholds";
import { round1 } from "./format";

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** 7 days of hourly test readings (168 points) ending one hour before `now`. */
export function seedHistory(now: number): Reading[] {
  const points: Reading[] = [];
  const hour0 = new Date(now);
  hour0.setMinutes(0, 0, 0);
  for (let i = 168; i >= 1; i -= 1) {
    const t = hour0.getTime() - (i - 1) * 60 * 60 * 1000 - 60 * 60 * 1000;
    const hour = new Date(t).getHours();
    const wave = Math.sin(((hour - 9) / 24) * Math.PI * 2);
    points.push({
      t,
      tempC: round1(clamp(22 + wave * 4.5 + Math.sin(i / 17) * 1.2, 14, 34)),
      soil: round1(clamp(46 + Math.sin(i / 9) * 8, 28, 78)),
      humidity: round1(clamp(64 - wave * 8, 40, 88)),
      lightKlx: round1(hour < 6 || hour > 20 ? 0.6 : Math.max(0.8, (wave + 1) * 12)),
    });
  }
  return points;
}

export function createGreenhouse(name: string, code: string, now: number): Greenhouse {
  const metrics: Metrics = {
    airTempC: 24.8,
    humidity: 62,
    soilMoisture: 38,
    lightKlx: 18.4,
    updatedAt: now,
  };
  return {
    code,
    name,
    mode: "auto",
    devices: { irrigation: false, ventilation: false, lighting: false },
    metrics,
    thresholds: { ...DEFAULT_THRESHOLDS },
    unit: "C",
    schedule: { ...DEFAULT_SCHEDULE },
    notifications: false,
    alerts: [],
    history: seedHistory(now),
    reminders: [
      { id: "water-sunday", title: "Water before you leave on Sunday", kind: "watering", when: "Every weekend", done: false },
      { id: "sow-greens", title: "Sow a short row of greens", kind: "planting", when: "This month", done: false },
      { id: "pick-ready", title: "Pick fruit that is ready", kind: "harvest", when: "Saturday morning", done: false },
    ],
    photos: [],
    estimate: null,
  };
}

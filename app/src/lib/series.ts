import type { Reading } from "../types";
import type { ChartPoint } from "../components/Charts";

export type Range = "day" | "week";
export type SeriesKey = keyof Pick<Reading, "tempC" | "soil" | "humidity" | "lightKlx">;

/** History is hourly: "day" is the last 24 readings, "week" all of the last 168. */
export const RANGE_POINTS: Record<Range, number> = { day: 24, week: 168 };

export function buildSeries(points: Reading[], range: Range, key: SeriesKey): ChartPoint[] {
  const sorted = points.filter((point) => Number.isFinite(point.t) && Number.isFinite(point[key])).sort((a, b) => a.t - b.t);
  return sorted.slice(-RANGE_POINTS[range]).map((point) => ({
    t: point.t,
    v: point[key],
    label:
      range === "day"
        ? new Date(point.t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
        : new Date(point.t).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" }),
  }));
}

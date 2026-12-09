import { useState } from "react";
import { Navigate } from "react-router-dom";
import { LineChart, type ChartLimit } from "../components/Charts";
import { Card, EmptyState, ScreenHeader, Segmented } from "../components/ui";
import { buildSeries, type Range, type SeriesKey } from "../lib/series";
import { toDisplayTemp } from "../lib/format";
import type { Greenhouse } from "../types";
import { useSession } from "../store/useStore";

interface ChartSpec {
  key: SeriesKey;
  title: string;
  unit: string;
  color: string;
  limits: ChartLimit[];
  convert?: (value: number) => number;
}

export function chartSpecs(greenhouse: Greenhouse): ChartSpec[] {
  const { thresholds: t, unit } = greenhouse;
  const temp = (value: number) => toDisplayTemp(value, unit);
  const degrees = unit === "F" ? "°F" : "°C";
  return [
    {
      key: "tempC",
      title: "Air temperature",
      unit: degrees,
      color: "#C84B31",
      convert: temp,
      limits: [
        { value: temp(t.maxTempC), label: `max ${Math.round(temp(t.maxTempC))}${degrees}` },
        { value: temp(t.minTempC), label: `min ${Math.round(temp(t.minTempC))}${degrees}` },
      ],
    },
    {
      key: "soil",
      title: "Soil moisture",
      unit: "%",
      color: "#1F4E3D",
      limits: [
        { value: t.minSoil, label: `water below ${t.minSoil}%` },
        { value: t.maxSoil, label: `stop at ${t.maxSoil}%` },
      ],
    },
    {
      key: "humidity",
      title: "Air humidity",
      unit: "%",
      color: "#2D6A4F",
      limits: [
        { value: t.maxHumidity, label: `max ${t.maxHumidity}%` },
        { value: t.minHumidity, label: `min ${t.minHumidity}%` },
      ],
    },
    { key: "lightKlx", title: "Light", unit: "klx", color: "#D97706", limits: [] },
  ];
}

export function HistoryScreen() {
  const { user, greenhouse } = useSession();
  const [range, setRange] = useState<Range>("day");
  if (!user) return <Navigate to="/signin" replace />;
  if (!greenhouse) {
    return (
      <div className="px-5 pt-4">
        <ScreenHeader eyebrow="Readings" title="History" />
        <EmptyState title="No greenhouse yet" body="History appears after a greenhouse is paired." />
      </div>
    );
  }
  return (
    <div className="px-5 pt-2 pb-8">
      <ScreenHeader eyebrow={greenhouse.name} title="History" />
      <Segmented value={range} options={[{ id: "day", label: "Day · 24 h" }, { id: "week", label: "Week · 7 days" }]} onChange={setRange} />
      {chartSpecs(greenhouse).map((spec) => {
        const points = buildSeries(greenhouse.history, range, spec.key).map((point) => (spec.convert ? { ...point, v: spec.convert(point.v) } : point));
        return (
          <Card key={spec.key} className="mt-3">
            <p className="text-[11px] font-semibold tracking-[0.08em] text-muted uppercase">{spec.title}, {spec.unit}</p>
            <div className="mt-2">
              <LineChart points={points} color={spec.color} unit={spec.unit} range={range} limits={spec.limits} />
            </div>
          </Card>
        );
      })}
      <p className="mt-3 text-[13px] leading-[18px] text-muted">Tap or drag across a chart to read one hour. Dashed lines are your limits from Settings.</p>
    </div>
  );
}

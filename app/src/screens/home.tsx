import { useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import { LineChart } from "../components/Charts";
import { HeaderActions } from "../components/Shell";
import { Banner, Button, Card, EmptyState, Pill, ScreenHeader, Segmented } from "../components/ui";
import { alertRank, alertRoute } from "../lib/automation";
import { buildSeries, type Range } from "../lib/series";
import { describeAlert, formatAgo, formatLight, formatPercent, formatSynced, formatTemp, nextWatering } from "../lib/format";
import type { Greenhouse, MetricKey } from "../types";
import { useSession, useStore } from "../store/useStore";
import { chartSpecs } from "./history";

type Status = "ok" | "low" | "high" | "none";

function metricStatus(greenhouse: Greenhouse, key: MetricKey): Status {
  const { metrics: m, thresholds: t } = greenhouse;
  const value = key === "temp" ? m.airTempC : key === "soil" ? m.soilMoisture : key === "humidity" ? m.humidity : m.lightKlx;
  // A missing or non-numeric reading has no state; it is shown as "—".
  if (!Number.isFinite(value)) return "none";
  if (key === "temp") return m.airTempC > t.maxTempC ? "high" : m.airTempC < t.minTempC ? "low" : "ok";
  if (key === "soil") return m.soilMoisture < t.minSoil ? "low" : m.soilMoisture > 95 ? "high" : "ok";
  if (key === "humidity") return m.humidity > t.maxHumidity ? "high" : m.humidity < t.minHumidity ? "low" : "ok";
  return m.lightKlx > 100 ? "high" : "ok";
}

const statusCopy: Record<Status, { label: string; className: string }> = {
  ok: { label: "OK", className: "bg-ok/10 text-ok" },
  low: { label: "Low", className: "bg-terracotta/10 text-terracotta" },
  high: { label: "High", className: "bg-terracotta/10 text-terracotta" },
  none: { label: "No data", className: "bg-mint text-muted" },
};

/** Beginner tip for today, tied to the water-saving direction of the project. */
function todayTip(greenhouse: Greenhouse) {
  const { metrics: m, thresholds: t, mode, devices } = greenhouse;
  if (m.soilMoisture < t.minSoil) {
    return mode === "auto"
      ? `Soil is dry. Automatic is watering and will stop at ${t.maxSoil}% so no water is wasted.`
      : `Soil is under ${t.minSoil}%. Water until it reaches about ${t.maxSoil}%, then stop. More water only rots the roots.`;
  }
  if (m.soilMoisture >= t.maxSoil) return "Soil is moist. Skip watering today; this saves water and keeps roots healthy.";
  if (m.airTempC > t.maxTempC) return devices.ventilation ? "It is hot. The vents are open; also shade the south side if you can." : "It is hot. Open the vents and the door for an hour.";
  return "Everything is in range. Water only on schedule days, in the morning, at the roots.";
}

export function Dashboard() {
  const { user, greenhouse, online, lastSyncedAt, fromCache } = useSession();
  useStore((state) => state.now);
  const navigate = useNavigate();
  if (!user) return <Navigate to="/signin" replace />;
  if (!greenhouse) {
    return (
      <div className="px-5 pt-8 pb-8">
        <ScreenHeader eyebrow="GreenWeekend" title="My greenhouse" right={<HeaderActions />} />
        <div className="mt-6">
          <EmptyState
            title="No greenhouse yet"
            body={online ? "Pair a controller to see temperature, soil, light, and alerts for your dacha." : "You are offline. Connect to the internet to load or pair your greenhouse."}
            action={<Button disabled={!online} onClick={() => navigate("/pair")}>Pair greenhouse</Button>}
          />
        </div>
      </div>
    );
  }
  const unit = greenhouse.unit;
  const stale = !online || fromCache;
  const active = greenhouse.alerts.filter((alert) => alert.status === "active").sort((a, b) => alertRank[a.kind] - alertRank[b.kind]);
  const lead = active[0];
  const copy = lead ? describeAlert(lead, unit) : null;
  const t = greenhouse.thresholds;
  const metrics = [
    { key: "temp" as const, label: "Air temp", value: formatTemp(greenhouse.metrics.airTempC, unit), hint: `Range ${formatTemp(t.minTempC, unit, 0)}–${formatTemp(t.maxTempC, unit, 0)}` },
    { key: "humidity" as const, label: "Humidity", value: formatPercent(greenhouse.metrics.humidity), hint: `Range ${t.minHumidity}–${t.maxHumidity}%` },
    { key: "soil" as const, label: "Soil moisture", value: formatPercent(greenhouse.metrics.soilMoisture), hint: `Water below ${t.minSoil}%` },
    { key: "light" as const, label: "Light", value: formatLight(greenhouse.metrics.lightKlx), hint: greenhouse.devices.lighting ? "Lamps on" : "Daylight" },
  ];
  const updatedAt = greenhouse.metrics.updatedAt;

  return (
    <div className="px-5 pt-2 pb-8">
      <ScreenHeader eyebrow={`GreenWeekend · ${greenhouse.name}`} title="My greenhouse" right={<HeaderActions />} />
      {copy && lead ? (
        <div className="mt-3">
          <Banner
            tone="alert"
            title={copy.title}
            action={
              <div className="flex gap-4">
                <button type="button" className="text-[13px] font-semibold underline" onClick={() => navigate(alertRoute(lead))}>Show me</button>
                {active.length > 1 ? (
                  <button type="button" className="text-[13px] font-semibold" onClick={() => navigate("/alerts")}>All {active.length} alerts</button>
                ) : (
                  <button type="button" className="text-[13px] font-semibold" onClick={() => navigate("/alerts")}>Alert log</button>
                )}
              </div>
            }
          >
            {copy.detail}
          </Banner>
        </div>
      ) : null}
      <div className={`mt-4 grid grid-cols-2 gap-3 ${stale ? "opacity-60" : ""}`}>
        {metrics.map((metric) => {
          const status = statusCopy[metricStatus(greenhouse, metric.key)];
          return (
            <Card key={metric.key} onClick={() => navigate(`/sensor/${metric.key}`)}>
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold tracking-[0.08em] text-muted uppercase">{metric.label}</p>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${status.className}`}>{status.label}</span>
              </div>
              <p className="tabular mt-2 text-[30px] leading-9 font-medium tracking-[-0.03em]">{metric.value}</p>
              <p className="mt-1 text-[12px] text-muted">{metric.hint}</p>
            </Card>
          );
        })}
      </div>
      <p className={`mt-3 text-[13px] ${!online ? "font-semibold text-terracotta" : "text-muted"}`}>
        {!online
          ? `Not live · last synced ${lastSyncedAt ? formatSynced(lastSyncedAt) : "earlier"}. Values may have changed.`
          : fromCache
            ? `Connecting… showing data saved ${lastSyncedAt ? formatSynced(lastSyncedAt) : "earlier"}`
            : `Live · reading updated ${updatedAt > 0 ? formatAgo(updatedAt) : "—"}`}
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Pill tone={greenhouse.mode === "auto" ? "ok" : "neutral"} onClick={() => navigate("/controls")}>{greenhouse.mode === "auto" ? "Automatic" : "Manual"}</Pill>
        <Pill tone={greenhouse.devices.irrigation ? "ok" : "neutral"} onClick={() => navigate("/controls")}>Irrigation {greenhouse.devices.irrigation ? "on" : "off"}</Pill>
        <Pill tone={greenhouse.devices.ventilation ? "ok" : "neutral"} onClick={() => navigate("/controls")}>Vents {greenhouse.devices.ventilation ? "open" : "closed"}</Pill>
        <Pill tone={greenhouse.devices.lighting ? "warn" : "neutral"} onClick={() => navigate("/controls")}>Lights {greenhouse.devices.lighting ? "on" : "off"}</Pill>
      </div>
      <Card className="mt-4">
        <p className="text-[15px] font-semibold">Water gently · today's tip</p>
        <p className="mt-1 text-[13px] leading-[18px] text-muted">{todayTip(greenhouse)}</p>
        <p className="mt-3 text-[13px] font-semibold text-forest">Next watering · {nextWatering(greenhouse.schedule.days, greenhouse.schedule.time)}</p>
      </Card>
    </div>
  );
}

const metricToSeries: Record<MetricKey, number> = { temp: 0, soil: 1, humidity: 2, light: 3 };

export function SensorScreen() {
  const { metric = "" } = useParams();
  const { user, greenhouse, online, fromCache, lastSyncedAt } = useSession();
  const [range, setRange] = useState<Range>("day");
  if (!user) return <Navigate to="/signin" replace />;
  if (!greenhouse) return <Navigate to="/home" replace />;
  if (!(metric in metricToSeries)) return <Navigate to="/home" replace />;
  const key = metric as MetricKey;
  const spec = chartSpecs(greenhouse)[metricToSeries[key]];
  const points = buildSeries(greenhouse.history, range, spec.key).map((point) => (spec.convert ? { ...point, v: spec.convert(point.v) } : point));
  const m = greenhouse.metrics;
  const value = key === "temp" ? formatTemp(m.airTempC, greenhouse.unit) : key === "humidity" ? formatPercent(m.humidity) : key === "soil" ? formatPercent(m.soilMoisture) : formatLight(m.lightKlx);
  const status = statusCopy[metricStatus(greenhouse, key)];
  const stale = !online || fromCache;
  return (
    <div className="px-5 pt-2 pb-8">
      <ScreenHeader eyebrow="Sensor detail" title={spec.title} back />
      <Card className="mt-3">
        <div className="flex items-center justify-between">
          <p className="tabular text-[32px] leading-9 font-medium">{value}</p>
          <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${status.className}`}>{status.label}</span>
        </div>
        <p className={`mt-1 text-[13px] ${stale ? "font-semibold text-terracotta" : "text-muted"}`}>
          {stale ? `Last synced ${lastSyncedAt ? formatSynced(lastSyncedAt) : "earlier"}` : `Updated ${m.updatedAt > 0 ? formatAgo(m.updatedAt) : "—"}`}
        </p>
        <div className="mt-4">
          <div className="mb-3">
            <Segmented value={range} options={[{ id: "day", label: "Day" }, { id: "week", label: "Week" }]} onChange={setRange} />
          </div>
          <LineChart points={points} color={spec.color} unit={spec.unit} range={range} limits={spec.limits} />
        </div>
      </Card>
    </div>
  );
}

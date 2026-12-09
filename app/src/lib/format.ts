import type { AlertItem, Unit } from "../types";

export const round1 = (n: number) => Math.round(n * 10) / 10;

export function toDisplayTemp(celsius: number, unit: Unit) {
  return unit === "F" ? round1((celsius * 9) / 5 + 32) : round1(celsius);
}

export function fromDisplayTemp(value: number, unit: Unit) {
  return unit === "F" ? ((value - 32) * 5) / 9 : value;
}

export function formatTemp(celsius: number, unit: Unit, digits = 1) {
  if (!Number.isFinite(celsius)) return "—";
  const value = toDisplayTemp(celsius, unit);
  return `${value.toFixed(digits)}°${unit}`;
}

export function formatBand(min: number, max: number, unit: Unit) {
  if (unit === "C") return `${min}–${max}°C`;
  const low = Math.round(toDisplayTemp(min, unit));
  const high = Math.round(toDisplayTemp(max, unit));
  return `${low}–${high}°F`;
}

export function formatPercent(value: number) {
  if (!Number.isFinite(value)) return "—";
  return `${Math.round(value)}%`;
}

export function formatLight(value: number) {
  if (!Number.isFinite(value)) return "—";
  return `${value.toFixed(1)} klx`;
}

export function formatClock(ts: number) {
  return new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function formatSynced(ts: number, now = Date.now()) {
  const date = new Date(ts);
  const time = formatClock(ts);
  if (date.toDateString() === new Date(now).toDateString()) return `today at ${time}`;
  const day = date.toLocaleDateString([], { day: "numeric", month: "short" });
  return `${day} at ${time}`;
}

export function formatWhen(ts: number, now = Date.now()) {
  const date = new Date(ts);
  const time = formatClock(ts);
  if (date.toDateString() === new Date(now).toDateString()) return `Today · ${time}`;
  return `${date.toLocaleDateString([], { day: "numeric", month: "short" })} · ${time}`;
}

export function nextWatering(days: number[], time: string, now = new Date()) {
  const [hh, mm] = time.split(":").map(Number);
  for (let offset = 0; offset < 8; offset += 1) {
    const when = new Date(now);
    when.setDate(now.getDate() + offset);
    when.setHours(hh || 0, mm || 0, 0, 0);
    if (!days.includes(when.getDay())) continue;
    if (when.getTime() <= now.getTime()) continue;
    const label = when.toLocaleDateString([], { weekday: "short" });
    return `${label} ${time}`;
  }
  return "Not scheduled";
}

export function formatAgo(ts: number, now = Date.now()) {
  const minutes = Math.max(0, Math.round((now - ts) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return formatSynced(ts, now);
}

export function describeAlert(alert: AlertItem, unit: Unit) {
  const active = alert.status === "active";
  const value = alert.value ?? 0;
  const limit = alert.limit ?? 0;
  const temp = (n: number, digits = 1) => formatTemp(n, unit, digits);
  switch (alert.kind) {
    case "heat":
      return active
        ? { title: `Too hot: air is ${temp(value)}`, detail: `Above your ${temp(limit, 0)} limit. Make sure the vents are open and shade the plants.` }
        : { title: "Temperature back in range", detail: `The air cooled under ${temp(limit, 0)}.` };
    case "cold":
      return active
        ? { title: `Too cold: air is ${temp(value)}`, detail: `Below your ${temp(limit, 0)} limit. Close the vents and the door.` }
        : { title: "Temperature back in range", detail: `The air warmed above ${temp(limit, 0)}.` };
    case "dry":
      return active
        ? { title: `Soil is dry: ${formatPercent(value)}`, detail: `Below your ${formatPercent(limit)} limit. Water until it recovers, then stop.` }
        : { title: "Soil moisture in range", detail: `Soil is back above ${formatPercent(limit)}.` };
    case "wet":
      return active
        ? { title: `Soil is waterlogged: ${formatPercent(value)}`, detail: "Roots need air. Stop watering until the soil dries a little." }
        : { title: "Soil drained", detail: "Soil moisture is back to normal." };
    case "humid":
      return active
        ? { title: `Air is too humid: ${formatPercent(value)}`, detail: `Above your ${formatPercent(limit)} limit. Mould spreads fast; open the vents.` }
        : { title: "Humidity back in range", detail: `Air humidity fell under ${formatPercent(limit)}.` };
    case "dryAir":
      return active
        ? { title: `Air is too dry: ${formatPercent(value)}`, detail: `Below your ${formatPercent(limit)} limit. Damp the paths or close the vents a little.` }
        : { title: "Humidity back in range", detail: `Air humidity rose above ${formatPercent(limit)}.` };
    case "dark":
      return active
        ? { title: `Too dark: ${formatLight(value)}`, detail: `Under ${formatLight(limit)} in daytime. Check the shade cloth or turn on the lamps.` }
        : { title: "Light back in range", detail: "There is enough light again." };
    case "bright":
      return active
        ? { title: `Light reading is very high: ${formatLight(value)}`, detail: "Check the sensor, or shade the plants from direct sun." }
        : { title: "Light back in range", detail: "The light reading is normal again." };
    case "irrigation":
      return active
        ? { title: "Automatic watering is on", detail: `Soil was ${formatPercent(value)}. It stops by itself at the upper soil limit.` }
        : { title: "Automatic watering stopped", detail: "Soil is moist enough, so water was saved." };
    case "ventilation":
      return active
        ? { title: "Vents opened automatically", detail: `Air reached ${temp(value)}. They close again once it cools.` }
        : { title: "Vents closed again", detail: "The air cooled under your limit." };
    default:
      return { title: "Connection restored", detail: "Live readings and device controls are available again." };
  }
}

import { useState } from "react";

export interface ChartPoint {
  t: number;
  v: number;
  label: string;
}

export interface ChartLimit {
  value: number;
  label: string;
}

function niceStep(span: number) {
  const raw = span / 4;
  const power = 10 ** Math.floor(Math.log10(raw || 1));
  const scaled = raw / power;
  const step = scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 5 ? 5 : 10;
  return step * power;
}

function axisTime(t: number, range: "day" | "week") {
  const date = new Date(t);
  return range === "day"
    ? date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : date.toLocaleDateString([], { weekday: "short", day: "numeric" });
}

/**
 * Line chart with a labelled value axis (unit on top), a time axis, and dashed
 * lines for the user's limits. Drag or tap to read a single point.
 */
export function LineChart({
  points,
  color,
  unit,
  range,
  limits = [],
  digits = 1,
}: {
  points: ChartPoint[];
  color: string;
  unit: string;
  range: "day" | "week";
  limits?: ChartLimit[];
  digits?: number;
}) {
  const [active, setActive] = useState<number | null>(null);
  if (points.length < 2) {
    return <p className="text-[13px] text-muted">Not enough readings for this range yet.</p>;
  }
  const width = 340;
  const height = 184;
  const left = 34;
  const right = 8;
  const top = 18;
  const bottom = 22;
  const plotW = width - left - right;
  const plotH = height - top - bottom;

  const values = points.map((point) => point.v);
  const limitValues = limits.map((limit) => limit.value).filter(Number.isFinite);
  let min = Math.min(...values, ...limitValues);
  let max = Math.max(...values, ...limitValues);
  if (max - min < 1) {
    min -= 1;
    max += 1;
  }
  const step = niceStep(max - min);
  min = Math.floor(min / step) * step;
  max = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let value = min; value <= max + step / 2; value += step) ticks.push(Math.round(value * 100) / 100);

  const x = (index: number) => left + (index / (points.length - 1)) * plotW;
  const y = (value: number) => top + plotH - ((value - min) / (max - min)) * plotH;
  const coords = points.map((point, index) => ({ x: x(index), y: y(point.v) }));
  const line = coords.map((coord, index) => `${index === 0 ? "M" : "L"}${coord.x.toFixed(1)},${coord.y.toFixed(1)}`).join(" ");
  const area = `${line} L${coords[coords.length - 1].x.toFixed(1)},${top + plotH} L${coords[0].x.toFixed(1)},${top + plotH} Z`;
  const selected = active === null ? points.length - 1 : active;
  const xTicks = [0, Math.floor((points.length - 1) / 2), points.length - 1];

  function choose(clientX: number, bounds: DOMRect) {
    const px = ((clientX - bounds.left) / bounds.width) * width;
    const ratio = (px - left) / plotW;
    const index = Math.round(ratio * (points.length - 1));
    setActive(Math.min(points.length - 1, Math.max(0, index)));
  }

  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between">
        <p className="tabular text-[20px] leading-6 font-medium text-ink">
          {points[selected].v.toFixed(digits)}
          <span className="ml-1 text-[13px] text-muted">{unit}</span>
        </p>
        <p className="text-[13px] text-muted">{points[selected].label}</p>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-44 w-full touch-pan-y select-none"
        role="img"
        aria-label={`${points.length} readings from ${points[0].label} to ${points[points.length - 1].label}, ${unit}`}
        onPointerDown={(event) => choose(event.clientX, event.currentTarget.getBoundingClientRect())}
        onPointerMove={(event) => {
          if (event.buttons === 1 || event.pointerType === "mouse") choose(event.clientX, event.currentTarget.getBoundingClientRect());
        }}
        onPointerLeave={() => setActive(null)}
      >
        <text x={2} y={9} textAnchor="start" fontSize="10" fontWeight="600" fill="#6B7280">{unit}</text>
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={left} x2={width - right} y1={y(tick)} y2={y(tick)} stroke="#E6E8E4" strokeWidth="1" />
            <text x={left - 6} y={y(tick) + 3.5} textAnchor="end" fontSize="10" fill="#6B7280" className="tabular">
              {Number.isInteger(tick) ? tick : tick.toFixed(1)}
            </text>
          </g>
        ))}
        {limits.map((limit) => (
          <g key={limit.label}>
            <line x1={left} x2={width - right} y1={y(limit.value)} y2={y(limit.value)} stroke="#D97706" strokeWidth="1.25" strokeDasharray="4 4" />
            <text x={width - right} y={y(limit.value) - 4} textAnchor="end" fontSize="9.5" fill="#D97706" fontWeight="600">{limit.label}</text>
          </g>
        ))}
        <path d={area} fill={color} opacity="0.1" />
        <path d={line} fill="none" stroke={color} strokeWidth={points.length > 60 ? 1.6 : 2.4} strokeLinejoin="round" strokeLinecap="round" />
        <line x1={coords[selected].x} x2={coords[selected].x} y1={top} y2={top + plotH} stroke="#9CA3AF" strokeWidth="1" />
        <circle cx={coords[selected].x} cy={coords[selected].y} r="4.5" fill="#FFFFFF" stroke={color} strokeWidth="2.5" />
        {xTicks.map((index, position) => (
          <text
            key={index}
            x={x(index)}
            y={height - 6}
            textAnchor={position === 0 ? "start" : position === 2 ? "end" : "middle"}
            fontSize="10"
            fill="#6B7280"
          >
            {axisTime(points[index].t, range)}
          </text>
        ))}
      </svg>
      <p className="mt-1 text-[11px] text-muted">{points.length} hourly readings · {range === "day" ? "last 24 hours" : "last 7 days"}</p>
    </div>
  );
}

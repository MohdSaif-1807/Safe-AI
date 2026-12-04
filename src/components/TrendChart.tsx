"use client";

import { useMemo, useState } from "react";
import type { CleanUsageRecord, DailyPoint } from "@/lib/types";
import { enumerateDateRange } from "@/lib/dates";
import {
  formatCompactNumber,
  formatCurrency,
  formatInteger,
  formatMs,
  formatPercent,
  formatShortDate,
  isWeekendIsoDate,
} from "./formatters";

type ChartMetric = "errorRate" | "p95Ms" | "requests" | "costUsd";

interface TrendChartProps {
  dailySeries: DailyPoint[];
  records: CleanUsageRecord[];
  startDate: string;
  endDate: string;
  selectedService: string;
}

const METRIC_OPTIONS: Array<{ id: ChartMetric; label: string }> = [
  { id: "errorRate", label: "Error Rate (%)" },
  { id: "p95Ms", label: "p95 Latency (ms)" },
  { id: "requests", label: "Requests" },
  { id: "costUsd", label: "Spend ($)" },
];

interface PlottedDay {
  date: string;
  primary: number | null;
  secondary: number | null;
  requests: number;
  errors: number;
  costUsd: number;
  weightedP95Ms: number | null;
  maxP95Ms: number | null;
  missingRow: boolean;
  missingLatency: boolean;
  excludedCost: boolean;
  serviceCount: number;
}

function buildSegmentedPath(
  points: Array<{ x: number; y: number | null }>,
): string {
  let d = "";
  let penDown = false;
  for (const pt of points) {
    if (pt.y === null || !Number.isFinite(pt.y)) {
      penDown = false;
      continue;
    }
    const cmd = penDown ? "L" : "M";
    d += `${cmd} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)} `;
    penDown = true;
  }
  return d.trim();
}

export function TrendChart({
  dailySeries,
  records,
  startDate,
  endDate,
  selectedService,
}: TrendChartProps) {
  const [metric, setMetric] = useState<ChartMetric>("errorRate");
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const isAllServices = selectedService === "all";

  const plottedDays = useMemo<PlottedDay[]>(() => {
    const calendarDates = enumerateDateRange(startDate, endDate);
    const seriesByDate = new Map(dailySeries.map((d) => [d.date, d]));
    const recordsByDate = new Map<string, CleanUsageRecord[]>();
    for (const r of records) {
      const list = recordsByDate.get(r.date) ?? [];
      list.push(r);
      recordsByDate.set(r.date, list);
    }

    return calendarDates.map((date) => {
      const point = seriesByDate.get(date);
      const dayRows = recordsByDate.get(date) ?? [];

      if (!point || dayRows.length === 0) {
        return {
          date,
          primary: null,
          secondary: null,
          requests: 0,
          errors: 0,
          costUsd: 0,
          weightedP95Ms: null,
          maxP95Ms: null,
          missingRow: true,
          missingLatency: false,
          excludedCost: false,
          serviceCount: 0,
        };
      }

      const maxServiceErrRate = Math.max(...dayRows.map((r) => r.errorRate));
      const missingLatency = dayRows.some((r) => r.p95Ms === null);
      const excludedCost = dayRows.some((r) => r.costUsd === null);

      let primary: number | null = null;
      let secondary: number | null = null;

      if (metric === "errorRate") {
        primary = point.errorRate * 100;
        secondary = isAllServices ? maxServiceErrRate * 100 : null;
      } else if (metric === "p95Ms") {
        primary = point.weightedP95Ms;
        secondary = isAllServices ? point.maxP95Ms : null;
      } else if (metric === "requests") {
        primary = point.requests;
      } else {
        primary = point.validCostRows > 0 ? point.totalCostUsd : null;
      }

      return {
        date,
        primary,
        secondary,
        requests: point.requests,
        errors: point.errors,
        costUsd: point.totalCostUsd,
        weightedP95Ms: point.weightedP95Ms,
        maxP95Ms: point.maxP95Ms,
        missingRow: false,
        missingLatency,
        excludedCost,
        serviceCount: point.serviceCount,
      };
    });
  }, [dailySeries, records, startDate, endDate, metric, isAllServices]);

  const width = 880;
  const height = 270;
  const pad = { top: 20, right: 20, bottom: 34, left: 58 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const numericValues = plottedDays
    .flatMap((d) => [d.primary, d.secondary])
    .filter((v): v is number => v !== null && Number.isFinite(v));

  const maxY = numericValues.length > 0 ? Math.max(...numericValues) * 1.15 : 1;
  const safeMaxY = maxY > 0 ? maxY : 1;

  const xForIndex = (idx: number): number => {
    if (plottedDays.length <= 1) return pad.left + plotW / 2;
    return pad.left + (idx / (plottedDays.length - 1)) * plotW;
  };

  const yForValue = (val: number | null): number | null => {
    if (val === null || !Number.isFinite(val)) return null;
    return pad.top + plotH - (val / safeMaxY) * plotH;
  };

  const primaryPoints = plottedDays.map((d, idx) => ({
    x: xForIndex(idx),
    y: yForValue(d.primary),
  }));
  const secondaryPoints = plottedDays.map((d, idx) => ({
    x: xForIndex(idx),
    y: yForValue(d.secondary),
  }));

  const primaryPath = buildSegmentedPath(primaryPoints);
  const secondaryPath = buildSegmentedPath(secondaryPoints);

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => safeMaxY * t);
  const xLabelStep = plottedDays.length <= 10 ? 1 : plottedDays.length <= 20 ? 2 : 5;

  const formatAxisValue = (val: number): string => {
    if (metric === "errorRate") return `${val.toFixed(val >= 2 ? 1 : 2)}%`;
    if (metric === "p95Ms") return `${Math.round(val)}ms`;
    if (metric === "requests") return formatCompactNumber(val);
    return `$${Math.round(val)}`;
  };

  const hoveredDay = hoveredIndex !== null ? plottedDays[hoveredIndex] ?? null : null;

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Daily Operational Trend
            {!isAllServices && (
              <span className="ml-2 rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                {selectedService}
              </span>
            )}
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Shaded columns mark weekends (Sat/Sun). Hollow amber rings highlight missing or excluded telemetry.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Chart metric selector"
          className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1"
        >
          {METRIC_OPTIONS.map((opt) => {
            const active = metric === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setMetric(opt.id)}
                className={`cursor-pointer rounded-md px-3 py-1 text-xs font-medium transition ${
                  active
                    ? "bg-white text-slate-900 shadow-xs ring-1 ring-slate-200"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Legend */}
      <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-slate-600">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-4 rounded bg-slate-900" />
          {isAllServices && metric === "errorRate"
            ? "Fleet Error Rate"
            : isAllServices && metric === "p95Ms"
              ? "Weighted Fleet p95"
              : METRIC_OPTIONS.find((m) => m.id === metric)?.label}
        </span>
        {isAllServices && (metric === "errorRate" || metric === "p95Ms") && (
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-4 border-t-2 border-dashed border-rose-500" />
            {metric === "errorRate" ? "Worst Service Peak Error %" : "Worst Service Peak p95"}
          </span>
        )}
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full border-2 border-amber-500 bg-white" />
          Missing / excluded row
        </span>
      </div>

      <div className="relative mt-3 overflow-x-auto">
        {plottedDays.length === 0 ? (
          <div className="flex h-56 items-center justify-center rounded-lg border border-dashed border-slate-200 text-sm text-slate-500">
            No telemetry points match the active filter.
          </div>
        ) : (
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="h-64 w-full min-w-[600px] select-none"
            role="img"
            aria-label="Daily service usage and reliability trend chart"
            onMouseLeave={() => setHoveredIndex(null)}
          >
            {/* Weekend shading */}
            {plottedDays.map((day, idx) => {
              if (!isWeekendIsoDate(day.date)) return null;
              const colW = plottedDays.length > 1 ? plotW / (plottedDays.length - 1) : plotW;
              const x = xForIndex(idx) - colW / 2;
              return (
                <rect
                  key={`wk-${day.date}`}
                  x={Math.max(pad.left, x)}
                  y={pad.top}
                  width={Math.min(colW, pad.left + plotW - Math.max(pad.left, x))}
                  height={plotH}
                  fill="#f1f5f9"
                />
              );
            })}

            {/* Horizontal grid lines */}
            {yTicks.map((tick, idx) => {
              const y = yForValue(tick) ?? pad.top;
              return (
                <g key={`grid-${idx}`}>
                  <line
                    x1={pad.left}
                    y1={y}
                    x2={pad.left + plotW}
                    y2={y}
                    stroke="#e2e8f0"
                    strokeDasharray={idx === 0 ? undefined : "3 3"}
                  />
                  <text
                    x={pad.left - 8}
                    y={y + 4}
                    textAnchor="end"
                    className="fill-slate-400 text-[10px] tabular-nums"
                  >
                    {formatAxisValue(tick)}
                  </text>
                </g>
              );
            })}

            {/* Secondary peak line (All Services mode for errorRate / p95Ms) */}
            {secondaryPath && (
              <path
                d={secondaryPath}
                fill="none"
                stroke="#e11d48"
                strokeWidth="2"
                strokeDasharray="5 4"
                strokeLinecap="round"
              />
            )}

            {/* Primary line */}
            {primaryPath && (
              <path
                d={primaryPath}
                fill="none"
                stroke="#0f172a"
                strokeWidth="2.25"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {/* Points and anomaly gap markers */}
            {plottedDays.map((day, idx) => {
              const cx = xForIndex(idx);
              const py = yForValue(day.primary);
              const sy = yForValue(day.secondary);
              const isHovered = hoveredIndex === idx;
              const hasGap =
                day.missingRow ||
                (metric === "p95Ms" && day.missingLatency) ||
                (metric === "costUsd" && day.excludedCost);

              return (
                <g key={day.date}>
                  {isHovered && (
                    <line
                      x1={cx}
                      y1={pad.top}
                      x2={cx}
                      y2={pad.top + plotH}
                      stroke="#94a3b8"
                      strokeDasharray="2 2"
                    />
                  )}
                  {py !== null && (
                    <circle
                      cx={cx}
                      cy={py}
                      r={isHovered ? 4.5 : 2.75}
                      fill={isHovered ? "#0f172a" : "#ffffff"}
                      stroke="#0f172a"
                      strokeWidth="1.75"
                    />
                  )}
                  {sy !== null && (
                    <circle
                      cx={cx}
                      cy={sy}
                      r={isHovered ? 4 : 2.25}
                      fill="#e11d48"
                    />
                  )}
                  {hasGap && (
                    <circle
                      cx={cx}
                      cy={pad.top + plotH - 4}
                      r={4}
                      fill="#ffffff"
                      stroke="#d97706"
                      strokeWidth="2"
                    />
                  )}
                  {/* X-axis tick labels */}
                  {(idx % xLabelStep === 0 || idx === plottedDays.length - 1) && (
                    <text
                      x={cx}
                      y={height - 10}
                      textAnchor="middle"
                      className="fill-slate-500 text-[10px] tabular-nums"
                    >
                      {formatShortDate(day.date)}
                    </text>
                  )}
                  {/* Invisible hover hit column */}
                  <rect
                    x={cx - Math.max(8, plotW / Math.max(plottedDays.length, 2) / 2)}
                    y={pad.top}
                    width={Math.max(16, plotW / Math.max(plottedDays.length, 2))}
                    height={plotH}
                    fill="transparent"
                    className="cursor-crosshair"
                    onMouseEnter={() => setHoveredIndex(idx)}
                  />
                </g>
              );
            })}
          </svg>
        )}

        {/* Hover inspection bar */}
        <div className="mt-2 flex min-h-8 flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-1.5 text-xs text-slate-700">
          {hoveredDay ? (
            <>
              <div className="flex flex-wrap items-center gap-3 tabular-nums">
                <strong className="font-semibold text-slate-900">
                  {hoveredDay.date}
                  {isWeekendIsoDate(hoveredDay.date) ? " (Weekend)" : ""}
                </strong>
                {hoveredDay.missingRow ? (
                  <span className="font-medium text-amber-700">
                    Missing telemetry row for {selectedService}
                  </span>
                ) : (
                  <>
                    <span>Req: {formatInteger(hoveredDay.requests)}</span>
                    <span>
                      Errors: {formatInteger(hoveredDay.errors)} (
                      {formatPercent(hoveredDay.errors / Math.max(hoveredDay.requests, 1))})
                    </span>
                    <span>
                      {isAllServices ? "Weighted p95" : "p95"}:{" "}
                      {formatMs(hoveredDay.weightedP95Ms)}
                    </span>
                    {isAllServices && hoveredDay.maxP95Ms !== null && (
                      <span className="text-rose-700">
                        Peak svc p95: {formatMs(hoveredDay.maxP95Ms)}
                      </span>
                    )}
                    <span>Spend: {formatCurrency(hoveredDay.costUsd)}</span>
                  </>
                )}
              </div>
              <div className="flex items-center gap-2">
                {hoveredDay.missingLatency && (
                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">
                    null p95_ms
                  </span>
                )}
                {hoveredDay.excludedCost && (
                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">
                    negative cost excluded
                  </span>
                )}
              </div>
            </>
          ) : (
            <span className="text-slate-500">
              Hover over any day on the chart to inspect exact volume, error rate, p95 latency, and spend.
            </span>
          )}
        </div>
      </div>
    </section>
  );
}

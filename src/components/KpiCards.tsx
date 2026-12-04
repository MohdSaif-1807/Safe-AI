import { AlertTriangle, Clock, DollarSign } from "lucide-react";
import type { FleetKpis } from "@/lib/types";
import {
  formatCompactNumber,
  formatCurrency,
  formatInteger,
  formatMs,
  formatPercent,
  formatShortDate,
} from "./formatters";

interface KpiCardsProps {
  kpis: FleetKpis;
  selectedService: string;
  onSelectService: (service: string) => void;
}

export function KpiCards({ kpis, selectedService, onSelectService }: KpiCardsProps) {
  const errDeltaPositive = kpis.errorRateDeltaPp !== null && kpis.errorRateDeltaPp > 0.05;
  const errDeltaDisplay =
    kpis.errorRateDeltaPp !== null
      ? `${kpis.errorRateDeltaPp >= 0 ? "+" : ""}${kpis.errorRateDeltaPp.toFixed(2)} pp recent`
      : "Window < 4 days";

  return (
    <section
      aria-label="Key operational indicators"
      className="grid grid-cols-1 gap-4 md:grid-cols-3"
    >
      {/* Card 1: Reliability / Error Rate */}
      <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold tracking-wider text-slate-500 uppercase">
              Error Rate & Failures
            </p>
            <div className="mt-2 flex items-baseline gap-2.5">
              <span className="tabular-nums text-3xl font-semibold tracking-tight text-slate-900">
                {formatPercent(kpis.errorRate)}
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-medium tabular-nums ${
                  errDeltaPositive
                    ? "bg-rose-50 text-rose-700 ring-1 ring-rose-200"
                    : "bg-slate-100 text-slate-700"
                }`}
              >
                {errDeltaDisplay}
              </span>
            </div>
          </div>
          <div className="rounded-lg bg-rose-50 p-2 text-rose-600">
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-600">
          <span className="tabular-nums">
            <strong className="font-semibold text-slate-900">
              {formatInteger(kpis.totalErrors)}
            </strong>{" "}
            errors / {formatCompactNumber(kpis.totalRequests)} req
          </span>
          {kpis.recentErrorRate !== null && (
            <span className="tabular-nums text-slate-500">
              Recent: <strong className="text-slate-800">{formatPercent(kpis.recentErrorRate)}</strong>
            </span>
          )}
        </div>
      </article>

      {/* Card 2: Latency Health */}
      <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold tracking-wider text-slate-500 uppercase">
              Weighted Fleet p95
            </p>
            <div className="mt-2 flex items-baseline gap-2.5">
              <span className="tabular-nums text-3xl font-semibold tracking-tight text-slate-900">
                {formatMs(kpis.weightedP95Ms)}
              </span>
              {kpis.peakP95Ms !== null && (
                <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-amber-200 tabular-nums">
                  Peak {formatMs(kpis.peakP95Ms)}
                </span>
              )}
            </div>
          </div>
          <div className="rounded-lg bg-amber-50 p-2 text-amber-600">
            <Clock className="h-4 w-4" aria-hidden="true" />
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-600">
          {kpis.slowestAvgService && kpis.slowestAvgP95Ms !== null ? (
            <button
              type="button"
              onClick={() =>
                onSelectService(
                  selectedService === kpis.slowestAvgService ? "all" : kpis.slowestAvgService!,
                )
              }
              className="cursor-pointer text-left hover:text-slate-900"
            >
              Slowest avg:{" "}
              <strong className="font-semibold text-slate-900 underline decoration-slate-300 underline-offset-2">
                {kpis.slowestAvgService}
              </strong>{" "}
              <span className="tabular-nums">({formatMs(kpis.slowestAvgP95Ms)})</span>
            </button>
          ) : (
            <span>No valid latency rows</span>
          )}
          {kpis.peakP95Service && kpis.peakP95Date && (
            <span className="tabular-nums text-slate-500">
              Peak: <strong className="text-slate-800">{kpis.peakP95Service}</strong> (
              {formatShortDate(kpis.peakP95Date)})
            </span>
          )}
        </div>
      </article>

      {/* Card 3: Spend & Unit Cost Efficiency */}
      <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold tracking-wider text-slate-500 uppercase">
              Total Spend & Unit Cost
            </p>
            <div className="mt-2 flex items-baseline gap-2.5">
              <span className="tabular-nums text-3xl font-semibold tracking-tight text-slate-900">
                {formatCurrency(kpis.totalCostUsd)}
              </span>
              {kpis.costPer1kRequests !== null && (
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700 tabular-nums">
                  {formatCurrency(kpis.costPer1kRequests)} / 1k req
                </span>
              )}
            </div>
          </div>
          <div className="rounded-lg bg-emerald-50 p-2 text-emerald-700">
            <DollarSign className="h-4 w-4" aria-hidden="true" />
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-600">
          {kpis.highestUnitCostService && kpis.highestUnitCostPer1k !== null ? (
            <button
              type="button"
              onClick={() =>
                onSelectService(
                  selectedService === kpis.highestUnitCostService
                    ? "all"
                    : kpis.highestUnitCostService!,
                )
              }
              className="cursor-pointer text-left hover:text-slate-900"
            >
              Highest $/1k:{" "}
              <strong className="font-semibold text-slate-900 underline decoration-slate-300 underline-offset-2">
                {kpis.highestUnitCostService}
              </strong>{" "}
              <span className="tabular-nums">({formatCurrency(kpis.highestUnitCostPer1k)})</span>
            </button>
          ) : (
            <span>No valid cost rows</span>
          )}
          {kpis.excludedCostRows > 0 ? (
            <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">
              {kpis.excludedCostRows} invalid cost row excluded
            </span>
          ) : kpis.topSpendService && kpis.topSpendUsd !== null ? (
            <span className="tabular-nums text-slate-500">
              Top spend: <strong className="text-slate-800">{kpis.topSpendService}</strong> (
              {formatCurrency(kpis.topSpendUsd, 0)})
            </span>
          ) : null}
        </div>
      </article>
    </section>
  );
}

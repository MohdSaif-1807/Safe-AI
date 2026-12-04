import type { ServiceStatus, ServiceSummary } from "@/lib/types";
import {
  formatCompactNumber,
  formatCurrency,
  formatMs,
  formatPercent,
} from "./formatters";

interface ServiceMatrixProps {
  services: ServiceSummary[];
  selectedService: string;
  onSelectService: (service: string) => void;
}

const STATUS_BADGE: Record<ServiceStatus, { label: string; classes: string }> = {
  critical: {
    label: "Critical",
    classes: "bg-rose-50 text-rose-700 ring-1 ring-rose-200",
  },
  watch: {
    label: "Watch",
    classes: "bg-amber-50 text-amber-800 ring-1 ring-amber-200",
  },
  healthy: {
    label: "Healthy",
    classes: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200",
  },
};

function MiniSparkline({
  points,
  stroke,
}: {
  points: Array<{ date: string; value: number | null }>;
  stroke: string;
}) {
  const numeric = points.map((p) => p.value).filter((v): v is number => v !== null);
  if (numeric.length < 2) {
    return <span className="text-xs text-slate-400">—</span>;
  }
  const min = Math.min(...numeric);
  const max = Math.max(...numeric);
  const span = max - min || 1;
  const w = 84;
  const h = 24;

  let path = "";
  let down = false;
  points.forEach((pt, idx) => {
    if (pt.value === null) {
      down = false;
      return;
    }
    const x = (idx / Math.max(points.length - 1, 1)) * (w - 4) + 2;
    const y = h - 3 - ((pt.value - min) / span) * (h - 6);
    path += `${down ? "L" : "M"} ${x.toFixed(1)} ${y.toFixed(1)} `;
    down = true;
  });

  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      <path
        d={path.trim()}
        fill="none"
        stroke={stroke}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function ServiceMatrix({
  services,
  selectedService,
  onSelectService,
}: ServiceMatrixProps) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Service Decision Matrix
          </h2>
          <p className="text-xs text-slate-500">
            Ranked by operational risk. Click any row to isolate that service in the KPI cards and trend chart.
          </p>
        </div>
        {selectedService !== "all" && (
          <button
            type="button"
            onClick={() => onSelectService("all")}
            className="cursor-pointer rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Show all services
          </button>
        )}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
              <th className="px-5 py-3">Service</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Requests</th>
              <th className="px-4 py-3 text-right">Error Rate</th>
              <th className="px-4 py-3 text-right">Avg / Peak p95</th>
              <th className="px-4 py-3">p95 Trend</th>
              <th className="px-4 py-3 text-right">Spend</th>
              <th className="px-5 py-3 text-right">$/1k Req</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {services.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-5 py-8 text-center text-sm text-slate-500">
                  No services match the current search filter.
                </td>
              </tr>
            ) : (
              services.map((svc) => {
                const isSelected = selectedService === svc.service;
                const badge = STATUS_BADGE[svc.status];
                const sparkColor =
                  svc.status === "critical"
                    ? "#e11d48"
                    : svc.status === "watch"
                      ? "#d97706"
                      : "#0f172a";

                const showErrSpike =
                  svc.errorRateDeltaPp !== null && svc.errorRateDeltaPp >= 0.25;

                return (
                  <tr
                    key={svc.service}
                    onClick={() =>
                      onSelectService(isSelected ? "all" : svc.service)
                    }
                    className={`cursor-pointer transition hover:bg-slate-50 ${
                      isSelected ? "bg-slate-100/80 ring-1 ring-inset ring-slate-300" : ""
                    }`}
                  >
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-900">
                          {svc.service}
                        </span>
                        {svc.missingDays > 0 && (
                          <span
                            title={`Missing ${svc.missingDays} day(s) in range`}
                            className="rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium text-sky-700 ring-1 ring-sky-200"
                          >
                            {svc.daysReported}/{svc.expectedDays}d
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500">{svc.region}</div>
                    </td>

                    <td className="px-4 py-3.5">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${badge.classes}`}
                      >
                        {badge.label}
                      </span>
                    </td>

                    <td className="px-4 py-3.5 text-right font-medium text-slate-800 tabular-nums">
                      {formatCompactNumber(svc.requests)}
                    </td>

                    <td className="px-4 py-3.5 text-right tabular-nums">
                      <div className="font-medium text-slate-900">
                        {formatPercent(svc.errorRate)}
                      </div>
                      {svc.errorRateDeltaPp !== null && (
                        <div
                          className={`text-[11px] ${
                            showErrSpike ? "font-semibold text-rose-600" : "text-slate-500"
                          }`}
                        >
                          {svc.errorRateDeltaPp >= 0 ? "+" : ""}
                          {svc.errorRateDeltaPp.toFixed(2)} pp
                        </div>
                      )}
                    </td>

                    <td className="px-4 py-3.5 text-right tabular-nums">
                      <div className="font-medium text-slate-900">
                        {formatMs(svc.avgP95Ms)}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Peak {formatMs(svc.peakP95Ms)}
                      </div>
                    </td>

                    <td className="px-4 py-3.5">
                      <MiniSparkline points={svc.dailyP95Ms} stroke={sparkColor} />
                    </td>

                    <td className="px-4 py-3.5 text-right tabular-nums">
                      <div className="font-medium text-slate-900">
                        {formatCurrency(svc.totalCostUsd)}
                      </div>
                      {svc.validCostDays < svc.daysReported && (
                        <div className="text-[11px] text-amber-700">
                          {svc.validCostDays}/{svc.daysReported} billed days
                        </div>
                      )}
                    </td>

                    <td className="px-5 py-3.5 text-right font-medium text-slate-800 tabular-nums">
                      {formatCurrency(svc.costPer1kRequests)}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

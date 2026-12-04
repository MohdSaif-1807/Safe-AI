"use client";

import { useMemo, useState } from "react";
import { CheckCircle2, ShieldCheck } from "lucide-react";
import type { CleanUsageRecord, DataQualitySummary, RecordFlag } from "@/lib/types";
import { formatCurrency, formatInteger, formatMs, formatPercent } from "./formatters";

interface TelemetryAndAuditProps {
  records: CleanUsageRecord[];
  dataQuality: DataQualitySummary;
  activeTab: "telemetry" | "audit";
  onTabChange: (tab: "telemetry" | "audit") => void;
}

const FLAG_LABELS: Record<RecordFlag, { label: string; style: string }> = {
  missing_p95: {
    label: "null p95 excluded",
    style: "bg-amber-50 text-amber-800 ring-1 ring-amber-200",
  },
  negative_cost: {
    label: "negative cost excluded",
    style: "bg-rose-50 text-rose-700 ring-1 ring-rose-200",
  },
  out_of_order: {
    label: "re-sorted chronologically",
    style: "bg-slate-100 text-slate-700 ring-1 ring-slate-200",
  },
  casing_normalized: {
    label: "casing normalized",
    style: "bg-sky-50 text-sky-700 ring-1 ring-sky-200",
  },
};

export function TelemetryAndAudit({
  records,
  dataQuality,
  activeTab,
  onTabChange,
}: TelemetryAndAuditProps) {
  const [sortOrder, setSortOrder] = useState<"desc" | "asc">("desc");
  const [onlyFlagged, setOnlyFlagged] = useState(false);

  const displayedRecords = useMemo(() => {
    const filtered = onlyFlagged ? records.filter((r) => r.flags.length > 0) : records;
    return [...filtered].sort((a, b) =>
      sortOrder === "desc"
        ? b.date.localeCompare(a.date) || a.service.localeCompare(b.service)
        : a.date.localeCompare(b.date) || a.service.localeCompare(b.service),
    );
  }, [records, sortOrder, onlyFlagged]);

  const totalFlaggedInSlice = useMemo(
    () => records.filter((r) => r.flags.length > 0).length,
    [records],
  );

  return (
    <section
      id="telemetry-audit-section"
      className="rounded-xl border border-slate-200 bg-white shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
        <div role="tablist" aria-label="Telemetry and data audit tabs" className="flex gap-2">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "telemetry"}
            onClick={() => onTabChange("telemetry")}
            className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              activeTab === "telemetry"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            Daily Telemetry Log ({records.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "audit"}
            onClick={() => onTabChange("audit")}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              activeTab === "audit"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Data Quality Audit ({dataQuality.issues.length} findings)
          </button>
        </div>

        {activeTab === "telemetry" && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1 text-slate-700 hover:bg-slate-50">
              <input
                type="checkbox"
                checked={onlyFlagged}
                onChange={(e) => setOnlyFlagged(e.target.checked)}
                className="accent-slate-900"
              />
              Flagged rows only ({totalFlaggedInSlice})
            </label>
            <button
              type="button"
              onClick={() => setSortOrder((prev) => (prev === "desc" ? "asc" : "desc"))}
              className="cursor-pointer rounded-md border border-slate-200 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50"
            >
              Date: {sortOrder === "desc" ? "Newest first" : "Oldest first"}
            </button>
          </div>
        )}
      </div>

      {activeTab === "telemetry" ? (
        <div className="max-h-[420px] overflow-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
              <tr>
                <th className="px-5 py-2.5">Date</th>
                <th className="px-4 py-2.5">Service</th>
                <th className="px-4 py-2.5">Region</th>
                <th className="px-4 py-2.5 text-right">Requests</th>
                <th className="px-4 py-2.5 text-right">Errors</th>
                <th className="px-4 py-2.5 text-right">Error %</th>
                <th className="px-4 py-2.5 text-right">p95 Latency</th>
                <th className="px-4 py-2.5 text-right">Cost</th>
                <th className="px-5 py-2.5">Data Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {displayedRecords.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-5 py-8 text-center text-sm text-slate-500">
                    No telemetry rows match the active filter.
                  </td>
                </tr>
              ) : (
                displayedRecords.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-2.5 font-medium text-slate-800 tabular-nums">
                      {row.date}
                    </td>
                    <td className="px-4 py-2.5 font-semibold text-slate-900">{row.service}</td>
                    <td className="px-4 py-2.5 text-slate-500">{row.region}</td>
                    <td className="px-4 py-2.5 text-right text-slate-800 tabular-nums">
                      {formatInteger(row.requests)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-slate-800 tabular-nums">
                      {formatInteger(row.errors)}
                    </td>
                    <td
                      className={`px-4 py-2.5 text-right font-medium tabular-nums ${
                        row.errorRate >= 0.02
                          ? "text-rose-700"
                          : row.errorRate >= 0.01
                            ? "text-amber-700"
                            : "text-slate-700"
                      }`}
                    >
                      {formatPercent(row.errorRate)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-slate-800 tabular-nums">
                      {row.p95Ms !== null ? (
                        formatMs(row.p95Ms)
                      ) : (
                        <span className="text-amber-700">— (null)</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      {row.costUsd !== null ? (
                        <span className="text-slate-800">{formatCurrency(row.costUsd)}</span>
                      ) : (
                        <span
                          title={`Raw negative cost: $${row.rawCostUsd.toFixed(2)}`}
                          className="font-medium text-rose-700 line-through"
                        >
                          {formatCurrency(row.rawCostUsd)}
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-2.5">
                      {row.flags.length === 0 ? (
                        <span className="text-slate-400">Clean</span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {row.flags.map((flag) => {
                            const meta = FLAG_LABELS[flag];
                            return (
                              <span
                                key={flag}
                                className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${meta.style}`}
                              >
                                {meta.label}
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="space-y-5 p-5">
          {/* Pipeline summary stats */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {[
              { label: "Raw Rows", value: dataQuality.rawCount },
              { label: "Clean Rows", value: dataQuality.cleanCount },
              { label: "Duplicates Dropped", value: dataQuality.duplicatesRemoved },
              { label: "Collisions Quarantined", value: dataQuality.quarantinedCount },
              { label: "Negative Costs Excluded", value: dataQuality.negativeCostsExcluded },
              { label: "Missing p95 / Days", value: dataQuality.missingLatencyCount + dataQuality.missingServiceDays },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2.5"
              >
                <div className="text-[11px] font-medium text-slate-500">{item.label}</div>
                <div className="mt-1 tabular-nums text-lg font-semibold text-slate-900">
                  {item.value}
                </div>
              </div>
            ))}
          </div>

          {/* Issue list */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold tracking-wider text-slate-500 uppercase">
              Rough Edges Detected & Handled
            </h3>
            <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {dataQuality.issues.map((issue) => (
                <div
                  key={issue.id}
                  className="flex flex-col gap-1 px-4 py-3 text-xs sm:flex-row sm:items-start sm:justify-between sm:gap-4"
                >
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-700">
                        {issue.date}
                      </span>
                      <span className="font-semibold text-slate-900">{issue.service}</span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                          issue.severity === "high"
                            ? "bg-rose-50 text-rose-700"
                            : issue.severity === "medium"
                              ? "bg-amber-50 text-amber-800"
                              : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {issue.type.replaceAll("_", " ")}
                      </span>
                    </div>
                    <p className="text-slate-700">{issue.summary}</p>
                  </div>
                  <div className="flex shrink-0 items-start gap-1.5 text-emerald-700 sm:max-w-xs">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{issue.resolution}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Quarantined records */}
          {dataQuality.quarantinedRecords.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold tracking-wider text-slate-500 uppercase">
                Quarantined Records (Excluded from Aggregates)
              </h3>
              <div className="overflow-x-auto rounded-lg border border-rose-200 bg-rose-50/40">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-rose-200/80 text-[11px] font-semibold text-rose-900 uppercase">
                    <tr>
                      <th className="px-4 py-2">Date</th>
                      <th className="px-4 py-2">Raw Service</th>
                      <th className="px-4 py-2 text-right">Requests</th>
                      <th className="px-4 py-2 text-right">p95</th>
                      <th className="px-4 py-2 text-right">Cost</th>
                      <th className="px-4 py-2">Quarantine Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dataQuality.quarantinedRecords.map((q) => (
                      <tr key={`${q.date}-${q.rawService}`}>
                        <td className="px-4 py-2.5 font-medium tabular-nums">{q.date}</td>
                        <td className="px-4 py-2.5 font-mono font-semibold text-rose-800">
                          {q.rawService}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums">
                          {formatInteger(q.requests)}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums">
                          {formatMs(q.p95Ms)}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums">
                          {formatCurrency(q.costUsd)}
                        </td>
                        <td className="px-4 py-2.5 text-slate-700">{q.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

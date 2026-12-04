"use client";

import { useEffect, useRef, useState } from "react";
import { RotateCcw, Search, ShieldCheck, X } from "lucide-react";
import type { ServiceStatus, UsageApiResponse } from "@/lib/types";
import { AlertsBanner } from "./AlertsBanner";
import { KpiCards } from "./KpiCards";
import { ServiceMatrix } from "./ServiceMatrix";
import { TelemetryAndAudit } from "./TelemetryAndAudit";
import { TrendChart } from "./TrendChart";

interface DashboardClientProps {
  initialData: UsageApiResponse;
}

const STATUS_DOT: Record<ServiceStatus, string> = {
  critical: "bg-rose-500",
  watch: "bg-amber-500",
  healthy: "bg-emerald-500",
};

const DATE_PRESETS = [
  { id: "30d", label: "Full 30d", startDate: "2026-10-01", endDate: "2026-10-30" },
  { id: "14d", label: "Last 14d", startDate: "2026-10-17", endDate: "2026-10-30" },
  { id: "7d", label: "Last 7d", startDate: "2026-10-24", endDate: "2026-10-30" },
  { id: "spike", label: "Oct 21–30 Spike", startDate: "2026-10-21", endDate: "2026-10-30" },
];

export function DashboardClient({ initialData }: DashboardClientProps) {
  const [data, setData] = useState<UsageApiResponse>(initialData);
  const [service, setService] = useState<string>(initialData.meta.appliedFilters.service);
  const [startDate, setStartDate] = useState<string>(initialData.meta.appliedFilters.startDate);
  const [endDate, setEndDate] = useState<string>(initialData.meta.appliedFilters.endDate);
  const [searchInput, setSearchInput] = useState<string>(initialData.meta.appliedFilters.q);
  const [debouncedQuery, setDebouncedQuery] = useState<string>(initialData.meta.appliedFilters.q);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [activeBottomTab, setActiveBottomTab] = useState<"telemetry" | "audit">("telemetry");

  const lastQueryKeyRef = useRef<string>(
    `${initialData.meta.appliedFilters.service}|${initialData.meta.appliedFilters.startDate}|${initialData.meta.appliedFilters.endDate}|${initialData.meta.appliedFilters.q}`,
  );

  // Debounce free-text search slightly so typing feels crisp without redundant fetches
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 150);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const queryKey = `${service}|${startDate}|${endDate}|${debouncedQuery}`;
    if (queryKey === lastQueryKeyRef.current) {
      return;
    }
    lastQueryKeyRef.current = queryKey;

    const controller = new AbortController();
    const params = new URLSearchParams();
    if (service && service !== "all") params.set("service", service);
    if (startDate) params.set("startDate", startDate);
    if (endDate) params.set("endDate", endDate);
    if (debouncedQuery) params.set("q", debouncedQuery);

    setIsLoading(true);
    setFetchError(null);

    fetch(`/api/usage?${params.toString()}`, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`API returned ${res.status}`);
        }
        return (await res.json()) as UsageApiResponse;
      })
      .then((payload) => {
        setData(payload);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setFetchError("Could not refresh metrics from /api/usage.");
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      });

    return () => controller.abort();
  }, [service, startDate, endDate, debouncedQuery]);

  const { minDate, maxDate, availableServices, serviceStatuses } = data.meta;
  const isFiltered =
    service !== "all" ||
    startDate !== minDate ||
    endDate !== maxDate ||
    searchInput.trim() !== "";

  const handleReset = () => {
    setService("all");
    setStartDate(minDate);
    setEndDate(maxDate);
    setSearchInput("");
    setDebouncedQuery("");
  };

  const handleOpenAudit = () => {
    setActiveBottomTab("audit");
    document.getElementById("telemetry-audit-section")?.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      {/* Header */}
      <header className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-900 px-2.5 py-0.5 text-[11px] font-semibold text-white">
              Morning Ops Brief
            </span>
            <span>
              {data.meta.appliedFilters.startDate} to {data.meta.appliedFilters.endDate} (
              {data.meta.totalDaysInRange}d)
            </span>
            <span>·</span>
            <span>{availableServices.length} Services</span>
          </div>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Service Reliability, Latency & Spend
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Cleaned daily telemetry across 8 production services — surfacing active regressions, unit-cost outliers, and data gaps.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleOpenAudit}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-xs hover:bg-slate-50"
          >
            <ShieldCheck className="h-4 w-4 text-emerald-600" aria-hidden="true" />
            <span>
              Data Health: {data.dataQuality.cleanCount}/{data.dataQuality.rawCount} clean ·{" "}
              {data.dataQuality.issues.length} edges handled
            </span>
          </button>

          {isFiltered && (
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Reset filters
            </button>
          )}
        </div>
      </header>

      {/* Automated Alerts ("Something the page points out on its own") */}
      <AlertsBanner
        alerts={data.alerts}
        selectedService={service}
        onSelectService={setService}
        onOpenAudit={handleOpenAudit}
      />

      {/* Filter Bar */}
      <section
        aria-label="Filter telemetry"
        className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
      >
        {/* Row 1: Service Filter Pills */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-xs font-semibold tracking-wider text-slate-500 uppercase">
            Service:
          </span>
          <button
            type="button"
            onClick={() => setService("all")}
            className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              service === "all"
                ? "bg-slate-900 text-white"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200/70"
            }`}
          >
            All ({availableServices.length})
          </button>
          {availableServices.map((svc) => {
            const active = service === svc;
            const status = serviceStatuses[svc] ?? "healthy";
            return (
              <button
                key={svc}
                type="button"
                onClick={() => setService(active ? "all" : svc)}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? "bg-slate-900 text-white"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200/70"
                }`}
              >
                <span className={`h-2 w-2 rounded-full ${STATUS_DOT[status]}`} aria-hidden="true" />
                {svc}
              </button>
            );
          })}
        </div>

        {/* Row 2: Service select (accessible), Date Presets + Inputs, Search */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="service-select" className="sr-only">
              Filter by service
            </label>
            <select
              id="service-select"
              value={service}
              onChange={(e) => setService(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-slate-400 focus:outline-none sm:hidden"
            >
              <option value="all">All Services</option>
              {availableServices.map((svc) => (
                <option key={svc} value={svc}>
                  {svc}
                </option>
              ))}
            </select>

            <div className="flex flex-wrap items-center gap-1.5">
              {DATE_PRESETS.map((preset) => {
                const isActive =
                  startDate === preset.startDate && endDate === preset.endDate;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setStartDate(preset.startDate);
                      setEndDate(preset.endDate);
                    }}
                    className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition ${
                      isActive
                        ? "bg-slate-800 text-white"
                        : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5 text-xs">
              <label htmlFor="start-date" className="sr-only">
                Start date
              </label>
              <input
                id="start-date"
                type="date"
                value={startDate}
                min={minDate}
                max={endDate}
                onChange={(e) => {
                  if (e.target.value) setStartDate(e.target.value);
                }}
                className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 tabular-nums focus:border-slate-400 focus:outline-none"
              />
              <span className="text-slate-400">to</span>
              <label htmlFor="end-date" className="sr-only">
                End date
              </label>
              <input
                id="end-date"
                type="date"
                value={endDate}
                min={startDate}
                max={maxDate}
                onChange={(e) => {
                  if (e.target.value) setEndDate(e.target.value);
                }}
                className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 tabular-nums focus:border-slate-400 focus:outline-none"
              />
            </div>
          </div>

          <div className="relative w-full sm:w-72">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <label htmlFor="telemetry-search" className="sr-only">
              Search service, region, date, or status
            </label>
            <input
              id="telemetry-search"
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search service, region, date, critical, flagged..."
              className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pr-8 pl-8 text-xs text-slate-800 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none"
            />
            {searchInput && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setSearchInput("")}
                className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer text-slate-400 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {(isLoading || fetchError) && (
          <div className="text-xs text-slate-500">
            {fetchError ? (
              <span className="font-medium text-rose-600">{fetchError}</span>
            ) : (
              <span>Updating telemetry view...</span>
            )}
          </div>
        )}
      </section>

      {/* 3 Decision KPI Cards */}
      <KpiCards
        kpis={data.kpis}
        selectedService={service}
        onSelectService={setService}
      />

      {/* Trend Chart */}
      <TrendChart
        dailySeries={data.dailySeries}
        records={data.records}
        startDate={data.meta.appliedFilters.startDate}
        endDate={data.meta.appliedFilters.endDate}
        selectedService={service}
      />

      {/* Service Decision Matrix */}
      <ServiceMatrix
        services={data.services}
        selectedService={service}
        onSelectService={setService}
      />

      {/* Daily Telemetry Log & Data Quality Audit */}
      <TelemetryAndAudit
        records={data.records}
        dataQuality={data.dataQuality}
        activeTab={activeBottomTab}
        onTabChange={setActiveBottomTab}
      />
    </div>
  );
}

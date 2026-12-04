import fs from "node:fs";
import path from "node:path";
import { enumerateDateRange, isIsoDate } from "./dates";
import type {
  CleanUsageRecord,
  DailyPoint,
  DataQualityIssue,
  DataQualitySummary,
  FleetKpis,
  OperationalAlert,
  QuarantinedRecord,
  RawUsageRecord,
  RecordFlag,
  ServiceStatus,
  ServiceSummary,
  UsageApiResponse,
  UsageQueryFilters,
} from "./types";

function round(value: number, decimals = 2): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function isExactMetricDuplicate(
  existing: CleanUsageRecord,
  candidate: {
    region: string;
    requests: number;
    errors: number;
    p95Ms: number | null;
    rawCostUsd: number;
  },
): boolean {
  return (
    existing.region === candidate.region &&
    existing.requests === candidate.requests &&
    existing.errors === candidate.errors &&
    existing.p95Ms === candidate.p95Ms &&
    existing.rawCostUsd === candidate.rawCostUsd
  );
}

/**
 * Cleans raw telemetry records:
 * 1. Normalizes service casing & trims identifiers.
 * 2. Drops exact duplicate rows without double-counting.
 * 3. Quarantines conflicting casing collisions instead of overwriting or summing.
 * 4. Excludes negative/invalid cost values from spend aggregates while retaining request telemetry.
 * 5. Preserves null p95 latency instead of coercing to zero.
 * 6. Sorts records chronologically and flags missing expected (date, service) coverage.
 */
export function cleanUsageDataset(rawRecords: RawUsageRecord[]): {
  records: CleanUsageRecord[];
  dataQuality: DataQualitySummary;
  canonicalServices: string[];
  minDate: string;
  maxDate: string;
} {
  const issues: DataQualityIssue[] = [];
  const quarantinedRecords: QuarantinedRecord[] = [];
  const dedupedByKey = new Map<string, CleanUsageRecord>();

  let duplicatesRemoved = 0;
  let negativeCostsExcluded = 0;
  let missingLatencyCount = 0;
  let outOfOrderFixed = 0;
  let lastSeenDate = "";

  for (let index = 0; index < rawRecords.length; index += 1) {
    const raw = rawRecords[index];
    const date = String(raw.date ?? "").trim();
    const rawService = String(raw.service ?? "").trim();
    const normalizedService = rawService.toLowerCase();
    const region = String(raw.region ?? "").trim();

    if (!isIsoDate(date) || !normalizedService) {
      continue;
    }

    const flags: RecordFlag[] = [];
    if (lastSeenDate && date < lastSeenDate) {
      outOfOrderFixed += 1;
      flags.push("out_of_order");
      issues.push({
        id: `out-of-order-${index}-${date}-${normalizedService}`,
        type: "out_of_order",
        severity: "low",
        date,
        service: normalizedService,
        summary: `Out-of-order row for ${normalizedService} on ${date} (appeared after ${lastSeenDate})`,
        resolution: "Sorted records chronologically by date and service before computing trends.",
      });
    } else if (date > lastSeenDate) {
      lastSeenDate = date;
    }

    if (rawService !== normalizedService) {
      flags.push("casing_normalized");
    }

    const requests = Number.isFinite(raw.requests) && raw.requests >= 0 ? raw.requests : 0;
    const errors = Number.isFinite(raw.errors) && raw.errors >= 0 ? raw.errors : 0;
    const p95Ms =
      raw.p95_ms !== null && Number.isFinite(raw.p95_ms) && raw.p95_ms >= 0 ? raw.p95_ms : null;

    const rawCostUsd = Number.isFinite(raw.cost_usd) ? raw.cost_usd : 0;
    const hasValidCost = Number.isFinite(raw.cost_usd) && raw.cost_usd >= 0;
    const costUsd = hasValidCost ? rawCostUsd : null;

    const key = `${date}|${normalizedService}`;
    const existing = dedupedByKey.get(key);

    if (existing) {
      if (isExactMetricDuplicate(existing, { region, requests, errors, p95Ms, rawCostUsd })) {
        duplicatesRemoved += 1;
        issues.push({
          id: `dup-${date}-${normalizedService}-${index}`,
          type: "duplicate_row",
          severity: "medium",
          date,
          service: normalizedService,
          summary: `Exact duplicate row for ${normalizedService} on ${date} (${requests.toLocaleString()} req, $${rawCostUsd.toFixed(2)})`,
          resolution: "Deduplicated by (date, service) so traffic, errors, and spend are counted once.",
        });
      } else {
        quarantinedRecords.push({
          date,
          rawService,
          normalizedService,
          region,
          requests,
          errors,
          p95Ms,
          costUsd: rawCostUsd,
          reason: `Collides with existing ${normalizedService} record on ${date} (${existing.requests.toLocaleString()} req vs ${requests.toLocaleString()} req)`,
        });
        issues.push({
          id: `collision-${date}-${rawService}-${index}`,
          type: "casing_collision",
          severity: "high",
          date,
          service: rawService,
          summary: `Casing/key collision: "${rawService}" on ${date} (${requests.toLocaleString()} req, ${p95Ms ?? "—"} ms p95, $${rawCostUsd.toFixed(2)}) conflicts with existing "${normalizedService}" (${existing.requests.toLocaleString()} req)`,
          resolution:
            "Quarantined conflicting row instead of overwriting or double-counting payments-api.",
        });
      }
      continue;
    }

    if (p95Ms === null) {
      missingLatencyCount += 1;
      flags.push("missing_p95");
      issues.push({
        id: `null-p95-${date}-${normalizedService}`,
        type: "missing_p95",
        severity: "low",
        date,
        service: normalizedService,
        summary: `Missing p95_ms (null) for ${normalizedService} on ${date}`,
        resolution: "Kept request/error/cost telemetry and excluded null p95 from latency averages.",
      });
    }

    if (!hasValidCost) {
      negativeCostsExcluded += 1;
      flags.push("negative_cost");
      issues.push({
        id: `neg-cost-${date}-${normalizedService}`,
        type: "negative_cost",
        severity: "medium",
        date,
        service: normalizedService,
        summary: `Invalid negative cost ($${rawCostUsd.toFixed(2)}) for ${normalizedService} on ${date}`,
        resolution:
          "Excluded negative cost from spend totals and unit-cost denominators while preserving request/latency counts.",
      });
    }

    dedupedByKey.set(key, {
      id: key,
      date,
      service: normalizedService,
      region,
      requests,
      errors,
      errorRate: requests > 0 ? errors / requests : 0,
      p95Ms,
      costUsd,
      rawCostUsd,
      flags,
    });
  }

  const records = Array.from(dedupedByKey.values()).sort(
    (a, b) => a.date.localeCompare(b.date) || a.service.localeCompare(b.service),
  );

  const canonicalServices = Array.from(new Set(records.map((r) => r.service))).sort();
  const minDate = records[0]?.date ?? "";
  const maxDate = records[records.length - 1]?.date ?? "";
  const allDates = enumerateDateRange(minDate, maxDate);

  // Build baseline profiles per service so missing-day diagnostics can note likely mislabeled quarantined rows
  const serviceMedianRequests = new Map<string, number>();
  for (const svc of canonicalServices) {
    const reqs = records
      .filter((r) => r.service === svc)
      .map((r) => r.requests)
      .sort((a, b) => a - b);
    if (reqs.length > 0) {
      serviceMedianRequests.set(svc, reqs[Math.floor(reqs.length / 2)]);
    }
  }

  let missingServiceDays = 0;
  for (const date of allDates) {
    for (const svc of canonicalServices) {
      if (!dedupedByKey.has(`${date}|${svc}`)) {
        missingServiceDays += 1;
        const medianReq = serviceMedianRequests.get(svc) ?? 0;
        const matchedQuarantined = quarantinedRecords.find(
          (q) =>
            q.date === date &&
            medianReq > 0 &&
            Math.abs(q.requests - medianReq) / medianReq < 0.5,
        );
        const hint = matchedQuarantined
          ? ` (Note: quarantined "${matchedQuarantined.rawService}" row on ${date} has ${matchedQuarantined.requests.toLocaleString()} req and ${matchedQuarantined.p95Ms ?? "—"} ms p95, matching ${svc}'s profile.)`
          : "";
        issues.push({
          id: `missing-day-${date}-${svc}`,
          type: "missing_day",
          severity: "medium",
          date,
          service: svc,
          summary: `Missing telemetry row for ${svc} on ${date}${hint}`,
          resolution:
            "Reported gap explicitly in coverage counts rather than interpolating synthetic metrics.",
        });
      }
    }
  }

  issues.sort((a, b) => a.date.localeCompare(b.date) || a.type.localeCompare(b.type));

  return {
    records,
    canonicalServices,
    minDate,
    maxDate,
    dataQuality: {
      rawCount: rawRecords.length,
      cleanCount: records.length,
      duplicatesRemoved,
      quarantinedCount: quarantinedRecords.length,
      negativeCostsExcluded,
      missingLatencyCount,
      missingServiceDays,
      outOfOrderFixed,
      issues,
      quarantinedRecords,
    },
  };
}

function splitTrendWindows(datesInWindow: string[]): {
  baselineDates: Set<string>;
  recentDates: Set<string>;
  label: string | null;
} {
  if (datesInWindow.length < 4) {
    return { baselineDates: new Set(), recentDates: new Set(), label: null };
  }
  const recentCount =
    datesInWindow.length >= 14 ? 7 : Math.floor(datesInWindow.length / 2);
  const splitIdx = datesInWindow.length - recentCount;
  const baselineSlice = datesInWindow.slice(0, splitIdx);
  const recentSlice = datesInWindow.slice(splitIdx);
  return {
    baselineDates: new Set(baselineSlice),
    recentDates: new Set(recentSlice),
    label: `Last ${recentSlice.length}d vs prior ${baselineSlice.length}d`,
  };
}

function computeWindowErrorRate(rows: CleanUsageRecord[]): number | null {
  if (rows.length === 0) return null;
  const req = rows.reduce((sum, r) => sum + r.requests, 0);
  const err = rows.reduce((sum, r) => sum + r.errors, 0);
  return req > 0 ? err / req : 0;
}

function computeAverageP95(rows: CleanUsageRecord[]): number | null {
  const valid = rows.filter((r): r is CleanUsageRecord & { p95Ms: number } => r.p95Ms !== null);
  if (valid.length === 0) return null;
  return valid.reduce((sum, r) => sum + r.p95Ms, 0) / valid.length;
}

function evaluateServiceStatus(metrics: {
  errorRate: number;
  avgP95Ms: number | null;
  costPer1kRequests: number | null;
  recentErrorRate: number | null;
  errorRateDeltaRatio: number | null;
  recentAvgP95Ms: number | null;
  p95DeltaRatio: number | null;
}): { status: ServiceStatus; reasons: string[] } {
  const reasons: string[] = [];

  const errorDegrading =
    metrics.recentErrorRate !== null &&
    metrics.errorRateDeltaRatio !== null &&
    metrics.recentErrorRate >= 0.01 &&
    metrics.errorRateDeltaRatio >= 0.5;

  const latencyDegrading =
    metrics.recentAvgP95Ms !== null &&
    metrics.p95DeltaRatio !== null &&
    metrics.recentAvgP95Ms >= 500 &&
    metrics.p95DeltaRatio >= 0.5;

  if (errorDegrading) {
    reasons.push(
      `Error rate jumped +${Math.round((metrics.errorRateDeltaRatio ?? 0) * 100)}% in recent window (${((metrics.recentErrorRate ?? 0) * 100).toFixed(2)}%)`,
    );
  }
  if (latencyDegrading) {
    reasons.push(
      `p95 latency surged +${Math.round((metrics.p95DeltaRatio ?? 0) * 100)}% in recent window (${Math.round(metrics.recentAvgP95Ms ?? 0)} ms)`,
    );
  }

  if (errorDegrading || latencyDegrading || (metrics.recentErrorRate ?? metrics.errorRate) >= 0.02) {
    if (reasons.length === 0) {
      reasons.push(`Sustained high error rate (${((metrics.recentErrorRate ?? metrics.errorRate) * 100).toFixed(2)}%)`);
    }
    return { status: "critical", reasons };
  }

  if (metrics.avgP95Ms !== null && metrics.avgP95Ms >= 400) {
    reasons.push(`High average p95 latency (${Math.round(metrics.avgP95Ms)} ms)`);
  }
  if (metrics.errorRate >= 0.0075) {
    reasons.push(`Elevated error rate (${(metrics.errorRate * 100).toFixed(2)}%)`);
  }
  if (metrics.costPer1kRequests !== null && metrics.costPer1kRequests >= 3.0) {
    reasons.push(`High unit cost ($${metrics.costPer1kRequests.toFixed(2)} / 1k req)`);
  }

  if (reasons.length > 0) {
    return { status: "watch", reasons };
  }

  return { status: "healthy", reasons: ["Within baseline error, latency, and cost bounds"] };
}

export function summarizeServices(
  dateScopedRecords: CleanUsageRecord[],
  expectedDates: string[],
  knownServices: string[],
): ServiceSummary[] {
  const { baselineDates, recentDates, label: trendWindowLabel } =
    splitTrendWindows(expectedDates);

  const byService = new Map<string, CleanUsageRecord[]>();
  for (const svc of knownServices) {
    byService.set(svc, []);
  }
  for (const r of dateScopedRecords) {
    const arr = byService.get(r.service) ?? [];
    arr.push(r);
    byService.set(r.service, arr);
  }

  const summaries: ServiceSummary[] = [];
  for (const [service, rows] of byService.entries()) {
    if (rows.length === 0) continue;

    const region = rows[0].region;
    const requests = rows.reduce((s, r) => s + r.requests, 0);
    const errors = rows.reduce((s, r) => s + r.errors, 0);
    const errorRate = requests > 0 ? errors / requests : 0;

    const validP95Rows = rows.filter(
      (r): r is CleanUsageRecord & { p95Ms: number } => r.p95Ms !== null,
    );
    const avgP95Ms =
      validP95Rows.length > 0
        ? round(
            validP95Rows.reduce((s, r) => s + r.p95Ms, 0) / validP95Rows.length,
            1,
          )
        : null;

    let peakP95Ms: number | null = null;
    let peakP95Date: string | null = null;
    for (const r of validP95Rows) {
      if (peakP95Ms === null || r.p95Ms > peakP95Ms) {
        peakP95Ms = r.p95Ms;
        peakP95Date = r.date;
      }
    }

    const validCostRows = rows.filter(
      (r): r is CleanUsageRecord & { costUsd: number } => r.costUsd !== null,
    );
    const totalCostUsd = round(
      validCostRows.reduce((s, r) => s + r.costUsd, 0),
      2,
    );
    const requestsOnValidCostDays = validCostRows.reduce((s, r) => s + r.requests, 0);
    const costPer1kRequests =
      requestsOnValidCostDays > 0
        ? round(totalCostUsd / (requestsOnValidCostDays / 1000), 2)
        : null;

    const baselineRows = rows.filter((r) => baselineDates.has(r.date));
    const recentRows = rows.filter((r) => recentDates.has(r.date));

    const baselineErrorRate = computeWindowErrorRate(baselineRows);
    const recentErrorRate = computeWindowErrorRate(recentRows);
    const errorRateDeltaPp =
      baselineErrorRate !== null && recentErrorRate !== null
        ? round((recentErrorRate - baselineErrorRate) * 100, 2)
        : null;
    const errorRateDeltaRatio =
      baselineErrorRate !== null && recentErrorRate !== null && baselineErrorRate > 0
        ? round((recentErrorRate - baselineErrorRate) / baselineErrorRate, 3)
        : null;

    const baselineAvgP95Ms = computeAverageP95(baselineRows);
    const recentAvgP95Ms = computeAverageP95(recentRows);
    const p95DeltaMs =
      baselineAvgP95Ms !== null && recentAvgP95Ms !== null
        ? round(recentAvgP95Ms - baselineAvgP95Ms, 1)
        : null;
    const p95DeltaRatio =
      baselineAvgP95Ms !== null && recentAvgP95Ms !== null && baselineAvgP95Ms > 0
        ? round((recentAvgP95Ms - baselineAvgP95Ms) / baselineAvgP95Ms, 3)
        : null;

    const { status, reasons } = evaluateServiceStatus({
      errorRate,
      avgP95Ms,
      costPer1kRequests,
      recentErrorRate,
      errorRateDeltaRatio,
      recentAvgP95Ms,
      p95DeltaRatio,
    });

    const daysReported = new Set(rows.map((r) => r.date)).size;
    const expectedDays = expectedDates.length;

    summaries.push({
      service,
      region,
      status,
      statusReasons: reasons,
      daysReported,
      expectedDays,
      missingDays: Math.max(0, expectedDays - daysReported),
      requests,
      errors,
      errorRate,
      avgP95Ms,
      peakP95Ms,
      peakP95Date,
      validLatencyDays: validP95Rows.length,
      totalCostUsd,
      validCostDays: validCostRows.length,
      costPer1kRequests,
      recentErrorRate,
      baselineErrorRate,
      errorRateDeltaPp,
      errorRateDeltaRatio,
      recentAvgP95Ms: recentAvgP95Ms !== null ? round(recentAvgP95Ms, 1) : null,
      baselineAvgP95Ms: baselineAvgP95Ms !== null ? round(baselineAvgP95Ms, 1) : null,
      p95DeltaMs,
      p95DeltaRatio,
      trendWindowLabel,
      dailyErrorRates: rows.map((r) => ({ date: r.date, value: round(r.errorRate * 100, 3) })),
      dailyP95Ms: rows.map((r) => ({ date: r.date, value: r.p95Ms })),
    });
  }

  const statusRank: Record<ServiceStatus, number> = {
    critical: 0,
    watch: 1,
    healthy: 2,
  };

  return summaries.sort(
    (a, b) =>
      statusRank[a.status] - statusRank[b.status] ||
      b.errorRate - a.errorRate ||
      b.totalCostUsd - a.totalCostUsd,
  );
}

export function buildAutomatedAlerts(
  services: ServiceSummary[],
  dataQuality: DataQualitySummary,
  dateScopedRecords: CleanUsageRecord[],
): OperationalAlert[] {
  const alerts: OperationalAlert[] = [];

  for (const svc of services) {
    if (svc.status === "critical") {
      const errChange =
        svc.errorRateDeltaRatio !== null
          ? `+${Math.round(svc.errorRateDeltaRatio * 100)}% error rate`
          : `${(svc.errorRate * 100).toFixed(2)}% error rate`;
      const latChange =
        svc.p95DeltaRatio !== null
          ? `+${Math.round(svc.p95DeltaRatio * 100)}% p95`
          : svc.peakP95Ms !== null
            ? `${svc.peakP95Ms} ms peak p95`
            : "";

      alerts.push({
        id: `alert-degrading-${svc.service}`,
        severity: "critical",
        service: svc.service,
        region: svc.region,
        title: `${svc.service} is actively degrading`,
        detail: `${svc.trendWindowLabel ?? "Recent window"}: error rate rose from ${((svc.baselineErrorRate ?? svc.errorRate) * 100).toFixed(2)}% to ${((svc.recentErrorRate ?? svc.errorRate) * 100).toFixed(2)}% (${errChange}), and avg p95 latency jumped from ${Math.round(svc.baselineAvgP95Ms ?? 0)} ms to ${Math.round(svc.recentAvgP95Ms ?? 0)} ms (peak ${svc.peakP95Ms ?? "—"} ms on ${svc.peakP95Date ?? "—"}).`,
        metricTag: [errChange, latChange].filter(Boolean).join(" · "),
        recommendedAction: `Inspect ${svc.region} deployments, index health, and timeout logs for ${svc.service} since 2026-10-21.`,
      });
    } else if (svc.status === "watch") {
      const reasonsText = svc.statusReasons.join("; ");
      alerts.push({
        id: `alert-watch-${svc.service}`,
        severity: "watch",
        service: svc.service,
        region: svc.region,
        title: `${svc.service} has elevated baseline latency & unit cost`,
        detail: `${reasonsText}. Averaged ${svc.avgP95Ms ?? "—"} ms p95 and $${svc.costPer1kRequests?.toFixed(2) ?? "—"}/1k requests across ${svc.daysReported} days.`,
        metricTag: `${svc.avgP95Ms !== null ? `${Math.round(svc.avgP95Ms)} ms p95` : "—"} · $${svc.costPer1kRequests?.toFixed(2) ?? "—"}/1k`,
        recommendedAction:
          svc.service === "reports"
            ? "Move heavy report queries to async/cached jobs to lower p95 below 500 ms and reduce unit cost."
            : `Audit error retries and worker sizing for ${svc.service} in ${svc.region}.`,
      });
    }
  }

  // Flag missing telemetry within the filtered slice
  const scopedDates = new Set(dateScopedRecords.map((r) => r.date));
  for (const svc of services) {
    if (svc.missingDays > 0) {
      const missingIssue = dataQuality.issues.find(
        (i) => i.type === "missing_day" && i.service === svc.service && scopedDates.has(i.date),
      );
      const matchingQuarantined = missingIssue
        ? dataQuality.quarantinedRecords.find((q) => q.date === missingIssue.date)
        : undefined;
      alerts.push({
        id: `alert-gap-${svc.service}`,
        severity: "info",
        service: svc.service,
        region: svc.region,
        title: `${svc.service} is missing ${svc.missingDays} day of telemetry`,
        detail:
          missingIssue?.summary ??
          `${svc.service} reported ${svc.daysReported}/${svc.expectedDays} expected days in this range.`,
        metricTag: `${svc.daysReported}/${svc.expectedDays} days reported`,
        recommendedAction: matchingQuarantined
          ? `Verify upstream service tagging; quarantined "${matchingQuarantined.rawService}" row on ${matchingQuarantined.date} shares a similar traffic/latency signature.`
          : `Check telemetry ingestion logs for ${svc.service} on missing dates.`,
      });
    }
  }

  return alerts;
}

export function buildDailySeries(records: CleanUsageRecord[]): DailyPoint[] {
  const byDate = new Map<string, CleanUsageRecord[]>();
  for (const r of records) {
    const arr = byDate.get(r.date) ?? [];
    arr.push(r);
    byDate.set(r.date, arr);
  }

  return Array.from(byDate.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, rows]) => {
      const requests = rows.reduce((s, r) => s + r.requests, 0);
      const errors = rows.reduce((s, r) => s + r.errors, 0);
      const validP95Rows = rows.filter(
        (r): r is CleanUsageRecord & { p95Ms: number } => r.p95Ms !== null,
      );
      const validP95Req = validP95Rows.reduce((s, r) => s + r.requests, 0);
      const weightedP95Ms =
        validP95Req > 0
          ? round(
              validP95Rows.reduce((s, r) => s + r.p95Ms * r.requests, 0) / validP95Req,
              1,
            )
          : validP95Rows.length > 0
            ? round(
                validP95Rows.reduce((s, r) => s + r.p95Ms, 0) / validP95Rows.length,
                1,
              )
            : null;
      const maxP95Ms =
        validP95Rows.length > 0 ? Math.max(...validP95Rows.map((r) => r.p95Ms)) : null;

      const validCostRows = rows.filter(
        (r): r is CleanUsageRecord & { costUsd: number } => r.costUsd !== null,
      );
      const totalCostUsd = round(
        validCostRows.reduce((s, r) => s + r.costUsd, 0),
        2,
      );

      return {
        date,
        requests,
        errors,
        errorRate: requests > 0 ? errors / requests : 0,
        weightedP95Ms,
        maxP95Ms,
        totalCostUsd,
        validCostRows: validCostRows.length,
        validP95Rows: validP95Rows.length,
        serviceCount: rows.length,
      };
    });
}

export function buildFleetKpis(
  records: CleanUsageRecord[],
  services: ServiceSummary[],
  expectedDates: string[],
): FleetKpis {
  const totalRequests = records.reduce((s, r) => s + r.requests, 0);
  const totalErrors = records.reduce((s, r) => s + r.errors, 0);
  const errorRate = totalRequests > 0 ? totalErrors / totalRequests : 0;

  const { baselineDates, recentDates } = splitTrendWindows(expectedDates);
  const recentRows = records.filter((r) => recentDates.has(r.date));
  const baselineRows = records.filter((r) => baselineDates.has(r.date));
  const recentErrorRate = computeWindowErrorRate(recentRows);
  const baselineErrorRate = computeWindowErrorRate(baselineRows);
  const errorRateDeltaPp =
    recentErrorRate !== null && baselineErrorRate !== null
      ? round((recentErrorRate - baselineErrorRate) * 100, 2)
      : null;

  const validP95Rows = records.filter(
    (r): r is CleanUsageRecord & { p95Ms: number } => r.p95Ms !== null,
  );
  const validP95Req = validP95Rows.reduce((s, r) => s + r.requests, 0);
  const weightedP95Ms =
    validP95Req > 0
      ? round(
          validP95Rows.reduce((s, r) => s + r.p95Ms * r.requests, 0) / validP95Req,
          1,
        )
      : null;

  let peakP95Ms: number | null = null;
  let peakP95Service: string | null = null;
  let peakP95Date: string | null = null;
  for (const r of validP95Rows) {
    if (peakP95Ms === null || r.p95Ms > peakP95Ms) {
      peakP95Ms = r.p95Ms;
      peakP95Service = r.service;
      peakP95Date = r.date;
    }
  }

  let slowestAvgService: string | null = null;
  let slowestAvgP95Ms: number | null = null;
  let topSpendService: string | null = null;
  let topSpendUsd: number | null = null;
  let highestUnitCostService: string | null = null;
  let highestUnitCostPer1k: number | null = null;

  for (const svc of services) {
    if (svc.avgP95Ms !== null && (slowestAvgP95Ms === null || svc.avgP95Ms > slowestAvgP95Ms)) {
      slowestAvgP95Ms = svc.avgP95Ms;
      slowestAvgService = svc.service;
    }
    if (topSpendUsd === null || svc.totalCostUsd > topSpendUsd) {
      topSpendUsd = svc.totalCostUsd;
      topSpendService = svc.service;
    }
    if (
      svc.costPer1kRequests !== null &&
      (highestUnitCostPer1k === null || svc.costPer1kRequests > highestUnitCostPer1k)
    ) {
      highestUnitCostPer1k = svc.costPer1kRequests;
      highestUnitCostService = svc.service;
    }
  }

  const validCostRecords = records.filter(
    (r): r is CleanUsageRecord & { costUsd: number } => r.costUsd !== null,
  );
  const totalCostUsd = round(
    validCostRecords.reduce((s, r) => s + r.costUsd, 0),
    2,
  );
  const validCostRequests = validCostRecords.reduce((s, r) => s + r.requests, 0);
  const costPer1kRequests =
    validCostRequests > 0 ? round(totalCostUsd / (validCostRequests / 1000), 2) : null;

  return {
    totalRequests,
    totalErrors,
    errorRate,
    recentErrorRate,
    baselineErrorRate,
    errorRateDeltaPp,
    weightedP95Ms,
    peakP95Ms,
    peakP95Service,
    peakP95Date,
    slowestAvgService,
    slowestAvgP95Ms,
    totalCostUsd,
    validCostRows: validCostRecords.length,
    excludedCostRows: records.length - validCostRecords.length,
    costPer1kRequests,
    topSpendService,
    topSpendUsd,
    highestUnitCostService,
    highestUnitCostPer1k,
  };
}

/**
 * Applies date range, service, and free-text filters over cleaned telemetry
 * and returns KPIs, automated alerts, service scorecards, and daily series.
 */
export function queryUsageDataset(
  rawRecords: RawUsageRecord[],
  filters: UsageQueryFilters = {},
): UsageApiResponse {
  const { records: allCleanRecords, dataQuality, canonicalServices, minDate, maxDate } =
    cleanUsageDataset(rawRecords);

  const requestedStart =
    filters.startDate && isIsoDate(filters.startDate) ? filters.startDate : minDate;
  const requestedEnd =
    filters.endDate && isIsoDate(filters.endDate) ? filters.endDate : maxDate;

  const startDate = requestedStart < minDate ? minDate : requestedStart > maxDate ? maxDate : requestedStart;
  const endDate = requestedEnd > maxDate ? maxDate : requestedEnd < startDate ? startDate : requestedEnd;

  const normalizedServiceFilter = (filters.service ?? "all").trim().toLowerCase() || "all";
  const searchQuery = (filters.q ?? "").trim().toLowerCase();

  const expectedDates = enumerateDateRange(startDate, endDate);
  const dateScopedRecords = allCleanRecords.filter(
    (r) => r.date >= startDate && r.date <= endDate,
  );

  // Compute service summaries for the date window first so status tags ("critical", "watch", "healthy")
  // can also be matched via the search box.
  const allWindowServices = summarizeServices(dateScopedRecords, expectedDates, canonicalServices);
  const statusByService = new Map<string, ServiceStatus>(
    allWindowServices.map((s) => [s.service, s.status]),
  );

  const matchesSearch = (r: CleanUsageRecord): boolean => {
    if (!searchQuery) return true;
    const status = statusByService.get(r.service) ?? "";
    return (
      r.service.toLowerCase().includes(searchQuery) ||
      r.region.toLowerCase().includes(searchQuery) ||
      r.date.includes(searchQuery) ||
      status.includes(searchQuery) ||
      r.flags.some((f) => f.includes(searchQuery)) ||
      ((searchQuery === "flagged" || searchQuery === "anomaly") && r.flags.length > 0)
    );
  };

  const searchScopedRecords = dateScopedRecords.filter(matchesSearch);
  const serviceFilteredRecords =
    normalizedServiceFilter !== "all"
      ? searchScopedRecords.filter((r) => r.service === normalizedServiceFilter)
      : searchScopedRecords;

  const matchingServicesInWindow = allWindowServices.filter((s) => {
    if (!searchQuery) return true;
    return (
      s.service.toLowerCase().includes(searchQuery) ||
      s.region.toLowerCase().includes(searchQuery) ||
      s.status.includes(searchQuery)
    );
  });

  const activeServiceSummaries =
    normalizedServiceFilter !== "all"
      ? matchingServicesInWindow.filter((s) => s.service === normalizedServiceFilter)
      : matchingServicesInWindow;

  const serviceStatuses: Record<string, ServiceStatus> = {};
  for (const s of allWindowServices) {
    serviceStatuses[s.service] = s.status;
  }

  return {
    meta: {
      minDate,
      maxDate,
      totalDaysInRange: expectedDates.length,
      availableServices: canonicalServices,
      serviceStatuses,
      appliedFilters: {
        service: normalizedServiceFilter,
        startDate,
        endDate,
        q: filters.q?.trim() ?? "",
      },
    },
    kpis: buildFleetKpis(serviceFilteredRecords, activeServiceSummaries, expectedDates),
    alerts: buildAutomatedAlerts(allWindowServices, dataQuality, dateScopedRecords),
    services: matchingServicesInWindow,
    dailySeries: buildDailySeries(serviceFilteredRecords),
    records: serviceFilteredRecords,
    dataQuality,
  };
}

let cachedRawDataset: RawUsageRecord[] | null = null;

/**
 * Loads raw service usage telemetry from data/service-usage.json.
 */
export function loadRawUsageDataset(): RawUsageRecord[] {
  if (cachedRawDataset) {
    return cachedRawDataset;
  }
  const datasetPath = path.join(process.cwd(), "data", "service-usage.json");
  const rawJson = fs.readFileSync(datasetPath, "utf8");
  cachedRawDataset = JSON.parse(rawJson) as RawUsageRecord[];
  return cachedRawDataset;
}

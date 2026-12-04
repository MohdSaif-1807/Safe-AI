export interface RawUsageRecord {
  date: string;
  service: string;
  region: string;
  requests: number;
  errors: number;
  p95_ms: number | null;
  cost_usd: number;
}

export type RecordFlag =
  | "missing_p95"
  | "negative_cost"
  | "out_of_order"
  | "casing_normalized";

export interface CleanUsageRecord {
  id: string;
  date: string;
  service: string;
  region: string;
  requests: number;
  errors: number;
  errorRate: number;
  p95Ms: number | null;
  costUsd: number | null;
  rawCostUsd: number;
  flags: RecordFlag[];
}

export type DataQualityIssueType =
  | "duplicate_row"
  | "casing_collision"
  | "negative_cost"
  | "missing_p95"
  | "missing_day"
  | "out_of_order";

export interface DataQualityIssue {
  id: string;
  type: DataQualityIssueType;
  severity: "high" | "medium" | "low";
  date: string;
  service: string;
  summary: string;
  resolution: string;
}

export interface QuarantinedRecord {
  date: string;
  rawService: string;
  normalizedService: string;
  region: string;
  requests: number;
  errors: number;
  p95Ms: number | null;
  costUsd: number;
  reason: string;
}

export interface DataQualitySummary {
  rawCount: number;
  cleanCount: number;
  duplicatesRemoved: number;
  quarantinedCount: number;
  negativeCostsExcluded: number;
  missingLatencyCount: number;
  missingServiceDays: number;
  outOfOrderFixed: number;
  issues: DataQualityIssue[];
  quarantinedRecords: QuarantinedRecord[];
}

export type ServiceStatus = "critical" | "watch" | "healthy";

export interface ServiceSummary {
  service: string;
  region: string;
  status: ServiceStatus;
  statusReasons: string[];
  daysReported: number;
  expectedDays: number;
  missingDays: number;
  requests: number;
  errors: number;
  errorRate: number;
  avgP95Ms: number | null;
  peakP95Ms: number | null;
  peakP95Date: string | null;
  validLatencyDays: number;
  totalCostUsd: number;
  validCostDays: number;
  costPer1kRequests: number | null;
  recentErrorRate: number | null;
  baselineErrorRate: number | null;
  errorRateDeltaPp: number | null;
  errorRateDeltaRatio: number | null;
  recentAvgP95Ms: number | null;
  baselineAvgP95Ms: number | null;
  p95DeltaMs: number | null;
  p95DeltaRatio: number | null;
  trendWindowLabel: string | null;
  dailyErrorRates: Array<{ date: string; value: number }>;
  dailyP95Ms: Array<{ date: string; value: number | null }>;
}

export interface DailyPoint {
  date: string;
  requests: number;
  errors: number;
  errorRate: number;
  weightedP95Ms: number | null;
  maxP95Ms: number | null;
  totalCostUsd: number;
  validCostRows: number;
  validP95Rows: number;
  serviceCount: number;
}

export interface OperationalAlert {
  id: string;
  severity: "critical" | "watch" | "info";
  service: string;
  region: string;
  title: string;
  detail: string;
  metricTag: string;
  recommendedAction: string;
}

export interface FleetKpis {
  totalRequests: number;
  totalErrors: number;
  errorRate: number;
  recentErrorRate: number | null;
  baselineErrorRate: number | null;
  errorRateDeltaPp: number | null;
  weightedP95Ms: number | null;
  peakP95Ms: number | null;
  peakP95Service: string | null;
  peakP95Date: string | null;
  slowestAvgService: string | null;
  slowestAvgP95Ms: number | null;
  totalCostUsd: number;
  validCostRows: number;
  excludedCostRows: number;
  costPer1kRequests: number | null;
  topSpendService: string | null;
  topSpendUsd: number | null;
  highestUnitCostService: string | null;
  highestUnitCostPer1k: number | null;
}

export interface UsageQueryFilters {
  service?: string;
  startDate?: string;
  endDate?: string;
  q?: string;
}

export interface UsageApiResponse {
  meta: {
    minDate: string;
    maxDate: string;
    totalDaysInRange: number;
    availableServices: string[];
    serviceStatuses: Record<string, ServiceStatus>;
    appliedFilters: {
      service: string;
      startDate: string;
      endDate: string;
      q: string;
    };
  };
  kpis: FleetKpis;
  alerts: OperationalAlert[];
  services: ServiceSummary[];
  dailySeries: DailyPoint[];
  records: CleanUsageRecord[];
  dataQuality: DataQualitySummary;
}

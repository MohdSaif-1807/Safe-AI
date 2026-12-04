import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import {
  cleanUsageDataset,
  loadRawUsageDataset,
  queryUsageDataset,
} from "@/lib/usage-pipeline";
import type { RawUsageRecord } from "@/lib/types";
import { GET } from "@/app/api/usage/route";

describe("cleanUsageDataset (rough edge handling)", () => {
  it("deduplicates exact duplicate rows without double-counting", () => {
    const sample: RawUsageRecord[] = [
      {
        date: "2026-10-12",
        service: "payments-api",
        region: "ap-south-1",
        requests: 92895,
        errors: 280,
        p95_ms: 167,
        cost_usd: 92.04,
      },
      {
        date: "2026-10-12",
        service: "payments-api",
        region: "ap-south-1",
        requests: 92895,
        errors: 280,
        p95_ms: 167,
        cost_usd: 92.04,
      },
    ];

    const result = cleanUsageDataset(sample);
    expect(result.records).toHaveLength(1);
    expect(result.records[0].requests).toBe(92895);
    expect(result.dataQuality.duplicatesRemoved).toBe(1);
    expect(result.dataQuality.quarantinedCount).toBe(0);
  });

  it("quarantines casing collisions that carry non-identical metrics instead of overwriting or summing", () => {
    const sample: RawUsageRecord[] = [
      {
        date: "2026-10-19",
        service: "payments-api",
        region: "ap-south-1",
        requests: 95398,
        errors: 445,
        p95_ms: 183,
        cost_usd: 96.98,
      },
      {
        date: "2026-10-19",
        service: "Payments-API",
        region: "ap-south-1",
        requests: 588035,
        errors: 737,
        p95_ms: 46,
        cost_usd: 147.03,
      },
    ];

    const result = cleanUsageDataset(sample);
    expect(result.records).toHaveLength(1);
    expect(result.records[0].service).toBe("payments-api");
    expect(result.records[0].requests).toBe(95398);
    expect(result.dataQuality.quarantinedCount).toBe(1);
    expect(result.dataQuality.quarantinedRecords[0].rawService).toBe("Payments-API");
    expect(result.dataQuality.issues.some((i) => i.type === "casing_collision")).toBe(true);
  });

  it("excludes negative costs from spend while keeping request/latency telemetry, and keeps null p95 as null", () => {
    const sample: RawUsageRecord[] = [
      {
        date: "2026-10-05",
        service: "media-resize",
        region: "us-east-1",
        requests: 56975,
        errors: 584,
        p95_ms: null,
        cost_usd: 76.88,
      },
      {
        date: "2026-10-06",
        service: "media-resize",
        region: "us-east-1",
        requests: 50000,
        errors: 500,
        p95_ms: 400,
        cost_usd: 70.0,
      },
      {
        date: "2026-10-09",
        service: "search",
        region: "ap-southeast-1",
        requests: 200000,
        errors: 1000,
        p95_ms: 250,
        cost_usd: -130.28,
      },
      {
        date: "2026-10-10",
        service: "search",
        region: "ap-southeast-1",
        requests: 100000,
        errors: 500,
        p95_ms: 230,
        cost_usd: 50.0,
      },
    ];

    const res = queryUsageDataset(sample);
    const media = res.services.find((s) => s.service === "media-resize");
    const search = res.services.find((s) => s.service === "search");

    // null p95 must NOT be coerced to 0
    expect(media?.avgP95Ms).toBe(400);
    expect(media?.validLatencyDays).toBe(1);

    // negative cost must NOT subtract from totalCostUsd or skew costPer1kRequests
    expect(search?.totalCostUsd).toBe(50.0);
    expect(search?.validCostDays).toBe(1);
    expect(search?.costPer1kRequests).toBe(0.5);
    expect(search?.requests).toBe(300000);
    expect(res.dataQuality.negativeCostsExcluded).toBe(1);
    expect(res.dataQuality.missingLatencyCount).toBe(1);
  });

  it("sorts out-of-order records chronologically", () => {
    const sample: RawUsageRecord[] = [
      {
        date: "2026-10-26",
        service: "ledger",
        region: "ap-south-1",
        requests: 71946,
        errors: 127,
        p95_ms: 168,
        cost_usd: 64.31,
      },
      {
        date: "2026-10-25",
        service: "ledger",
        region: "ap-south-1",
        requests: 43261,
        errors: 109,
        p95_ms: 141,
        cost_usd: 39.57,
      },
    ];

    const res = cleanUsageDataset(sample);
    expect(res.records.map((r) => r.date)).toEqual(["2026-10-25", "2026-10-26"]);
    expect(res.dataQuality.outOfOrderFixed).toBe(1);
  });
});

describe("production service-usage.json analytics and API route", () => {
  it("cleans all rough edges in the full dataset and flags search as degrading", () => {
    const raw = loadRawUsageDataset();
    expect(raw).toHaveLength(241);

    const result = queryUsageDataset(raw);
    expect(result.meta.availableServices).toHaveLength(8);
    expect(result.dataQuality.cleanCount).toBe(239);
    expect(result.dataQuality.duplicatesRemoved).toBe(1);
    expect(result.dataQuality.quarantinedCount).toBe(1);
    expect(result.dataQuality.negativeCostsExcluded).toBe(1);
    expect(result.dataQuality.missingLatencyCount).toBe(2);
    expect(result.dataQuality.missingServiceDays).toBe(1);
    expect(result.dataQuality.outOfOrderFixed).toBe(1);

    const search = result.services.find((s) => s.service === "search");
    expect(search?.status).toBe("critical");
    expect(search?.peakP95Ms).toBe(1389);
    expect(result.alerts.some((a) => a.service === "search" && a.severity === "critical")).toBe(
      true,
    );

    const webGateway = result.services.find((s) => s.service === "web-gateway");
    expect(webGateway?.daysReported).toBe(29);
    expect(webGateway?.missingDays).toBe(1);
  });

  it("supports service, date range, and search query filters via GET /api/usage", async () => {
    const req = new NextRequest(
      "http://localhost:3000/api/usage?service=search&startDate=2026-10-24&endDate=2026-10-30&q=ap-southeast-1",
    );
    const response = await GET(req);
    expect(response.status).toBe(200);

    const body = await response.json();
    expect(body.records).toHaveLength(7);
    expect(body.records.every((r: { service: string }) => r.service === "search")).toBe(true);
    expect(body.meta.totalDaysInRange).toBe(7);
    expect(body.kpis.peakP95Ms).toBe(1389);
  });

  it("supports status and anomaly search keywords and handles unknown services safely", () => {
    const raw = loadRawUsageDataset();

    const criticalRes = queryUsageDataset(raw, { q: "critical" });
    expect(criticalRes.services.map((s) => s.service)).toEqual(["search"]);
    expect(criticalRes.records).toHaveLength(30);

    const flaggedRes = queryUsageDataset(raw, { q: "flagged" });
    expect(flaggedRes.records.length).toBe(4);
    expect(flaggedRes.records.some((r) => r.flags.includes("negative_cost"))).toBe(true);
    expect(flaggedRes.records.some((r) => r.flags.includes("missing_p95"))).toBe(true);
    expect(flaggedRes.records.some((r) => r.flags.includes("out_of_order"))).toBe(true);

    const emptyRes = queryUsageDataset(raw, { service: "non-existent" });
    expect(emptyRes.records).toHaveLength(0);
    expect(emptyRes.kpis.totalRequests).toBe(0);
    expect(emptyRes.kpis.errorRate).toBe(0);
    expect(emptyRes.kpis.weightedP95Ms).toBeNull();
  });
});

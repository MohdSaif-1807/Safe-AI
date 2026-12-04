import { NextRequest, NextResponse } from "next/server";
import { loadRawUsageDataset, queryUsageDataset } from "@/lib/usage-pipeline";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const { searchParams } = request.nextUrl;
    const service = searchParams.get("service") ?? undefined;
    const startDate = searchParams.get("startDate") ?? undefined;
    const endDate = searchParams.get("endDate") ?? undefined;
    const q = searchParams.get("q") ?? undefined;

    const rawRecords = loadRawUsageDataset();
    const payload = queryUsageDataset(rawRecords, {
      service,
      startDate,
      endDate,
      q,
    });

    return NextResponse.json(payload, { status: 200 });
  } catch (error) {
    console.error("Failed to serve usage data:", error);
    return NextResponse.json(
      { error: "Unable to load or process service usage dataset." },
      { status: 500 },
    );
  }
}

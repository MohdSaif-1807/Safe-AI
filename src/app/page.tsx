import { DashboardClient } from "@/components/DashboardClient";
import { loadRawUsageDataset, queryUsageDataset } from "@/lib/usage-pipeline";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const rawRecords = loadRawUsageDataset();
  const initialData = queryUsageDataset(rawRecords);

  return (
    <main className="min-h-screen bg-slate-50">
      <DashboardClient initialData={initialData} />
    </main>
  );
}

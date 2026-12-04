import { ArrowRight, Flame, Info, ShieldAlert } from "lucide-react";
import type { OperationalAlert } from "@/lib/types";

interface AlertsBannerProps {
  alerts: OperationalAlert[];
  selectedService: string;
  onSelectService: (service: string) => void;
  onOpenAudit: () => void;
}

export function AlertsBanner({
  alerts,
  selectedService,
  onSelectService,
  onOpenAudit,
}: AlertsBannerProps) {
  if (alerts.length === 0) return null;

  return (
    <section aria-label="Automated morning triage alerts" className="space-y-2.5">
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold tracking-wider text-slate-500 uppercase">
          Automated Triage · Detected Signals ({alerts.length})
        </h2>
        <span className="text-xs text-slate-500">
          Click any finding to isolate that service or inspect the telemetry gap
        </span>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {alerts.map((alert) => {
          const isCritical = alert.severity === "critical";
          const isWatch = alert.severity === "watch";
          const isGap = alert.severity === "info";
          const isActive = selectedService === alert.service;

          const containerStyle = isCritical
            ? "border-rose-200 bg-rose-50/70"
            : isWatch
              ? "border-amber-200 bg-amber-50/60"
              : "border-sky-200 bg-sky-50/60";

          const badgeStyle = isCritical
            ? "bg-rose-600 text-white"
            : isWatch
              ? "bg-amber-600 text-white"
              : "bg-sky-700 text-white";

          const Icon = isCritical ? Flame : isWatch ? ShieldAlert : Info;

          return (
            <div
              key={alert.id}
              className={`flex flex-col justify-between rounded-xl border p-4 transition ${containerStyle} ${
                isActive ? "ring-2 ring-slate-900/80" : ""
              }`}
            >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${badgeStyle}`}
                    >
                      <Icon className="h-3 w-3" aria-hidden="true" />
                      {alert.severity === "info" ? "Coverage Gap" : alert.severity}
                    </span>
                    <span className="text-xs font-medium text-slate-500">{alert.region}</span>
                  </div>
                  <span className="rounded-md bg-white/80 px-2 py-0.5 text-xs font-medium text-slate-700 ring-1 ring-slate-200/80 tabular-nums">
                    {alert.metricTag}
                  </span>
                </div>

                <h3 className="mt-2.5 text-sm font-semibold text-slate-900">{alert.title}</h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-700">{alert.detail}</p>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-900/10 pt-2.5 text-xs">
                <span className="text-slate-600">
                  <strong className="font-medium text-slate-800">Next:</strong>{" "}
                  {alert.recommendedAction}
                </span>
                <div className="flex items-center gap-2">
                  {isGap && (
                    <button
                      type="button"
                      onClick={onOpenAudit}
                      className="cursor-pointer rounded-md bg-white px-2.5 py-1 text-xs font-medium text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50"
                    >
                      View Audit
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      onSelectService(selectedService === alert.service ? "all" : alert.service)
                    }
                    className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-slate-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-800"
                  >
                    {isActive ? "Clear Filter" : `Isolate ${alert.service}`}
                    <ArrowRight className="h-3 w-3" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

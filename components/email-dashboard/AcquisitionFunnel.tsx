"use client";

type FunnelStep = {
  label: string;
  value: number;
};

export function AcquisitionFunnel({
  steps,
  contacted,
}: {
  steps: FunnelStep[];
  contacted: number;
}) {
  return (
    <div className="space-y-4">
      {steps.map((step) => {
        const pct = contacted > 0 ? Math.min(100, (step.value / contacted) * 100) : 0;
        return (
          <div key={step.label}>
            <div className="mb-1.5 flex items-center justify-between text-sm">
              <span className="font-medium text-slate-800">{step.label}</span>
              <span className="font-semibold tabular-nums text-slate-900">
                {step.value.toLocaleString()}
              </span>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-brand-main"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

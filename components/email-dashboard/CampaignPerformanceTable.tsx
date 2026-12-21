"use client";

import Link from "next/link";

type Row = {
  id: string;
  name: string;
  contacted: number;
  replies: number;
  interested: number;
  status: string;
  statusLabel: string;
};

export function CampaignPerformanceTable({ rows }: { rows: Row[] }) {
  return (
    <section className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-sm">
      <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
        <h2 className="text-base font-semibold text-slate-900">
          Campaign performance
        </h2>
        <span className="text-xs font-medium text-slate-500">
          {rows.length} campaign{rows.length === 1 ? "" : "s"}
        </span>
      </div>
      {rows.length === 0 ? (
        <p className="px-6 py-8 text-sm text-slate-500">
          No campaign activity in this range yet.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <th className="px-6 py-3">Campaign</th>
                <th className="px-6 py-3 text-right">Contacted</th>
                <th className="px-6 py-3 text-right">Replies</th>
                <th className="px-6 py-3 text-right">Interested</th>
                <th className="px-6 py-3 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((row) => (
                <tr key={row.id} className="hover:bg-slate-50/70">
                  <td className="px-6 py-4 font-medium text-slate-900">
                    <Link
                      href={`/email/campaigns/${row.id}`}
                      className="hover:text-brand-main"
                    >
                      {row.name}
                    </Link>
                  </td>
                  <td className="px-6 py-4 text-right tabular-nums text-slate-600">
                    {row.contacted.toLocaleString()}
                  </td>
                  <td className="px-6 py-4 text-right tabular-nums text-slate-600">
                    {row.replies.toLocaleString()}
                  </td>
                  <td className="px-6 py-4 text-right font-semibold tabular-nums text-slate-900">
                    {row.interested.toLocaleString()}
                  </td>
                  <td className="px-6 py-4 text-right">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        row.status === "sending"
                          ? "bg-emerald-50 text-emerald-700"
                          : row.status === "paused"
                            ? "bg-amber-50 text-amber-800"
                            : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {row.statusLabel}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

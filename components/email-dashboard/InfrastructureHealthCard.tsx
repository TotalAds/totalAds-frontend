"use client";

import Link from "next/link";
import { IconArrowRight, IconServer } from "@tabler/icons-react";

export function InfrastructureHealthCard({
  healthyMailboxes,
  totalMailboxes,
  activeIncidents,
  followUpsPending = 0,
}: {
  healthyMailboxes: number;
  totalMailboxes: number;
  activeIncidents: number;
  followUpsPending?: number;
}) {
  const healthyLabel =
    totalMailboxes === 0
      ? "No mailboxes yet"
      : `${healthyMailboxes} of ${totalMailboxes} healthy`;

  return (
    <div className="flex h-full flex-col justify-between rounded-xl border border-slate-200/80 bg-white p-6 shadow-sm">
      <div>
        <div className="mb-5 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">
            Infrastructure health
          </h2>
          <IconServer className="h-5 w-5 text-slate-400" />
        </div>
        <div className="space-y-3">
          <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-3">
            <div className="flex items-center gap-2.5">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
              <span className="text-sm font-medium text-slate-800">
                {healthyLabel}
              </span>
            </div>
          </div>
          <div
            className={`rounded-xl px-3.5 py-3 text-sm font-medium ${
              activeIncidents > 0
                ? "border border-amber-200 bg-amber-50 text-amber-900"
                : "bg-slate-50 text-slate-600"
            }`}
          >
            {activeIncidents > 0
              ? `${activeIncidents} issue${activeIncidents === 1 ? "" : "s"} need${
                  activeIncidents === 1 ? "s" : ""
                } review`
              : "No infrastructure issues"}
          </div>
          <div className="rounded-xl bg-slate-50 px-3.5 py-3 text-sm font-medium text-slate-700">
            {followUpsPending.toLocaleString()} follow-up
            {followUpsPending === 1 ? "" : "s"} pending
          </div>
        </div>
      </div>
      <Link
        href="/email/sending-accounts"
        className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-100"
      >
        View Health Center
        <IconArrowRight className="h-4 w-4" />
      </Link>
    </div>
  );
}

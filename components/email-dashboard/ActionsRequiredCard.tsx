"use client";

import Link from "next/link";
import { IconChecklist, IconMailOpened, IconAlertTriangle } from "@tabler/icons-react";

export function ActionsRequiredCard({
  repliesToReview,
  mailboxIssues,
}: {
  repliesToReview: number;
  mailboxIssues: number;
}) {
  const empty = repliesToReview === 0 && mailboxIssues === 0;
  return (
    <div className="rounded-xl border border-slate-200/80 bg-white p-6 shadow-sm">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-base font-semibold text-slate-900">Actions required</h2>
        <IconChecklist className="h-5 w-5 text-slate-400" />
      </div>
      {empty ? (
        <p className="text-sm text-slate-500">Nothing needs attention right now.</p>
      ) : (
        <ul className="space-y-3">
          {repliesToReview > 0 ? (
            <li className="flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-3">
              <div className="flex items-center gap-3">
                <IconMailOpened className="h-5 w-5 text-brand-main" />
                <span className="text-sm font-medium text-slate-800">
                  {repliesToReview} repl{repliesToReview === 1 ? "y" : "ies"} to review
                </span>
              </div>
              <Link
                href="/email/inbox?unread=true"
                className="text-xs font-semibold text-brand-main hover:underline"
              >
                Review
              </Link>
            </li>
          ) : null}
          {mailboxIssues > 0 ? (
            <li className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3">
              <div className="flex items-center gap-3">
                <IconAlertTriangle className="h-5 w-5 text-amber-600" />
                <span className="text-sm font-medium text-amber-900">
                  {mailboxIssues} mailbox issue{mailboxIssues === 1 ? "" : "s"}
                </span>
              </div>
              <Link
                href="/email/sending-accounts"
                className="text-xs font-semibold text-amber-800 hover:underline"
              >
                Resolve
              </Link>
            </li>
          ) : null}
        </ul>
      )}
    </div>
  );
}

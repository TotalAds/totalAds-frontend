"use client";

import Link from "next/link";
import { IconInbox } from "@tabler/icons-react";

import { avatarInitials, avatarTone } from "@/components/inbox/inboxUtils";

type Reply = {
  threadId: string;
  leadName: string | null;
  leadEmail: string;
  label: string;
  category?: string;
};

export function RecentRepliesCard({ replies }: { replies: Reply[] }) {
  return (
    <div className="rounded-xl border border-slate-200/80 bg-white p-6 shadow-sm">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-base font-semibold text-slate-900">Recent replies</h2>
        <IconInbox className="h-5 w-5 text-slate-400" />
      </div>
      {replies.length === 0 ? (
        <p className="text-sm text-slate-500">No qualifying replies in this range.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {replies.map((reply) => (
            <li key={reply.threadId}>
              <Link
                href={`/email/inbox?thread=${reply.threadId}`}
                className="flex items-center justify-between py-3 hover:text-brand-main"
              >
                <div className="flex items-center gap-3">
                  <div
                    className={`flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold ${avatarTone(
                      reply.leadEmail,
                    )}`}
                  >
                    {avatarInitials(reply.leadName || reply.leadEmail)}
                  </div>
                  <div className="min-w-0">
                    <span className="block truncate text-sm font-medium text-slate-800">
                      {reply.label}
                    </span>
                    {reply.category ? (
                      <span className="text-xs capitalize text-slate-500">
                        {reply.category.replace(/_/g, " ")}
                      </span>
                    ) : null}
                  </div>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

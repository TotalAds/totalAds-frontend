"use client";

import type { InboxMessage } from "@/utils/api/emailClient";

import {
  avatarInitials,
  avatarTone,
  formatAbsoluteTime,
  formatRelativeTime,
  resolveMessageBody,
} from "./inboxUtils";

type InboxEmailMessageProps = {
  message: InboxMessage;
  leadName?: string | null;
  ourDisplayName?: string | null;
  ourEmail?: string | null;
};

export default function InboxEmailMessage({
  message,
  leadName,
  ourDisplayName,
  ourEmail,
}: InboxEmailMessageProps) {
  const inbound = message.direction === "inbound";
  const when = message.receivedAt || message.sentAt || message.createdAt;
  const absolute = formatAbsoluteTime(when);
  const relative = formatRelativeTime(when);
  const body = resolveMessageBody(message.bodyText, message.bodyHtml);

  const displayName = inbound
    ? leadName || message.fromEmail
    : ourDisplayName || "You";
  const fromLine = inbound
    ? message.fromEmail
    : ourEmail || message.fromEmail;
  const toLine = inbound
    ? ourEmail
      ? `to ${ourEmail}`
      : "to me"
    : leadName
      ? `to ${leadName}`
      : message.toEmail
        ? `to ${message.toEmail}`
        : "to lead";

  const avatarSeed = inbound
    ? leadName || message.fromEmail
    : ourEmail || "you";

  return (
    <article className="border-b border-slate-100 py-6 last:border-b-0">
      <div className="flex gap-3.5">
        <div
          className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${avatarTone(
            avatarSeed,
          )}`}
          aria-hidden
        >
          {avatarInitials(displayName)}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
            <div className="min-w-0">
              <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <span className="truncate text-[15px] font-semibold text-slate-900">
                  {displayName}
                </span>
                {fromLine && fromLine !== displayName ? (
                  <span className="truncate text-xs text-slate-500">
                    &lt;{fromLine}&gt;
                  </span>
                ) : null}
              </div>
              <p className="mt-0.5 text-xs text-slate-500">{toLine}</p>
            </div>

            <div className="shrink-0 text-right text-xs text-slate-500">
              {absolute ? <span>{absolute}</span> : null}
              {relative ? (
                <span className="ml-1 text-slate-400">
                  ({relative === "just now" ? relative : `${relative} ago`})
                </span>
              ) : null}
            </div>
          </div>

          <div className="mt-4 text-[15px] leading-7 text-slate-800">
            {body.kind === "html" ? (
              <div
                className="inbox-email-body max-w-none [&_a]:text-sky-700 [&_a]:underline [&_blockquote]:my-3 [&_blockquote]:border-l-2 [&_blockquote]:border-slate-200 [&_blockquote]:pl-3 [&_blockquote]:text-slate-500 [&_img]:max-w-full [&_p]:mb-3 [&_p:last-child]:mb-0"
                dangerouslySetInnerHTML={{ __html: body.html }}
              />
            ) : body.kind === "text" ? (
              <pre className="whitespace-pre-wrap font-sans text-[15px] leading-7 text-slate-800">
                {body.text}
              </pre>
            ) : (
              <p className="text-sm text-slate-400">
                No message body was captured for this email.
              </p>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}

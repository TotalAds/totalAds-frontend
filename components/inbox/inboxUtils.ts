import type { InboxReplyCategory } from "@/utils/api/emailClient";

export const INBOX_CATEGORIES: Array<{
  id: InboxReplyCategory | "all" | "interested" | "replied";
  label: string;
}> = [
  { id: "all", label: "All" },
  { id: "interested", label: "Interested" },
  { id: "replied", label: "Replied" },
  { id: "hot", label: "Hot" },
  { id: "warm", label: "Warm" },
  { id: "ooo", label: "Out of office" },
  { id: "not_interested", label: "Not interested" },
  { id: "unsubscribe", label: "Unsubscribe" },
  { id: "other", label: "Other" },
];

export function sequenceStateLabel(
  status?: string | null,
  stoppedReason?: string | null,
): string {
  if (status === "replied") return "Sequence stopped";
  if (status === "paused" && stoppedReason === "ooo_hold") {
    return "Sequence held (out of office)";
  }
  if (status === "paused") return "Sequence paused";
  if (status === "completed") return "Sequence completed";
  if (status === "active") return "Sequence active";
  return "Sequence status unknown";
}

export function categoryLabel(category: InboxReplyCategory | string): string {
  return (
    INBOX_CATEGORIES.find((c) => c.id === category)?.label ||
    String(category).replace(/_/g, " ")
  );
}

export function categoryChipClass(category: InboxReplyCategory | string): string {
  switch (category) {
    case "hot":
      return "bg-red-50 text-red-700 border-red-200";
    case "warm":
      return "bg-amber-50 text-amber-800 border-amber-200";
    case "ooo":
      return "bg-sky-50 text-sky-700 border-sky-200";
    case "not_interested":
      return "bg-slate-100 text-slate-600 border-slate-200";
    case "unsubscribe":
      return "bg-violet-50 text-violet-700 border-violet-200";
    default:
      return "bg-zinc-50 text-zinc-600 border-zinc-200";
  }
}

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const diffMs = Date.now() - date.getTime();
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  return date.toLocaleDateString();
}

export function stripHtmlToText(html: string | null | undefined): string {
  if (!html) return "";
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<\/div>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/\s+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

export function plainPreview(
  bodyText: string | null | undefined,
  bodyHtml: string | null | undefined,
  max = 140,
): string {
  const raw =
    (bodyText && bodyText.trim()) || stripHtmlToText(bodyHtml);
  if (!raw) return "";
  return raw.length > max ? `${raw.slice(0, max)}…` : raw;
}

export type ResolvedMessageBody =
  | { kind: "html"; html: string }
  | { kind: "text"; text: string }
  | { kind: "empty" };

/** Prefer meaningful HTML; fall back to plain text when HTML is empty wrappers. */
export function resolveMessageBody(
  bodyText: string | null | undefined,
  bodyHtml: string | null | undefined,
): ResolvedMessageBody {
  const text = bodyText?.trim() || "";
  const html = bodyHtml?.trim() || "";
  const htmlAsText = stripHtmlToText(html);

  if (html && htmlAsText) {
    return { kind: "html", html };
  }
  if (text) {
    return { kind: "text", text };
  }
  if (htmlAsText) {
    return { kind: "text", text: htmlAsText };
  }
  return { kind: "empty" };
}

export function avatarInitials(nameOrEmail: string | null | undefined): string {
  const raw = (nameOrEmail || "?").trim();
  if (!raw) return "?";
  if (raw.includes("@")) {
    return raw[0]!.toUpperCase();
  }
  const parts = raw.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]![0] || ""}${parts[1]![0] || ""}`.toUpperCase();
  }
  return raw.slice(0, 2).toUpperCase();
}

export function avatarTone(seed: string): string {
  const tones = [
    "bg-rose-100 text-rose-700",
    "bg-orange-100 text-orange-700",
    "bg-amber-100 text-amber-800",
    "bg-emerald-100 text-emerald-700",
    "bg-sky-100 text-sky-700",
    "bg-indigo-100 text-indigo-700",
    "bg-violet-100 text-violet-700",
    "bg-fuchsia-100 text-fuchsia-700",
  ];
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return tones[hash % tones.length]!;
}

export function formatAbsoluteTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function sequenceStepLabel(step: {
  sequenceStepIndex: number;
  isReplyStep: boolean;
  sentAt: string | null;
  openedAt: string | null;
  readAt: string | null;
  clickedAt: string | null;
  repliedAt: string | null;
  bouncedAt: string | null;
}): string {
  const parts = [`Step ${Number(step.sequenceStepIndex) + 1}`];
  if (step.isReplyStep) parts.push("reply here");
  const events: string[] = [];
  if (step.sentAt) events.push("Sent");
  if (step.openedAt || step.readAt) events.push("Opened");
  if (step.clickedAt) events.push("Clicked");
  if (step.repliedAt) events.push("Replied");
  if (step.bouncedAt) events.push("Bounced");
  if (events.length) parts.push(events.join(" · "));
  return parts.join(" · ");
}

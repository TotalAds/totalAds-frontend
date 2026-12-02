import type { InboxReplyCategory } from "@/utils/api/emailClient";

export const INBOX_CATEGORIES: Array<{
  id: InboxReplyCategory | "all";
  label: string;
}> = [
  { id: "all", label: "All" },
  { id: "hot", label: "Hot" },
  { id: "warm", label: "Warm" },
  { id: "ooo", label: "Out of office" },
  { id: "not_interested", label: "Not interested" },
  { id: "unsubscribe", label: "Unsubscribe" },
  { id: "other", label: "Other" },
];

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

export function plainPreview(
  bodyText: string | null | undefined,
  bodyHtml: string | null | undefined,
  max = 140,
): string {
  const raw =
    (bodyText && bodyText.trim()) ||
    (bodyHtml || "")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  if (!raw) return "";
  return raw.length > max ? `${raw.slice(0, max)}…` : raw;
}

import type { InfrastructureHealthStatus, SendingAccount } from "@/utils/api/emailClient";
import type { MailboxHealth, MailboxIssue } from "./mailboxHealth";

const HEALTH_LABELS: Record<InfrastructureHealthStatus, string> = {
  healthy: "Healthy",
  warning: "Needs attention",
  critical: "Critical",
  checking: "Checking",
  unknown: "Not verified",
};
const OPERATION_LABELS: Record<string, string> = {
  active: "Active",
  manually_paused: "Paused",
  safety_paused: "Paused",
  disconnected: "Disconnected",
  deferred: "Deferred",
  error: "Error",
  paused: "Paused",
};

export type HealthFilter = "all" | "healthy" | "attention" | "unverified" | InfrastructureHealthStatus;
export type StatusFilter = "all" | "active" | "paused" | "deferred" | "disconnected" | "error";
export type SortKey = "email" | "provider" | "health" | "usage" | "status";
export type SortDir = "asc" | "desc";

export type MailboxRow = {
  account: SendingAccount;
  health?: MailboxHealth;
  status: InfrastructureHealthStatus;
  operational: string;
  issues: MailboxIssue[];
  domain: string;
  provider: string;
  sent: number;
  cap: number | null;
  usage: number;
};

export type ListFilters = {
  search: string;
  provider: string;
  health: HealthFilter;
  status: StatusFilter;
  domain: string;
};

export const PAGE_SIZES = [25, 50, 100] as const;

export function domainOf(email: string) {
  return (email.split("@").pop() || "").toLowerCase();
}

export function operationalStateOf(account: SendingAccount, health?: MailboxHealth) {
  return health?.mailbox?.operationalState ?? (account.status === "paused" ? "manually_paused" : account.status);
}

export function operationalBucket(state: string): StatusFilter {
  if (state === "manually_paused" || state === "safety_paused" || state === "paused") return "paused";
  if (state === "deferred") return "deferred";
  if (state === "disconnected") return "disconnected";
  if (state === "error") return "error";
  return "active";
}

export function issueSummary(issues: MailboxIssue[], status: InfrastructureHealthStatus) {
  if (!issues.length) {
    if (status === "unknown") return "Not verified";
    if (status === "checking") return "Checking";
    return "";
  }
  const first = issues[0].chipLabel || issues[0].title || issues[0].issue;
  return `${issues.length} issue${issues.length === 1 ? "" : "s"} · ${first}`;
}

export function summaryCounts(rows: MailboxRow[]) {
  return {
    all: rows.length,
    healthy: rows.filter((row) => row.status === "healthy").length,
    attention: rows.filter((row) => row.status === "warning" || row.status === "critical").length,
    unverified: rows.filter((row) => row.status === "unknown" || row.status === "checking").length,
    critical: rows.filter((row) => row.status === "critical").length,
  };
}

function matchesHealth(status: InfrastructureHealthStatus, filter: HealthFilter) {
  if (filter === "all") return true;
  if (filter === "attention") return status === "warning" || status === "critical";
  if (filter === "unverified") return status === "unknown" || status === "checking";
  return status === filter;
}

export function filterMailboxRows(rows: MailboxRow[], filters: ListFilters) {
  const query = filters.search.trim().toLowerCase();
  return rows.filter((row) => {
    if (!matchesHealth(row.status, filters.health)) return false;
    if (filters.provider !== "all" && row.provider !== filters.provider) return false;
    if (filters.domain !== "all" && row.domain !== filters.domain) return false;
    if (filters.status !== "all" && operationalBucket(row.operational) !== filters.status) return false;
    if (!query) return true;
    return `${row.account.email} ${row.domain} ${row.account.displayName ?? ""} ${row.provider}`.toLowerCase().includes(query);
  });
}

const HEALTH_RANK: Record<InfrastructureHealthStatus, number> = {
  critical: 0, warning: 1, checking: 2, unknown: 3, healthy: 4,
};
const STATUS_RANK: Record<string, number> = {
  error: 0, disconnected: 1, deferred: 2, paused: 3, active: 4,
};

export function sortMailboxRows(rows: MailboxRow[], key: SortKey, dir: SortDir) {
  const factor = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    let cmp = 0;
    if (key === "email") cmp = a.account.email.localeCompare(b.account.email);
    else if (key === "provider") cmp = a.provider.localeCompare(b.provider);
    else if (key === "health") cmp = HEALTH_RANK[a.status] - HEALTH_RANK[b.status];
    else if (key === "usage") cmp = a.usage - b.usage;
    else cmp = (STATUS_RANK[operationalBucket(a.operational)] ?? 5) - (STATUS_RANK[operationalBucket(b.operational)] ?? 5);
    if (cmp === 0) cmp = a.account.email.localeCompare(b.account.email);
    return cmp * factor;
  });
}

export function paginateRows<T>(rows: T[], page: number, pageSize: number) {
  const size = PAGE_SIZES.includes(pageSize as (typeof PAGE_SIZES)[number]) ? pageSize : 25;
  const totalPages = Math.max(1, Math.ceil(rows.length / size));
  const current = Math.min(Math.max(1, page), totalPages);
  const start = (current - 1) * size;
  return {
    page: current,
    pageSize: size,
    totalPages,
    start,
    end: Math.min(start + size, rows.length),
    rows: rows.slice(start, start + size),
  };
}

export function pauseBlockReason(account: SendingAccount) {
  if (account.status === "active") return null;
  if (account.status === "paused") return "Already paused";
  return `Cannot pause while status is ${OPERATION_LABELS[account.status] ?? account.status}`;
}

export function resumeBlockReason(account: SendingAccount, health: MailboxHealth | undefined, healthReady: boolean) {
  if (account.status !== "paused") return "Account is not paused";
  if (!healthReady) return "Health evidence is unavailable, so resume is blocked";
  const state = operationalStateOf(account, health);
  if (state === "safety_paused") return "Safety pause must be cleared before resume";
  if (state === "disconnected") return "Reconnect or restore authentication before resume";
  if (state === "error") return "Account is in an error state";
  if (state !== "manually_paused") return `Cannot resume from ${OPERATION_LABELS[state] ?? state}`;
  return null;
}

export function removeBlockReason(account: SendingAccount) {
  if (account.provider === "ses") return "Remove SES senders from the Domains page";
  return null;
}

export function healthFilterLabel(filter: HealthFilter) {
  if (filter === "all") return "All health";
  if (filter === "attention") return "Needs attention";
  if (filter === "unverified") return "Not verified";
  return HEALTH_LABELS[filter];
}

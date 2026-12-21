"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  IconAlertTriangle, IconArrowsSort, IconCircleCheck, IconClock, IconDots, IconMail, IconPlus, IconSearch,
} from "@tabler/icons-react";
import { ProviderLogo } from "@/components/email/ProviderLogo";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import type { InfrastructureHealthStatus, SendingAccount } from "@/utils/api/emailClient";
import type { BulkOperationResult } from "./bulkAccountActions";
import {
  HEALTH_LABELS, HEALTH_STYLES, OPERATION_LABELS, type MailboxHealth,
} from "./mailboxHealth";
import { buildMailboxRows } from "./mailboxHealth";
import {
  PAGE_SIZES, filterMailboxRows, healthFilterLabel,
  paginateRows, sortMailboxRows, summaryCounts,
  type HealthFilter, type ListFilters, type SortDir, type SortKey, type StatusFilter,
} from "./mailboxList";

const STATUS_PILL_STYLES: Record<string, string> = {
  active: "border-emerald-200 bg-emerald-50 text-emerald-700",
  paused: "border-slate-200 bg-slate-100 text-slate-700",
  manually_paused: "border-slate-200 bg-slate-100 text-slate-700",
  safety_paused: "border-amber-200 bg-amber-50 text-amber-800",
  deferred: "border-amber-200 bg-amber-50 text-amber-800",
  disconnected: "border-slate-200 bg-slate-50 text-slate-600",
  error: "border-rose-200 bg-rose-50 text-rose-700",
  warming: "border-sky-200 bg-sky-50 text-sky-700",
};

export function HealthBadge({ status, compact }: { status: InfrastructureHealthStatus; compact?: boolean }) {
  return <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-full border text-xs font-medium", compact ? "px-1.5 py-0.5" : "px-2 py-0.5", HEALTH_STYLES[status])}>
    <span className="h-1.5 w-1.5 rounded-full bg-current" />{HEALTH_LABELS[status]}
  </span>;
}

export function StatusPill({ state }: { state: string }) {
  const label = OPERATION_LABELS[state] ?? state;
  return <span className={cn("inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-xs font-medium", STATUS_PILL_STYLES[state] ?? STATUS_PILL_STYLES.active)}>{label}</span>;
}

export function MailboxAvatar({ account, size = "md" }: { account: SendingAccount; size?: "sm" | "md" }) {
  return <span className={cn("flex shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white", size === "sm" ? "h-7 w-7" : "h-9 w-9")}>
    <ProviderLogo provider={account.provider === "smtp" ? (account.senderProviderFamily || account.provider) : account.provider} email={account.email} size={size === "sm" ? "md" : "lg"} />
  </span>;
}

export function SendUsage({ account, health }: { account: SendingAccount; health?: MailboxHealth }) {
  const sent = health?.mailbox?.sendsToday ?? account.sendsToday;
  const limit = account.campaignDailyLimit ?? account.dailySendLimit ?? health?.mailbox?.cap;
  return <span className="tabular-nums text-sm text-slate-800">{sent}<span className="text-slate-500"> / {limit ?? "—"}</span></span>;
}

function param(value: string | null, fallback: string) {
  return value && value.length ? value : fallback;
}

export function AccountHealthOverview({
  accounts, loading, healthLoading, healthIndex, canEdit, busy, selectedIds, bulkResult, bulkProgress,
  onAdd, onSelect, onToggleSelect, onTogglePage, onClearSelection,   onBulkPause, onBulkResume, onBulkRecheck, onBulkRemove, onBulkRetry,
  onPause, onResume, onRemove,
}: {
  accounts: SendingAccount[];
  loading: boolean;
  healthLoading: boolean;
  healthIndex: Map<string, MailboxHealth>;
  canEdit: boolean;
  busy: boolean;
  selectedIds: Set<string>;
  bulkResult: BulkOperationResult | null;
  bulkProgress: string | null;
  onAdd: () => void;
  onSelect: (id: string) => void;
  onToggleSelect: (id: string) => void;
  onTogglePage: (ids: string[], checked: boolean) => void;
  onClearSelection: () => void;
  onBulkPause: () => void;
  onBulkResume: () => void;
  onBulkRecheck: () => void;
  onBulkRemove: () => void;
  onBulkRetry: () => void;
  onPause: (account: SendingAccount) => void;
  onResume: (account: SendingAccount) => void;
  onRemove: (account: SendingAccount) => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const filters: ListFilters = {
    search: searchParams.get("q") ?? "",
    provider: param(searchParams.get("provider"), "all"),
    health: param(searchParams.get("health"), "all") as HealthFilter,
    status: param(searchParams.get("status"), "all") as StatusFilter,
    domain: param(searchParams.get("domain"), "all"),
  };
  const sortKey = param(searchParams.get("sort"), "email") as SortKey;
  const sortDir = param(searchParams.get("dir"), "asc") as SortDir;
  const page = Number(searchParams.get("page") || "1") || 1;
  const pageSize = Number(searchParams.get("pageSize") || "25") || 25;

  const setParams = (updates: Record<string, string | null>, resetPage = true) => {
    const next = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(updates)) {
      if (!value || value === "all" || (key === "page" && value === "1") || (key === "pageSize" && value === "25") || (key === "sort" && value === "email") || (key === "dir" && value === "asc")) next.delete(key);
      else next.set(key, value);
    }
    if (resetPage && !("page" in updates)) next.delete("page");
    const query = next.toString();
    router.replace(query ? `${pathname}?${query}` : pathname);
  };

  const rows = useMemo(() => buildMailboxRows(accounts, healthIndex), [accounts, healthIndex]);
  const counts = summaryCounts(rows);
  const providers = Array.from(new Set(rows.map((row) => row.provider))).sort();
  const domains = Array.from(new Set(rows.map((row) => row.domain))).sort();
  const filtered = sortMailboxRows(filterMailboxRows(rows, filters), sortKey, sortDir);
  const paged = paginateRows(filtered, page, pageSize);
  const pageIds = paged.rows.map((row) => String(row.account.id));
  const selectedOnPage = pageIds.filter((id) => selectedIds.has(id)).length;
  const allPageSelected = pageIds.length > 0 && selectedOnPage === pageIds.length;
  const somePageSelected = selectedOnPage > 0 && !allPageSelected;
  const filtersActive = Boolean(filters.search) || filters.provider !== "all" || filters.health !== "all" || filters.status !== "all" || filters.domain !== "all";

  useEffect(() => {
    if (paged.page === page) return;
    const next = new URLSearchParams(searchParams.toString());
    if (paged.page === 1) next.delete("page");
    else next.set("page", String(paged.page));
    const query = next.toString();
    router.replace(query ? `${pathname}?${query}` : pathname);
  }, [paged.page, page, pathname, router, searchParams]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setParams({ sort: key, dir: sortDir === "asc" ? "desc" : "asc" });
    else setParams({ sort: key, dir: "asc" });
  };

  const summaries = [
    { key: "all" as const, label: "Connected accounts", icon: IconMail, color: "text-brand-main", count: counts.all },
    { key: "healthy" as const, label: "Healthy", icon: IconCircleCheck, color: "text-emerald-600", count: healthLoading ? "—" : counts.healthy },
    { key: "attention" as const, label: "Needs attention", icon: IconAlertTriangle, color: "text-amber-600", count: healthLoading ? "—" : counts.attention },
    { key: "unverified" as const, label: "Not verified", icon: IconClock, color: "text-slate-500", count: healthLoading ? "—" : counts.unverified },
  ];

  if (loading) return <div className="rounded-lg border border-slate-200 bg-white px-4 py-10 text-center text-sm text-slate-500">Loading sending accounts…</div>;
  if (!accounts.length) return <div className="rounded-lg border border-slate-200 bg-white px-6 py-12 text-center">
    <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-brand-main/10"><IconMail className="h-5 w-5 text-brand-main" /></div>
    <h2 className="text-base font-semibold text-slate-900">Connect your first inbox</h2>
    <p className="mx-auto mt-2 max-w-md text-sm text-slate-500">Connect an email account to manage sending limits, check domain authentication and see issues that need your attention.</p>
    {canEdit && <Button onClick={onAdd} className="mt-5 gap-2"><IconPlus className="h-4 w-4" />Add sending account</Button>}
  </div>;

  return <div className="space-y-3">
    <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
      {summaries.map(({ key, label, icon: Icon, color, count }) => <button key={key} type="button" aria-pressed={filters.health === key}
        onClick={() => setParams({ health: key })} className={cn("flex h-[68px] items-center gap-3 rounded-lg border bg-white px-3 text-left", filters.health === key ? "border-brand-main ring-1 ring-brand-main/20" : "border-slate-200")}>
        <Icon className={cn("h-5 w-5 shrink-0", color)} />
        <div className="min-w-0">
          <p className="text-xs text-slate-500">{label}</p>
          <p className="text-xl font-semibold tabular-nums leading-6 text-slate-950">{count}{key === "attention" && counts.critical > 0 && !healthLoading ? <span className="ml-1.5 text-xs font-medium text-rose-700">{counts.critical} critical</span> : null}</p>
        </div>
      </button>)}
    </div>

    <div className="flex flex-wrap items-center gap-2">
      <div className="relative min-w-[180px] flex-1 sm:max-w-xs">
        <IconSearch className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <Input aria-label="Search accounts" value={filters.search} onChange={(event) => setParams({ q: event.target.value || null })} placeholder="Search accounts..." className="h-8 bg-white pl-8 text-sm" />
      </div>
      <select aria-label="Filter by provider" value={filters.provider} onChange={(event) => setParams({ provider: event.target.value })} className="h-8 rounded-md border border-slate-200 bg-white px-2 text-sm text-slate-700">
        <option value="all">Provider</option>{providers.map((value) => <option key={value}>{value}</option>)}
      </select>
      <select aria-label="Filter by health" value={filters.health} onChange={(event) => setParams({ health: event.target.value })} className="h-8 rounded-md border border-slate-200 bg-white px-2 text-sm text-slate-700">
        <option value="all">Health</option>
        <option value="healthy">Healthy</option>
        <option value="attention">Needs attention</option>
        <option value="unverified">Not verified</option>
        <option value="critical">Critical</option>
        <option value="checking">Checking</option>
      </select>
      <select aria-label="Filter by domain" value={filters.domain} onChange={(event) => setParams({ domain: event.target.value })} className="h-8 max-w-[180px] rounded-md border border-slate-200 bg-white px-2 text-sm text-slate-700">
        <option value="all">Domain</option>{domains.map((value) => <option key={value}>{value}</option>)}
      </select>
      <select aria-label="Filter by status" value={filters.status} onChange={(event) => setParams({ status: event.target.value })} className="h-8 rounded-md border border-slate-200 bg-white px-2 text-sm text-slate-700">
        <option value="all">Status</option>
        <option value="active">Active</option>
        <option value="paused">Paused</option>
        <option value="deferred">Deferred</option>
        <option value="disconnected">Disconnected</option>
        <option value="error">Error</option>
      </select>
      {filtersActive && <Button variant="ghost" size="sm" className="h-8" onClick={() => setParams({ q: null, provider: null, health: null, status: null, domain: null })}>Clear filters</Button>}
      <span className="ml-auto hidden text-xs text-slate-500 sm:inline">{healthFilterLabel(filters.health)} · {filtered.length} of {accounts.length}</span>
    </div>

    {canEdit && selectedIds.size > 0 && <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2">
      <span className="text-sm font-medium text-slate-800">{selectedIds.size} selected</span>
      <span className="text-xs text-slate-500">{selectedOnPage} on this page · select-all covers the current page only</span>
      <Button size="sm" variant="outline" className="h-8" disabled={busy} onClick={onBulkPause}>Pause sending</Button>
      <Button size="sm" variant="outline" className="h-8" disabled={busy} onClick={onBulkResume}>Resume sending</Button>
      <Button size="sm" variant="outline" className="h-8" disabled={busy} onClick={onBulkRecheck}>Recheck health</Button>
      <Button size="sm" variant="outline" className="h-8 text-rose-700" disabled={busy} onClick={onBulkRemove}>Remove</Button>
      <Button size="sm" variant="ghost" className="h-8" disabled={busy} onClick={onClearSelection}>Clear selection</Button>
      {bulkProgress && <span className="text-xs text-slate-500">{bulkProgress}</span>}
    </div>}

    {bulkResult && <div role="status" className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700">
      <p className="font-medium">{bulkResult.action}: {bulkResult.success} updated, {bulkResult.skipped} skipped, {bulkResult.failed} failed</p>
      {bulkResult.items.filter((item) => item.outcome !== "success").slice(0, 8).map((item) => (
        <p key={`${item.id}-${item.outcome}`} className="mt-1 text-xs text-slate-500">{item.email}: {item.reason}</p>
      ))}
      {bulkResult.failed > 0 && canEdit && <Button size="sm" variant="outline" className="mt-2 h-8" disabled={busy} onClick={onBulkRetry}>Retry failed accounts</Button>}
    </div>}

    <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
      <div className="max-h-[calc(100vh-280px)] overflow-auto">
        <table className="w-full caption-bottom text-sm">
          <TableHeader className="sticky top-0 z-10 bg-slate-50">
            <TableRow className="hover:bg-slate-50">
              <TableHead className="h-9 w-10 px-3">
                <Checkbox aria-label="Select all accounts on this page" checked={allPageSelected ? true : somePageSelected ? "indeterminate" : false}
                  onCheckedChange={(value) => onTogglePage(pageIds, value === true)} />
              </TableHead>
              <TableHead className="h-9 px-3 text-xs"><button type="button" className="inline-flex items-center gap-1" onClick={() => toggleSort("email")}>Email account<IconArrowsSort className="h-3.5 w-3.5" /></button></TableHead>
              <TableHead className="hidden h-9 px-3 text-xs md:table-cell"><button type="button" className="inline-flex items-center gap-1" onClick={() => toggleSort("provider")}>Provider<IconArrowsSort className="h-3.5 w-3.5" /></button></TableHead>
              <TableHead className="hidden h-9 px-3 text-xs lg:table-cell"><button type="button" className="inline-flex items-center gap-1" onClick={() => toggleSort("usage")}>Sending usage<IconArrowsSort className="h-3.5 w-3.5" /></button></TableHead>
              <TableHead className="hidden h-9 px-3 text-xs sm:table-cell"><button type="button" className="inline-flex items-center gap-1" onClick={() => toggleSort("status")}>Status<IconArrowsSort className="h-3.5 w-3.5" /></button></TableHead>
              <TableHead className="h-9 px-3 text-xs"><button type="button" className="inline-flex items-center gap-1" onClick={() => toggleSort("health")}>Health<IconArrowsSort className="h-3.5 w-3.5" /></button></TableHead>
              <TableHead className="h-9 w-12 px-3 text-xs">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {paged.rows.length === 0 ? <TableRow><TableCell colSpan={7} className="px-3 py-10 text-center text-sm text-slate-500">No matching accounts</TableCell></TableRow> :
              paged.rows.map((row) => {
                const id = String(row.account.id);
                const healthStatus = healthLoading && !row.health ? "checking" : row.status;
                const issueCount = row.issues.length;
                return <TableRow key={id} data-state={selectedIds.has(id) ? "selected" : undefined} className="h-12 cursor-pointer" onClick={() => onSelect(id)}>
                  <TableCell className="px-3 py-1" onClick={(event) => event.stopPropagation()}>
                    <label className="flex h-9 w-9 items-center justify-center md:h-8 md:w-8">
                      <Checkbox aria-label={`Select ${row.account.email}`} checked={selectedIds.has(id)} onCheckedChange={() => onToggleSelect(id)} />
                    </label>
                  </TableCell>
                  <TableCell className="min-w-[240px] px-3 py-1">
                    <p className="whitespace-nowrap text-sm font-medium text-slate-900">{row.account.email}</p>
                    <p className="whitespace-nowrap text-[11px] text-slate-500 md:hidden">{row.provider}</p>
                    <button type="button" className="text-[11px] text-slate-500 md:hidden" onClick={(event) => { event.stopPropagation(); setExpandedId(expandedId === id ? null : id); }}>
                      {expandedId === id ? "Hide details" : "Show details"}
                    </button>
                    {expandedId === id && <div className="mt-1 flex flex-wrap items-center gap-2 md:hidden">
                      <StatusPill state={row.operational} />
                      <span className="text-[11px] text-slate-500">{row.sent}/{row.cap ?? "—"}</span>
                    </div>}
                  </TableCell>
                  <TableCell className="hidden px-3 py-1 md:table-cell">
                    <span className="inline-flex items-center gap-2 whitespace-nowrap text-sm text-slate-700"><MailboxAvatar account={row.account} size="sm" />{row.provider}</span>
                  </TableCell>
                  <TableCell className="hidden px-3 py-1 lg:table-cell"><SendUsage account={row.account} health={row.health} /></TableCell>
                  <TableCell className="hidden px-3 py-1 sm:table-cell"><StatusPill state={row.operational} /></TableCell>
                  <TableCell className="px-3 py-1">
                    <div className="flex items-center gap-2 whitespace-nowrap">
                      <HealthBadge status={healthStatus} compact />
                      {issueCount > 0 && <span className="text-[11px] text-slate-500">{issueCount} issue{issueCount === 1 ? "" : "s"}</span>}
                    </div>
                  </TableCell>
                  <TableCell className="px-3 py-1" onClick={(event) => event.stopPropagation()}>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="h-9 w-9 md:h-8 md:w-8" aria-label={`Actions for ${row.account.email}`}><IconDots className="h-4 w-4" /></Button></DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => onSelect(id)}>Open account</DropdownMenuItem>
                        {canEdit && row.account.status === "active" && <DropdownMenuItem onClick={() => onPause(row.account)}>Pause sending</DropdownMenuItem>}
                        {canEdit && row.account.status === "paused" && <DropdownMenuItem onClick={() => onResume(row.account)}>Resume sending</DropdownMenuItem>}
                        {canEdit && <><DropdownMenuSeparator /><DropdownMenuItem className="text-rose-700" onClick={() => onRemove(row.account)}>Remove</DropdownMenuItem></>}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>;
              })}
          </TableBody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-3 py-2 text-xs text-slate-600">
        <span>Showing {filtered.length ? paged.start + 1 : 0}–{paged.end} of {filtered.length} accounts</span>
        <div className="flex items-center gap-2">
          <select aria-label="Accounts per page" value={String(paged.pageSize)} onChange={(event) => setParams({ pageSize: event.target.value, page: "1" })} className="h-8 rounded-md border border-slate-200 bg-white px-2">
            {PAGE_SIZES.map((size) => <option key={size} value={size}>{size} per page</option>)}
          </select>
          <Button variant="outline" size="sm" className="h-8" disabled={paged.page <= 1} onClick={() => setParams({ page: String(paged.page - 1) }, false)}>Previous</Button>
          <Button variant="outline" size="sm" className="h-8" disabled={paged.page >= paged.totalPages} onClick={() => setParams({ page: String(paged.page + 1) }, false)}>Next</Button>
        </div>
      </div>
    </section>
  </div>;
}

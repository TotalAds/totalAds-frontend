"use client";

import { Guide } from "@/components/guide/Guide";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "react-hot-toast";

import {
  AddSendingAccountModal,
  type AddSendingAccountModalStep,
} from "@/components/email/AddSendingAccountModal";
import { DomainAuthSetupDialog } from "@/components/email/DomainAuthSetupDialog";
import { AccountHealthOverview } from "@/components/email/sending-accounts/AccountHealthOverview";
import { AccountHealthDetails } from "@/components/email/sending-accounts/AccountHealthDetails";
import { runBounded, summarizeBulk, uniqueDomains, type BulkItemResult, type BulkOperationResult } from "@/components/email/sending-accounts/bulkAccountActions";
import { indexMailboxHealth, type MailboxIssue } from "@/components/email/sending-accounts/mailboxHealth";
import { pauseBlockReason, removeBlockReason, resumeBlockReason } from "@/components/email/sending-accounts/mailboxList";
import { useWorkspace } from "@/context/WorkspaceContext";
import { IconPlus, IconRefresh, IconAlertCircle } from "@tabler/icons-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SmtpBulkImportBanner } from "@/components/email/SmtpBulkImportBanner";
import { Button } from "@/components/ui/button";
import {
  checkActiveSmtpBulkImportJobs,
  deleteSendingAccount,
  listSendingAccounts,
  SendingAccount,
  updateSendingAccount,
  getSenderHealth,
  recheckSenderHealth,
  previewSenderHealthDns,
  applySenderHealthDns,
  type SenderHealthResponse,
} from "@/utils/api/emailClient";

export default function SendingAccountsPage() {
  const { activeWorkspace, isLoading, canEdit } = useWorkspace();
  if (isLoading) return <div className="p-8 text-sm text-slate-500">Loading workspace…</div>;
  return <SendingAccountsContent key={activeWorkspace?.id ?? "default"} canEdit={canEdit} />;
}

function listHref(searchParams: URLSearchParams, accountId?: string) {
  const next = new URLSearchParams(searchParams.toString());
  if (accountId) next.set("account", accountId);
  else next.delete("account");
  const query = next.toString();
  return query ? `/email/sending-accounts?${query}` : "/email/sending-accounts";
}

function SendingAccountsContent({ canEdit }: { canEdit: boolean }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const didAutoConnect = useRef(false);
  const [accounts, setAccounts] = useState<SendingAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addModalStep, setAddModalStep] = useState<AddSendingAccountModalStep>("pick");
  const [addModalOAuthProvider, setAddModalOAuthProvider] = useState<
    "gmail" | "outlook" | "zoho" | null
  >(null);
  const [dnsSetupAccount, setDnsSetupAccount] = useState<SendingAccount | null>(null);
  const [bulkImportJobIds, setBulkImportJobIds] = useState<string[]>([]);
  const [health, setHealth] = useState<SenderHealthResponse | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);
  const [healthError, setHealthError] = useState(false);
  const [accountsError, setAccountsError] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [cooldown, setCooldown] = useState(false);
  const cooldownTimer = useRef<ReturnType<typeof setTimeout>>();
  const healthRequest = useRef(0);
  const accountRequest = useRef(0);
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof previewSenderHealthDns>> | null>(null);
  const [token, setToken] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkResult, setBulkResult] = useState<BulkOperationResult | null>(null);
  const [bulkProgress, setBulkProgress] = useState<string | null>(null);
  const [removeIds, setRemoveIds] = useState<string[]>([]);
  const [verifyNote, setVerifyNote] = useState<string | null>(null);
  const [lastBulkAction, setLastBulkAction] = useState<"pause" | "resume" | "recheck" | "remove" | null>(null);
  const healthIndex = useMemo(() => indexMailboxHealth(health), [health]);
  const selected = accounts.find((account) => String(account.id) === searchParams.get("account"));
  const selectedHealth = selected ? healthIndex.get(String(selected.id)) : undefined;
  const removeAccounts = accounts.filter((account) => removeIds.includes(String(account.id)));
  const removeCampaigns = Array.from(new Map(removeAccounts.flatMap((account) => healthIndex.get(String(account.id))?.mailbox?.affectedCampaigns ?? []).map((campaign) => [campaign.id, campaign])).values());

  useEffect(() => () => {
    clearTimeout(cooldownTimer.current);
    healthRequest.current++;
    accountRequest.current++;
  }, []);

  const fetchHealth = useCallback(async (quiet = false) => {
    const request = ++healthRequest.current;
    if (!quiet) setHealthLoading(true);
    setHealthError(false);
    try {
      const data = await getSenderHealth();
      if (request === healthRequest.current) setHealth(data);
      return data;
    } catch {
      if (request === healthRequest.current) {
        if (!quiet) setHealth(null);
        setHealthError(true);
      }
      return null;
    } finally {
      if (request === healthRequest.current) setHealthLoading(false);
    }
  }, []);

  const fetchAccounts = useCallback(async () => {
    const request = ++accountRequest.current;
    setLoading(true);
    setAccountsError(false);
    try {
      const data = await listSendingAccounts();
      if (request === accountRequest.current) setAccounts(data);
    } catch (error: unknown) {
      if (request === accountRequest.current) {
        setAccounts([]);
        setAccountsError(true);
        toast.error(error instanceof Error ? error.message : "Failed to load sending accounts");
      }
    } finally {
      if (request === accountRequest.current) setLoading(false);
    }
  }, []);

  const refreshAll = useCallback(async () => {
    await Promise.all([fetchAccounts(), fetchHealth()]);
  }, [fetchAccounts, fetchHealth]);

  const restoreBulkImportBanners = useCallback(async () => {
    try {
      const jobs = await checkActiveSmtpBulkImportJobs();
      setBulkImportJobIds(jobs.map((j) => j.id));
    } catch {
      // Non-blocking — page still works without banners
    }
  }, []);

  useEffect(() => {
    void refreshAll();
    void restoreBulkImportBanners();
  }, [refreshAll, restoreBulkImportBanners]);

  useEffect(() => {
    if (didAutoConnect.current || !canEdit) return;
    const connect = searchParams.get("connect");
    const showSmtp = searchParams.get("showSmtp");
    const showSes = searchParams.get("showSes");
    if (showSmtp === "true") {
      setAddModalStep("smtpMode");
      setAddModalOAuthProvider(null);
      setAddModalOpen(true);
      didAutoConnect.current = true;
      return;
    }
    if (showSes === "true") {
      setAddModalStep("ses");
      setAddModalOAuthProvider(null);
      setAddModalOpen(true);
      didAutoConnect.current = true;
      return;
    }
    if (connect === "gmail" || connect === "outlook" || connect === "zoho") {
      setAddModalStep("oauth");
      setAddModalOAuthProvider(connect);
      setAddModalOpen(true);
      didAutoConnect.current = true;
    }
  }, [searchParams, canEdit]);

  const startCooldown = () => {
    setCooldown(true);
    clearTimeout(cooldownTimer.current);
    cooldownTimer.current = setTimeout(() => setCooldown(false), 30_000);
  };

  const confirmRemove = async () => {
    if (!canEdit || busyRef.current || !removeAccounts.length) return;
    busyRef.current = true;
    setBusy(true);
    const items: BulkItemResult[] = [];
    try {
      await runBounded(removeAccounts, async (account) => {
        const blocked = removeBlockReason(account);
        if (blocked) {
          items.push({ id: String(account.id), email: account.email, outcome: "skipped", reason: blocked });
          return;
        }
        try {
          await deleteSendingAccount(account.id);
          items.push({ id: String(account.id), email: account.email, outcome: "success" });
        } catch (error: unknown) {
          items.push({ id: String(account.id), email: account.email, outcome: "failed", reason: error instanceof Error ? error.message : "Failed to remove account" });
        }
      }, 1);
      const result = summarizeBulk("Remove accounts", items);
      setBulkResult(result);
      setLastBulkAction("remove");
      setSelectedIds(new Set(result.items.filter((item) => item.outcome !== "success").map((item) => item.id)));
      setRemoveIds([]);
      if (result.failed || result.skipped) toast.error(`${result.success} removed, ${result.skipped} skipped, ${result.failed} failed`);
      else toast.success(`${result.success} account${result.success === 1 ? "" : "s"} removed`);
      if (selected && removeIds.includes(String(selected.id)) && result.items.some((item) => item.id === String(selected.id) && item.outcome === "success")) {
        router.push(listHref(searchParams));
      }
      await refreshAll();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const handleTogglePause = async (account: SendingAccount, resume = account.status === "paused") => {
    if (!canEdit || busyRef.current) return;
    const blocked = resume
      ? resumeBlockReason(account, healthIndex.get(String(account.id)), !healthError && !healthLoading)
      : pauseBlockReason(account);
    if (blocked) {
      toast.error(blocked);
      return;
    }
    busyRef.current = true;
    setBusy(true);
    try {
      await updateSendingAccount(account.id, { status: resume ? "active" : "paused" });
      await refreshAll();
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : "Failed to update account");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const runBulkStatus = async (resume: boolean, ids = selectedIds) => {
    if (!canEdit || busyRef.current) return;
    const chosen = accounts.filter((account) => ids.has(String(account.id)));
    if (!chosen.length) return;
    busyRef.current = true;
    setBusy(true);
    const items: BulkItemResult[] = [];
    try {
      await runBounded(chosen, async (account) => {
        const blocked = resume
          ? resumeBlockReason(account, healthIndex.get(String(account.id)), !healthError && !healthLoading)
          : pauseBlockReason(account);
        if (blocked) {
          items.push({ id: String(account.id), email: account.email, outcome: "skipped", reason: blocked });
          return;
        }
        try {
          await updateSendingAccount(account.id, { status: resume ? "active" : "paused" });
          items.push({ id: String(account.id), email: account.email, outcome: "success" });
        } catch (error: unknown) {
          items.push({ id: String(account.id), email: account.email, outcome: "failed", reason: error instanceof Error ? error.message : "Update failed" });
        }
      }, 2);
      const result = summarizeBulk(resume ? "Resume sending" : "Pause sending", items);
      setBulkResult(result);
      setLastBulkAction(resume ? "resume" : "pause");
      setSelectedIds(new Set(result.items.filter((item) => item.outcome === "failed").map((item) => item.id)));
      if (result.failed || result.skipped) toast.error(`${result.success} updated, ${result.skipped} skipped, ${result.failed} failed`);
      else toast.success(`${result.success} account${result.success === 1 ? "" : "s"} updated`);
      await refreshAll();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const runBulkRecheck = async (ids = selectedIds) => {
    if (!canEdit || busyRef.current || cooldown) {
      if (cooldown) toast.error("Wait a few seconds before rechecking again");
      return;
    }
    const chosen = accounts.filter((account) => ids.has(String(account.id)));
    if (!chosen.length) return;
    busyRef.current = true;
    setBusy(true);
    const items: BulkItemResult[] = [];
    try {
      const domains = uniqueDomains(chosen.map((account) => account.email));
      let done = 0;
      const total = domains.length + chosen.length;
      for (const domain of domains) {
        setBulkProgress(`Rechecking domain ${domain} (${++done}/${total})`);
        try {
          const next = await recheckSenderHealth({ domain });
          setHealth(next);
        } catch (error: unknown) {
          toast.error(error instanceof Error ? error.message : `Could not recheck ${domain}`);
        }
      }
      await runBounded(chosen, async (account) => {
        setBulkProgress(`Rechecking ${account.email} (${++done}/${total})`);
        try {
          const next = await recheckSenderHealth({ senderId: String(account.id) });
          setHealth(next);
          items.push({ id: String(account.id), email: account.email, outcome: "success" });
        } catch (error: unknown) {
          items.push({ id: String(account.id), email: account.email, outcome: "failed", reason: error instanceof Error ? error.message : "Recheck failed" });
        }
      }, 1);
      const result = summarizeBulk("Recheck health", items);
      setBulkResult(result);
      setLastBulkAction("recheck");
      setSelectedIds(new Set(result.items.filter((item) => item.outcome === "failed").map((item) => item.id)));
      if (result.failed) toast.error(`${result.success} rechecked, ${result.failed} failed`);
      else toast.success(`${result.success} account${result.success === 1 ? "" : "s"} rechecked`);
      await fetchAccounts();
      startCooldown();
    } finally {
      setBulkProgress(null);
      busyRef.current = false;
      setBusy(false);
    }
  };

  const openAddModal = (step: AddSendingAccountModalStep = "pick") => {
    setAddModalStep(step);
    setAddModalOAuthProvider(null);
    setAddModalOpen(true);
  };

  const recheck = async (account: SendingAccount, issue?: MailboxIssue) => {
    if (!canEdit || busyRef.current || cooldown) return;
    busyRef.current = true;
    setBusy(true);
    const request = ++healthRequest.current;
    setHealthError(false);
    try {
      const domain = healthIndex.get(String(account.id))?.domain?.domain;
      const next = await recheckSenderHealth({
        ...(issue?.resource === "domain" && domain ? { domain } : { senderId: String(account.id) }),
        ...(issue && issue.checkKey !== "reply_monitor" && issue.checkKey !== "imap_monitor" ? { checkKey: issue.checkKey } : {}),
      });
      if (request === healthRequest.current) setHealth(next);
      const nextHealth = indexMailboxHealth(next).get(String(account.id));
      const remaining = issue ? [...(nextHealth?.domain?.issues ?? []), ...(nextHealth?.mailbox?.issues ?? [])].find((item) => item.checkKey === issue.checkKey && item.result !== "pass") : undefined;
      if (!issue) setVerifyNote("Health checks updated.");
      else if (!remaining) setVerifyNote("Issue resolved after verification.");
      else if (remaining.result === "pending" || remaining.code === "WAIT" || remaining.code === "D3") setVerifyNote("Temporarily unverifiable or awaiting DNS. Recheck after propagation.");
      else setVerifyNote("Issue is still present after verification.");
      toast.success("Health checks updated");
      await fetchAccounts();
      startCooldown();
    } catch (error: unknown) {
      if (request === healthRequest.current) setHealthError(true);
      setVerifyNote("Verification could not complete. Existing evidence was kept.");
      toast.error(error instanceof Error ? error.message : "Could not recheck health");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const openPreview = async (domain: string) => {
    if (!canEdit || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      setToken("");
      setPreview(await previewSenderHealthDns(domain));
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : "Could not preview DNS changes");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const applyPreview = async () => {
    if (!preview || !token.trim() || !canEdit || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    const request = ++healthRequest.current;
    try {
      const next = await applySenderHealthDns({ domain: preview.domain, apiToken: token, spfChoice: preview.spfChoice });
      if (request === healthRequest.current) {
        setHealth(next);
        setHealthError(false);
      }
      setPreview(null);
      setToken("");
      toast.success("DNS changes applied. Review the updated checks.");
      await fetchAccounts();
    } catch (error: unknown) {
      if (request === healthRequest.current) setHealthError(true);
      toast.error(error instanceof Error ? error.message : "Could not apply DNS changes");
    } finally {
      setToken("");
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1440px] flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-slate-950">Sending Accounts</h1>
            <p className="text-sm text-slate-500">Manage your mailboxes and sending health.</p>
            <Guide healthReady={!!selected && !!selectedHealth && !healthLoading && !healthError} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => void refreshAll()} disabled={busy || loading || healthLoading} className="h-8 gap-2">
              <IconRefresh className={`h-4 w-4 ${loading || healthLoading ? "animate-spin" : ""}`} />Refresh
            </Button>
            {canEdit && <Button data-guide="connect" size="sm" onClick={() => openAddModal()} className="h-8 gap-2"><IconPlus className="h-4 w-4" />Add account</Button>}
          </div>
        </div>
      </header>
      <main data-guide="account-list" className="mx-auto max-w-[1440px] space-y-3 px-4 py-3 sm:px-6">
        {bulkImportJobIds.map((jobId) => (
          <SmtpBulkImportBanner key={jobId} jobId={jobId} onCompleted={refreshAll}
            onDismissed={(id) => setBulkImportJobIds((prev) => prev.filter((x) => x !== id))} />
        ))}
        {healthError && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <div className="flex items-center gap-2"><IconAlertCircle className="h-5 w-5 shrink-0" />Health checks could not be loaded. Account management is still available.</div>
          <Button variant="outline" size="sm" onClick={() => void fetchHealth()} disabled={busy || healthLoading}>Retry health</Button>
        </div>}
        {accountsError ? <div role="alert" className="rounded-lg border border-slate-200 bg-white p-10 text-center">
          <p className="text-sm text-slate-700">Sending accounts could not be loaded.</p><Button variant="outline" className="mt-3" onClick={() => void refreshAll()}>Try again</Button>
        </div> : selected ? <AccountHealthDetails
          key={selected.id} account={selected} health={selectedHealth} healthLoading={healthLoading} healthError={healthError}
          canEdit={canEdit} busy={busy} cooldown={cooldown} verifyNote={verifyNote}
          onBack={() => router.push(listHref(searchParams))}
          onRecheck={(issue) => void recheck(selected, issue)}
          onDnsSetup={() => setDnsSetupAccount(selected)}
          onPreview={() => { if (selectedHealth?.domain) void openPreview(selectedHealth.domain.domain); }}
          onTogglePause={() => void handleTogglePause(selected)}
          onDelete={() => setRemoveIds([String(selected.id)])}
        /> : <>
          {!loading && searchParams.has("account") && <div className="rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-600">That sending account is no longer available in this workspace.</div>}
          <AccountHealthOverview accounts={accounts} loading={loading} healthLoading={healthLoading} healthIndex={healthIndex}
            canEdit={canEdit} busy={busy} selectedIds={selectedIds} bulkResult={bulkResult} bulkProgress={bulkProgress}
            onAdd={() => openAddModal()} onSelect={(id) => router.push(listHref(searchParams, id))}
            onToggleSelect={(id) => setSelectedIds((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; })}
            onTogglePage={(ids, checked) => setSelectedIds((prev) => { const next = new Set(prev); ids.forEach((id) => checked ? next.add(id) : next.delete(id)); return next; })}
            onClearSelection={() => setSelectedIds(new Set())}
            onBulkPause={() => void runBulkStatus(false)} onBulkResume={() => void runBulkStatus(true)}
            onBulkRecheck={() => void runBulkRecheck()} onBulkRemove={() => setRemoveIds(Array.from(selectedIds))}
            onBulkRetry={() => {
              const failed = new Set((bulkResult?.items ?? []).filter((item) => item.outcome === "failed").map((item) => item.id));
              if (!failed.size) return;
              if (lastBulkAction === "resume") void runBulkStatus(true, failed);
              else if (lastBulkAction === "pause") void runBulkStatus(false, failed);
              else if (lastBulkAction === "recheck") void runBulkRecheck(failed);
              else if (lastBulkAction === "remove") setRemoveIds(Array.from(failed));
            }}
            onPause={(account) => void handleTogglePause(account, false)} onResume={(account) => void handleTogglePause(account, true)}
            onRemove={(account) => setRemoveIds([String(account.id)])} />
        </>}
      </main>
      <AddSendingAccountModal open={addModalOpen && canEdit} onOpenChange={setAddModalOpen} onAccountAdded={refreshAll}
        onBulkImportStarted={(jobId) => setBulkImportJobIds((prev) => prev.includes(jobId) ? prev : [jobId, ...prev])}
        initialStep={addModalStep} initialOAuthProvider={addModalOAuthProvider} />
      <DomainAuthSetupDialog
        key={dnsSetupAccount?.id ?? "closed"}
        account={dnsSetupAccount}
        open={!!dnsSetupAccount}
        onOpenChange={(open) => { if (!open) setDnsSetupAccount(null); }}
        onRechecked={() => { if (dnsSetupAccount && canEdit) void recheck(dnsSetupAccount); else void refreshAll(); }}
      />
      <Dialog open={removeIds.length > 0} onOpenChange={(open) => { if (!open && !busy) setRemoveIds([]); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Remove {removeAccounts.length} sending account{removeAccounts.length === 1 ? "" : "s"}?</DialogTitle>
            <DialogDescription>
              This removes the selected mailbox connections. Campaigns that use only a removed mailbox are paused. Campaign history is kept. SES identities must be removed from Domains.
            </DialogDescription>
          </DialogHeader>
          <ul className="max-h-32 overflow-auto text-sm text-slate-700">{removeAccounts.map((account) => <li key={account.id}>{account.email}</li>)}</ul>
          {removeCampaigns.length > 0 && <div className="text-sm text-slate-600"><p className="font-medium text-slate-800">Affected campaigns</p><ul className="mt-1 max-h-28 overflow-auto">{removeCampaigns.map((campaign) => <li key={campaign.id}>{campaign.name} · {campaign.status}</li>)}</ul></div>}
          <div className="flex justify-end gap-2">
            <Button variant="outline" disabled={busy} onClick={() => setRemoveIds([])}>Cancel</Button>
            <Button variant="destructive" disabled={busy || !canEdit} onClick={() => void confirmRemove()}>{busy ? "Removing…" : "Remove accounts"}</Button>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={!!preview} onOpenChange={(open) => { if (!open && !busy) { setPreview(null); setToken(""); } }}>
        <DialogContent className="max-h-[85vh] max-w-xl overflow-y-auto">
          <DialogHeader><DialogTitle>Review DNS changes</DialogTitle><DialogDescription>{preview?.domain} · Cloudflare</DialogDescription></DialogHeader>
          {preview && <div className="space-y-4">
            <p className="text-sm text-slate-600">{preview.note}</p>
            <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-slate-50">
              {preview.records.map((record, index) => <div key={index} className="p-3"><p className="text-xs font-medium text-slate-700">{record.type} · {record.host}</p><code className="mt-1 block break-all text-xs text-slate-800">{record.value}</code></div>)}
            </div>
            <label className="block text-sm font-medium text-slate-700">Cloudflare API token<Input type="password" value={token} onChange={(event) => setToken(event.target.value)} autoComplete="off" className="mt-1.5" /></label>
            <div className="flex flex-wrap gap-2"><Button disabled={!token.trim() || busy || !canEdit} onClick={() => void applyPreview()}>{busy ? "Applying…" : "Confirm and apply"}</Button><Button variant="outline" disabled={busy} onClick={() => { setPreview(null); setToken(""); }}>Cancel</Button></div>
          </div>}
        </DialogContent>
      </Dialog>
    </div>
  );
}

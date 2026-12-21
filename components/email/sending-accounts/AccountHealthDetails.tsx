"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { toast } from "react-hot-toast";
import {
  IconAlertTriangle, IconArrowLeft, IconCopy, IconDots, IconExternalLink, IconPlayerPause, IconPlayerPlay, IconRefresh,
} from "@tabler/icons-react";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { coldOutreachWarning } from "@/lib/senderProviderEducation";
import { DNS_PROVIDER_GUIDES } from "./dnsProviderGuides";
import type { SenderHealthAccount, SenderHealthDomain, SendingAccount } from "@/utils/api/emailClient";
import { HealthBadge, MailboxAvatar, SendUsage } from "./AccountHealthOverview";
import {
  checkName, checkStatus, formatChecked, getMailboxIssues, getMailboxStatus,
  HEALTH_STYLES, OPERATION_LABELS, providerName, type MailboxHealth, type MailboxIssue,
} from "./mailboxHealth";

async function copy(value: string) {
  try {
    await navigator.clipboard.writeText(value);
    toast.success("Copied to clipboard");
  } catch {
    toast.error("Could not copy. Select the text to copy it manually.");
  }
}

function CheckRows({ resource, keys }: { resource?: SenderHealthAccount | SenderHealthDomain; keys: string[] }) {
  return <div className="divide-y divide-slate-100">
    {keys.map((key) => {
      const issue = resource?.issues.find((item) => item.checkKey === key);
      const unified = resource?.checks?.find((item) => item.checkKey === key);
      const status = checkStatus(issue, unified);
      return <div key={key} className="py-2">
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm text-slate-700">{checkName(key)}</span>
          <span className={cn("shrink-0 rounded-full border px-2 py-0.5 text-xs font-medium", HEALTH_STYLES[status.tone])}>{status.label}</span>
        </div>
        {(unified?.technicalDetail || unified?.lastChecked) && <details className="mt-1">
          <summary className="cursor-pointer text-xs text-slate-500 hover:text-slate-800">Check details</summary>
          {unified.technicalDetail && <p className="mt-1 break-words text-xs leading-relaxed text-slate-600">{unified.technicalDetail}</p>}
          {unified.lastChecked && <p className="mt-1 text-xs text-slate-500">Checked {formatChecked(unified.lastChecked)}</p>}
        </details>}
      </div>;
    })}
  </div>;
}

function accordionSummary(resource: SenderHealthAccount | SenderHealthDomain | undefined, keys: string[]) {
  let passed = 0, warning = 0, unverified = 0;
  for (const key of keys) {
    const issue = resource?.issues.find((item) => item.checkKey === key);
    const unified = resource?.checks?.find((item) => item.checkKey === key);
    const status = checkStatus(issue, unified);
    if (status.tone === "healthy") passed += 1;
    else if (status.tone === "warning" || status.tone === "critical") warning += 1;
    else unverified += 1;
  }
  const parts = [`${passed} passed`];
  if (warning) parts.push(`${warning} warning${warning === 1 ? "" : "s"}`);
  if (unverified) parts.push(`${unverified} not verified`);
  return parts.join(", ");
}

function IssueFixPanel({ issue, account, health, canEdit, busy, dnsProvider, onDnsProviderChange, onVerify, onDnsSetup, onPreview, onSettings }: {
  issue: MailboxIssue;
  account: SendingAccount;
  health?: MailboxHealth;
  canEdit: boolean;
  busy: boolean;
  dnsProvider: string;
  onDnsProviderChange: (provider: string) => void;
  onVerify: () => void;
  onDnsSetup: () => void;
  onPreview: () => void;
  onSettings: () => void;
}) {
  const domain = health?.domain;
  const dnsIssue = issue.resource === "domain" && !domain?.providerOwned;
  const dnsSetup = dnsIssue && ["spf", "dkim", "dmarc", "dmarc_alignment", "mx"].includes(issue.checkKey);
  const connectionIssue = ["provider_auth", "smtp_security", "imap_monitor", "reply_monitor"].includes(issue.checkKey);
  const providerGuide = DNS_PROVIDER_GUIDES[dnsProvider as keyof typeof DNS_PROVIDER_GUIDES];
  return <div className="space-y-4">
    <div><h4 className="text-xs font-semibold text-slate-900">What is the problem?</h4><p className="mt-1 text-sm leading-relaxed text-slate-600">{issue.found || issue.issue}</p></div>
    <div><h4 className="text-xs font-semibold text-slate-900">What is affected?</h4><p className="mt-1 text-sm text-slate-600">{issue.resource === "domain" ? `Sending domain ${domain?.domain ?? account.email.split("@").pop()}` : `Mailbox ${account.email}`}</p></div>
    {(issue.why || issue.impact) && <div><h4 className="text-xs font-semibold text-slate-900">Why it matters</h4><p className="mt-1 text-sm leading-relaxed text-slate-600">{issue.why || issue.impact}</p></div>}
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
      <p className="text-sm font-semibold text-slate-900">Where to fix this</p>
      <div className="mt-2 flex items-center gap-2"><MailboxAvatar account={account} size="sm" /><div><p className="text-sm font-medium text-slate-800">{providerName(account)}</p><p className="text-xs text-slate-500">Email provider</p></div></div>
      {dnsIssue && <div className="mt-3 border-t border-slate-200 pt-3">
        <label className="block text-xs font-medium text-slate-700">Where do you manage DNS for {domain?.domain}?
          <select value={dnsProvider} onChange={(event) => onDnsProviderChange(event.target.value)} className="mt-1.5 block h-9 w-full rounded-md border border-slate-200 bg-white px-2 text-sm">
            <option value="">Select DNS provider (if known)</option>
            {[...Object.keys(DNS_PROVIDER_GUIDES), "Other provider"].map((name) => <option key={name}>{name}</option>)}
          </select>
        </label>
        {providerGuide ? <div className="mt-3 space-y-2">
          <ol className="space-y-1.5 text-sm leading-relaxed text-slate-600">
            <li><span className="font-medium text-slate-800">1. </span>{providerGuide.navigation}</li>
            <li><span className="font-medium text-slate-800">2. </span>{providerGuide.instruction}</li>
            <li><span className="font-medium text-slate-800">3. </span>Use the issue-specific instructions and record values below. Save the change and return here to verify.</li>
          </ol>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" asChild><a href={providerGuide.dashboard} target="_blank" rel="noopener noreferrer">Open {dnsProvider}<IconExternalLink className="ml-1 h-3.5 w-3.5" /></a></Button>
            <Button size="sm" variant="ghost" asChild><a href={providerGuide.documentation} target="_blank" rel="noopener noreferrer">Official DNS guide<IconExternalLink className="ml-1 h-3.5 w-3.5" /></a></Button>
          </div>
        </div> : <p className="mt-1.5 text-xs text-slate-500">{dnsProvider ? `Open the DNS management console for ${domain?.domain} and find its existing records.` : "Your DNS provider may be different from your email host or domain registrar."}</p>}
      </div>}
    </div>
    <div><h4 className="text-xs font-semibold text-slate-900">What to do</h4>
      {issue.steps.length > 0 && <ol className="mt-2 space-y-2">
        {issue.steps.map((step, index) => <li key={`${index}-${step}`} className="flex items-start gap-2 text-sm leading-relaxed text-slate-600"><span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-600">{index + 1}</span><span>{connectionIssue && /click reconnect|^reconnect, then/i.test(step) ? "Check account access with your email provider. Re-run the health check after access is restored." : step}</span></li>)}
      </ol>}
      {!issue.steps.length && <p className="mt-1 text-sm text-slate-600">{issue.recommendedAction || "Recheck this mailbox to get current evidence."}</p>}
      {connectionIssue && account.provider !== "ses" && <p className="mt-2 text-xs leading-relaxed text-slate-500">In-place reconnection and credential rotation are not available on this screen. Do not remove a mailbox that is used by campaigns just to clear a warning.</p>}
    </div>
    {issue.record && <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><p className="text-xs font-semibold text-slate-900">Suggested DNS record</p><Button size="sm" variant="outline" className="h-7 gap-1" onClick={() => void copy(`${issue.record!.type} ${issue.record!.name} ${issue.record!.value}`)}><IconCopy className="h-3.5 w-3.5" />Copy record</Button></div>
      <p className="text-xs text-slate-500">{issue.record.type} · {issue.record.name}</p><code className="mt-1 block break-all text-xs text-slate-800">{issue.record.value}</code>
      <p className="mt-2 text-xs text-slate-500">Review existing records before changing DNS. Do not add a duplicate SPF record.</p>
    </div>}
    {issue.dnsWaitNote && <p className="text-xs leading-relaxed text-slate-500">{issue.dnsWaitNote}</p>}
    <div><h4 className="text-xs font-semibold text-slate-900">How to verify</h4><p className="mt-1 text-sm text-slate-600">After the change, press Verify again. The check will show whether the issue is resolved, still present, temporarily unverifiable, or waiting on DNS.</p></div>
    <div className="flex flex-wrap gap-2">
      {canEdit && <Button size="sm" className="gap-1.5" disabled={busy} onClick={onVerify}><IconRefresh className={cn("h-4 w-4", busy && "animate-spin")} />{busy ? "Checking…" : "Verify again"}</Button>}
      {dnsSetup && (domain?.sesDomainId ? <Button variant="outline" size="sm" asChild><Link href={`/email/domains/${domain.sesDomainId}/verify`}>Domain setup guide <IconExternalLink className="ml-1 h-3.5 w-3.5" /></Link></Button> : <Button variant="outline" size="sm" onClick={onDnsSetup}>Provider setup guide</Button>)}
      {canEdit && dnsSetup && domain?.dnsApplyAvailable && <Button variant="outline" size="sm" disabled={busy} onClick={onPreview}>Preview Cloudflare changes</Button>}
      {canEdit && !dnsIssue && account.provider !== "ses" && <Button size="sm" variant="outline" onClick={onSettings}>Account settings</Button>}
      <Button size="sm" variant="ghost" onClick={() => void copy([issue.title, issue.found, issue.why, ...issue.steps, issue.record && `${issue.record.type} ${issue.record.name} ${issue.record.value}`].filter(Boolean).join("\n"))}>Copy fix instructions</Button>
    </div>
  </div>;
}

export function AccountHealthDetails({
  account, health, healthLoading, healthError, canEdit, busy, cooldown, verifyNote,
  onBack, onRecheck, onDnsSetup, onPreview, onTogglePause, onDelete,
}: {
  account: SendingAccount;
  health?: MailboxHealth;
  healthLoading: boolean;
  healthError: boolean;
  canEdit: boolean;
  busy: boolean;
  cooldown: boolean;
  verifyNote?: string | null;
  onBack: () => void;
  onRecheck: (issue?: MailboxIssue) => void;
  onDnsSetup: () => void;
  onPreview: () => void;
  onTogglePause: () => void;
  onDelete: () => void;
}) {
  const [dnsProvider, setDnsProvider] = useState("");
  const [fixIssue, setFixIssue] = useState<MailboxIssue | null>(null);
  const domain = health?.domain;
  const mailbox = health?.mailbox;
  const issues = useMemo(() => getMailboxIssues(health), [health]);
  const status = getMailboxStatus(health);
  const operational = mailbox?.operationalState ?? account.status;
  const isSes = account.provider === "ses";
  const canPause = account.status === "active" && (!mailbox?.operationalState || mailbox.operationalState === "active" || mailbox.operationalState === "deferred");
  const canResume = account.status === "paused" && mailbox?.operationalState === "manually_paused" && !healthError && !healthLoading;
  const settingsHref = isSes ? "/email/domains" : `/email/sending-accounts/${account.id}/settings`;
  const domainKeys = ["spf", "dkim", "dmarc", "mx"];
  const extraDomainKeys = Array.from(new Set((domain?.checks ?? []).map((check) => check.checkKey))).filter((key) => !domainKeys.includes(key));
  const accountKeys = Array.from(new Set(["provider_auth", "reply_monitor", ...(account.provider === "smtp" ? ["smtp_security", "imap_monitor"] : []), ...(mailbox?.checks?.map((check) => check.checkKey) ?? [])]));
  const warning = coldOutreachWarning(account.coldOutreachRecommended, account.accountType);
  const authMethod = account.provider === "smtp" ? "SMTP / IMAP" : isSes ? "SES identity" : "OAuth";
  const connection = operational === "disconnected" ? "Disconnected" : account.status === "error" ? "Error" : "Connected";

  return <div className="space-y-3">
    <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-sm text-slate-600 hover:text-slate-900"><IconArrowLeft className="h-4 w-4" />All accounts</button>
    <section className="rounded-lg border border-slate-200 bg-white px-3 py-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <MailboxAvatar account={account} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-base font-semibold text-slate-950" title={account.email}>{account.email}</h2>
              <HealthBadge status={healthLoading && !health ? "checking" : status} compact />
            </div>
            <p className="mt-0.5 text-xs text-slate-500">{providerName(account)} · {OPERATION_LABELS[operational] ?? operational} · Last checked {formatChecked(mailbox?.lastChecked ?? mailbox?.coverage.lastChecked)}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {canEdit && account.status !== "error" && <Button size="sm" className="h-8 gap-1.5" disabled={busy || !(canPause || canResume)} onClick={onTogglePause} title={account.status === "paused" && !canResume ? (mailbox?.operationalState === "safety_paused" ? "Safety pause must be cleared before resume" : "Resume is blocked until health evidence is current and the mailbox is manually paused") : undefined}>{account.status === "paused" ? <IconPlayerPlay className="h-4 w-4" /> : <IconPlayerPause className="h-4 w-4" />}{account.status === "paused" ? "Resume sending" : "Pause sending"}</Button>}
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="outline" size="icon" className="h-8 w-8" aria-label="Account actions"><IconDots className="h-4 w-4" /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {canEdit && <DropdownMenuItem onClick={() => onRecheck()}>Recheck health</DropdownMenuItem>}
              <DropdownMenuItem asChild><Link href={settingsHref}>{isSes ? "Manage domains" : "Edit settings"}</Link></DropdownMenuItem>
              {canEdit && !isSes && <><DropdownMenuSeparator /><DropdownMenuItem className="text-rose-700" onClick={onDelete}>Remove account</DropdownMenuItem></>}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </section>

    <section className="rounded-lg border border-slate-200 bg-white px-4 py-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Account details</h3>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" className="h-8" asChild><Link href={settingsHref}>{isSes ? "Manage domains" : "Edit settings"}</Link></Button>
          <Button size="sm" variant="outline" className="h-8" disabled title="Reconnect is not supported yet">Reconnect</Button>
        </div>
      </div>
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
        <div><dt className="text-xs text-slate-500">Email address</dt><dd className="font-medium text-slate-900">{account.email}</dd></div>
        <div><dt className="text-xs text-slate-500">Email provider</dt><dd className="font-medium text-slate-900">{providerName(account)}</dd></div>
        <div><dt className="text-xs text-slate-500">Authentication</dt><dd className="font-medium text-slate-900">{authMethod} · credentials masked</dd></div>
        <div><dt className="text-xs text-slate-500">Connection</dt><dd className="font-medium text-slate-900">{connection}</dd></div>
        <div><dt className="text-xs text-slate-500">Sender name</dt><dd className="font-medium text-slate-900">{account.displayName || "Not set"}</dd></div>
        <div><dt className="text-xs text-slate-500">Sending limit / today</dt><dd className="font-medium text-slate-900"><SendUsage account={account} health={health} /></dd></div>
      </dl>
      <p className="mt-2 text-xs text-slate-500">Reconnect and credential update are not available yet. Account settings can change sender name and sending limits. Existing secrets are never shown.</p>
      {(account.pauseReason || warning) && <p className="mt-2 text-xs text-amber-800">{account.pauseReason || warning}</p>}
    </section>

    <section className="rounded-lg border border-slate-200 bg-white px-4 py-3">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Issues requiring attention</h3>
      {verifyNote && <p className="mt-2 text-xs text-slate-600">{verifyNote}</p>}
      {healthError || !health ? <p className="py-3 text-sm text-slate-500">{healthLoading ? "Loading health checks…" : "Health data is unavailable. Refresh to retrieve current checks."}</p> :
        issues.length ? <div className="mt-2 grid gap-2 lg:grid-cols-2">{issues.map((issue) => {
          const tone = checkStatus(issue, (issue.resource === "domain" ? domain : mailbox)?.checks?.find((item) => item.checkKey === issue.checkKey));
          return <article key={`${issue.resource}:${issue.checkKey}`} className="rounded-lg border border-slate-200 p-3">
            <div className="flex items-start gap-2">
              <IconAlertTriangle className={cn("mt-0.5 h-4 w-4 shrink-0", tone.tone === "critical" ? "text-rose-600" : "text-amber-600")} />
              <div className="min-w-0 flex-1">
                <h4 className="text-sm font-semibold text-slate-900">{issue.title || issue.issue}</h4>
                <p className="mt-0.5 text-xs text-slate-600">{issue.sendingImpactLabel || issue.why || issue.issue}</p>
                {issue.resource === "domain" && <p className="mt-1 text-xs text-slate-500">Affected domain: {domain?.domain}</p>}
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" variant="outline" className="h-8" onClick={() => setFixIssue(issue)}>How to fix</Button>
              {canEdit && <Button size="sm" className="h-8" disabled={busy || cooldown} onClick={() => onRecheck(issue)}>{busy ? "Checking…" : "Verify again"}</Button>}
            </div>
          </article>;
        })}</div> : <p className="py-3 text-sm text-slate-600">{status === "healthy" ? "No active issues found." : "No confirmed issues yet. Some checks are pending or unverified."}</p>}
    </section>

    <section className="rounded-lg border border-slate-200 bg-white px-4 py-3">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Campaigns using this account{mailbox?.affectedCampaigns ? ` (${mailbox.affectedCampaigns.length})` : ""}</h3>
      {mailbox?.affectedCampaigns === undefined ? <p className="py-2 text-sm text-slate-500">Campaign associations are not available.</p> :
        mailbox.affectedCampaigns.length === 0 ? <p className="py-2 text-sm text-slate-500">No campaigns are associated with this account.</p> :
        <div className="mt-1 divide-y divide-slate-100">{mailbox.affectedCampaigns.map((campaign) => <Link key={campaign.id} href={`/email/campaigns/${campaign.id}`} className="flex items-center justify-between gap-3 py-2 text-sm hover:text-brand-main"><span className="min-w-0 truncate font-medium text-slate-800">{campaign.name}</span><span className="shrink-0 text-xs capitalize text-slate-500">{campaign.status.replace(/_/g, " ")}{operational !== "active" ? ` · mailbox ${OPERATION_LABELS[operational] ?? operational}` : ""}</span></Link>)}</div>}
    </section>

    <section className="rounded-lg border border-slate-200 bg-white px-4 py-1">
      <h3 className="pt-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Additional information</h3>
      <Accordion type="multiple" className="w-full">
        <AccordionItem value="dns">
          <AccordionTrigger className="py-3 text-sm hover:no-underline">Domain authentication · {domain?.providerOwned ? "Provider-managed" : accordionSummary(domain, domainKeys)}</AccordionTrigger>
          <AccordionContent>
            <p className="text-sm text-slate-500">{domain?.domain ?? account.email.split("@").pop()}</p>
            {domain?.isolationLimited && <p className="mt-2 text-xs text-slate-500">Shared domain across workspaces. Some cached checks are unavailable.</p>}
            {domain?.providerOwned ? <p className="py-2 text-sm text-slate-600">DNS is managed by the email provider for this domain.</p> : <CheckRows resource={domain} keys={domainKeys} />}
            {!domain?.providerOwned && extraDomainKeys.length > 0 && <CheckRows resource={domain} keys={extraDomainKeys} />}
          </AccordionContent>
        </AccordionItem>
        <AccordionItem value="connection">
          <AccordionTrigger className="py-3 text-sm hover:no-underline">Connection diagnostics · {accordionSummary(mailbox, accountKeys)}</AccordionTrigger>
          <AccordionContent>
            <CheckRows resource={mailbox} keys={accountKeys} />
            <p className="mt-2 text-xs text-slate-500">Checks reflect available monitoring evidence. Live OAuth, IMAP and SMTP probes are pending HC-02.</p>
          </AccordionContent>
        </AccordionItem>
        <AccordionItem value="stats">
          <AccordionTrigger className="py-3 text-sm hover:no-underline">Sending statistics and reputation</AccordionTrigger>
          <AccordionContent>
            <dl className="grid gap-2 text-sm sm:grid-cols-3">
              <div><dt className="text-xs text-slate-500">Sent today</dt><dd>{mailbox?.sendsToday ?? account.sendsToday}</dd></div>
              <div><dt className="text-xs text-slate-500">Sent 7 days</dt><dd>{mailbox?.sent7d ?? account.sent7Days ?? "—"}</dd></div>
              <div><dt className="text-xs text-slate-500">Bounce rate 7 days</dt><dd>{(mailbox?.sent7d ?? account.sent7Days ?? 0) > 0 && account.bounceRate != null ? `${account.bounceRate.toFixed(1)}%` : "—"}</dd></div>
            </dl>
          </AccordionContent>
        </AccordionItem>
        <AccordionItem value="advanced">
          <AccordionTrigger className="py-3 text-sm hover:no-underline">Advanced account configuration</AccordionTrigger>
          <AccordionContent>
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between gap-3"><dt className="text-slate-500">Provider daily limit</dt><dd>{mailbox?.cap ?? account.dailySendLimit ?? "—"}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-slate-500">Campaign daily cap</dt><dd>{account.campaignDailyLimit ?? "—"}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-slate-500">Minimum wait</dt><dd>{account.minWaitMinutes == null ? "—" : `${account.minWaitMinutes} min`}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-slate-500">Connected</dt><dd>{formatChecked(account.createdAt)}</dd></div>
            </dl>
          </AccordionContent>
        </AccordionItem>
        <AccordionItem value="technical">
          <AccordionTrigger className="py-3 text-sm hover:no-underline">Technical details</AccordionTrigger>
          <AccordionContent>
            <p className="text-xs text-slate-500">Workspace {mailbox?.workspaceId ?? domain?.workspaceId ?? "current"} · Account {account.id} · Provider {account.provider}</p>
            <p className="mt-1 text-xs text-slate-500">Infrastructure status is separate from sending pause state. A paused mailbox can still be healthy.</p>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
    </section>

    <Dialog open={!!fixIssue} onOpenChange={(open) => { if (!open) setFixIssue(null); }}>
      <DialogContent className="max-h-[85vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{fixIssue?.title || fixIssue?.issue || "How to fix"}</DialogTitle>
          <DialogDescription>{fixIssue?.resource === "domain" ? domain?.domain : account.email}</DialogDescription>
        </DialogHeader>
        {fixIssue && <IssueFixPanel issue={fixIssue} account={account} health={health} canEdit={canEdit} busy={busy || cooldown} dnsProvider={dnsProvider} onDnsProviderChange={setDnsProvider}
          onVerify={() => onRecheck(fixIssue)} onDnsSetup={onDnsSetup} onPreview={onPreview} onSettings={() => { window.location.assign(settingsHref); }} />}
      </DialogContent>
    </Dialog>
  </div>;
}

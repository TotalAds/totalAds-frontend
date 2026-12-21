import type {
  InfrastructureHealthStatus,
  SenderHealthAccount,
  SenderHealthDomain,
  SenderHealthIssue,
  SenderHealthResponse,
  SendingAccount,
} from "@/utils/api/emailClient";

export type MailboxHealth = {
  mailbox?: SenderHealthAccount;
  domain?: SenderHealthDomain;
};

export function indexMailboxHealth(health: SenderHealthResponse | null) {
  const index = new Map<string, MailboxHealth>();
  for (const domain of health?.domains ?? []) {
    for (const mailbox of domain.accounts) {
      index.set(String(mailbox.senderId), { mailbox, domain });
    }
  }
  return index;
}

export const HEALTH_LABELS: Record<InfrastructureHealthStatus, string> = {
  healthy: "Healthy",
  warning: "Needs attention",
  critical: "Critical",
  checking: "Checking",
  unknown: "Not verified",
};

export const HEALTH_STYLES: Record<InfrastructureHealthStatus, string> = {
  healthy: "border-emerald-200 bg-emerald-50 text-emerald-700",
  warning: "border-amber-200 bg-amber-50 text-amber-800",
  critical: "border-rose-200 bg-rose-50 text-rose-700",
  checking: "border-sky-200 bg-sky-50 text-sky-700",
  unknown: "border-slate-200 bg-slate-50 text-slate-600",
};

export const OPERATION_LABELS: Record<string, string> = {
  active: "Active",
  manually_paused: "Paused",
  safety_paused: "Paused",
  disconnected: "Disconnected",
  deferred: "Deferred",
  error: "Error",
  paused: "Paused",
  warming: "Warming up",
};

const rank: Record<InfrastructureHealthStatus, number> = {
  critical: 0, warning: 1, checking: 2, unknown: 3, healthy: 4,
};

export function getMailboxStatus(health?: MailboxHealth): InfrastructureHealthStatus {
  if (!health?.mailbox) return "unknown";
  const states: InfrastructureHealthStatus[] = [
    health.mailbox.infrastructureStatus ?? "unknown",
  ];
  if (!health.domain?.providerOwned) {
    states.push(health.domain?.infrastructureStatus ?? "unknown");
  }
  for (const issue of getMailboxIssues(health)) {
    if (issue.fresh === false) continue;
    if (issue.result === "fail" && issue.severity === "critical") states.push("critical");
    if (issue.result === "fail" && issue.severity === "recommended") states.push("warning");
    if (issue.checkKey === "reply_monitor" && issue.result !== "pass") states.push("unknown");
  }
  if (health.mailbox.stale || (!health.domain?.providerOwned && health.domain?.stale)) {
    states.push("unknown");
  }
  return states.sort((a, b) => rank[a] - rank[b])[0];
}

export type MailboxIssue = SenderHealthIssue & { resource: "domain" | "mailbox" };

export function getMailboxIssues(health?: MailboxHealth): MailboxIssue[] {
  const issues: MailboxIssue[] = [
    ...(health?.domain?.issues ?? []).map((issue) => ({ ...issue, resource: "domain" as const })),
    ...(health?.mailbox?.issues ?? []).map((issue) => ({ ...issue, resource: "mailbox" as const })),
  ];
  const severityRank: Record<string, number> = { critical: 0, recommended: 1, pending: 2, info: 3 };
  return issues.filter((issue) => issue.result !== "pass" && issue.code !== "P1" && issue.listingDetail !== "provider_owned_domain" && (
    issue.showsCard || ["reply_monitor", "imap_monitor", "smtp_security"].includes(issue.checkKey) ||
    issue.listingDetail === "selector_unknown"
  )).sort((a, b) => (severityRank[a.severity] ?? 4) - (severityRank[b.severity] ?? 4));
}

export function providerName(account: SendingAccount) {
  if (account.provider === "ses") return "Amazon SES";
  if (account.provider === "gmail") return account.email.toLowerCase().endsWith("@gmail.com") || account.email.toLowerCase().endsWith("@googlemail.com") ? "Gmail" : "Google Workspace";
  if (account.provider === "outlook") return "Microsoft Outlook / 365";
  const family = account.senderProviderFamily || account.provider;
  const names: Record<string, string> = {
    gmail: "Google", google: "Google", outlook: "Microsoft 365", microsoft: "Microsoft 365",
    zoho: "Zoho Mail", smtp: "Custom SMTP", other_smtp: "Custom SMTP",
    yahoo: "Yahoo Mail", apple_icloud: "iCloud", proton: "Proton Mail", fastmail: "Fastmail",
  };
  return names[family] ?? family;
}

export function formatChecked(value?: string | null) {
  if (!value) return "Not checked";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not checked";
  return date.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export const CHECK_NAMES: Record<string, string> = {
  spf: "SPF", dkim: "DKIM", dmarc: "DMARC", mx: "MX records",
  dns_resolution: "DNS resolution", dmarc_alignment: "DMARC alignment",
  provider_auth: "Account authentication", smtp_security: "SMTP connection",
  imap_monitor: "IMAP access", reply_monitor: "Reply monitoring",
  bounce_rate: "Permanent bounces", complaint_rate: "Spam complaints",
  provider_reject: "Provider rejections", provider_delay: "Delivery delays",
  provider_throttle: "Provider throttling", personal_mailbox: "Mailbox type",
  daily_limit: "Daily limit", domain_blocklist: "Domain blocklist",
  ip_blocklist: "Sending IP blocklist", https: "Website HTTPS", daily_cap: "Sending cap", warmup: "Warmup status",
  website_parking: "Website status", domain_age: "Domain age", primary_domain: "Primary domain",
  bimi: "BIMI", mta_sts: "MTA-STS", tls_rpt: "TLS reporting",
};

export function checkName(key: string) {
  return CHECK_NAMES[key] ?? key.replace(/_/g, " ");
}

export function buildMailboxRows(accounts: SendingAccount[], healthIndex: Map<string, MailboxHealth>) {
  return accounts.map((account) => {
    const health = healthIndex.get(String(account.id));
    const status = getMailboxStatus(health);
    const operational = health?.mailbox?.operationalState ?? (account.status === "paused" ? "manually_paused" : account.status);
    const sent = health?.mailbox?.sendsToday ?? account.sendsToday;
    const cap = account.campaignDailyLimit ?? account.dailySendLimit ?? health?.mailbox?.cap ?? null;
    return {
      account,
      health,
      status,
      operational,
      issues: getMailboxIssues(health),
      domain: health?.domain?.domain ?? (account.email.split("@").pop() || "").toLowerCase(),
      provider: providerName(account),
      sent,
      cap,
      usage: cap && cap > 0 ? sent / cap : sent,
    };
  });
}

export function checkStatus(issue?: SenderHealthIssue, unified?: { result: string; fresh: boolean }) {
  const result = unified?.result ?? issue?.result;
  if (issue?.listingDetail === "provider_owned_domain" || issue?.code === "P1") {
    return { label: "Not applicable", tone: "unknown" as const };
  }
  if (unified?.fresh === false || issue?.fresh === false) return { label: "Stale", tone: "unknown" as const };
  if (issue?.listingDetail === "selector_unknown" || result === "not_verified") {
    return { label: "Not verified", tone: "unknown" as const };
  }
  if (result === "pass") return { label: "Passed", tone: "healthy" as const };
  if (result === "fail") return {
    label: issue?.severity === "critical" ? "Critical" : "Needs attention",
    tone: issue?.severity === "critical" ? "critical" as const : "warning" as const,
  };
  if (result === "pending") return { label: "Pending", tone: "checking" as const };
  if (result === "not_configured") return { label: "Not configured", tone: "unknown" as const };
  if (result === "limited") return { label: "Limited data", tone: "unknown" as const };
  return { label: "Not verified", tone: "unknown" as const };
}

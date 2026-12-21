"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";

import { AGENCY_CAMPAIGN_TEMPLATES } from "@/lib/agencyCampaignTemplates";
import { INBOX_CAMPAIGN_DOMAIN_ID } from "@/lib/campaignDomain";
import type { AgencyOnboardingProgress } from "@/lib/agencyOnboarding";
import apiClient from "@/utils/api/apiClient";
import {
  addLeadsToCampaign,
  getCampaignById,
  getCampaignEligibility,
  getLeads,
  getSenderHealth,
  listSendingAccounts,
  sendCampaign,
  type Campaign,
  type Lead,
  type SendingAccount,
} from "@/utils/api/emailClient";

function leadValue(lead: Lead, key: string) {
  const custom = (lead.customFields || {}) as Record<string, unknown>;
  const firstName = String(lead.name || "").trim().split(/\s+/)[0] || "";
  const map: Record<string, string> = {
    firstName,
    name: lead.name || "",
    email: lead.email || "",
    companyName: String(lead.company || custom.company || custom.companyName || ""),
    company: String(lead.company || custom.company || custom.companyName || ""),
    senderName: "your name",
  };
  return String(custom[key] ?? map[key] ?? "");
}

function fillTemplate(value: string, lead: Lead | null) {
  if (!lead) return value;
  return value.replace(/\{\{\s*([^}]+)\s*\}\}/g, (_, raw) => {
    const key = String(raw).trim();
    return leadValue(lead, key) || `{{${key}}}`;
  });
}

function sequenceVariables(campaign: Campaign | null) {
  const text = (campaign?.sequence || [])
    .map((step) => `${step.subject || ""} ${step.body || ""}`)
    .join(" ");
  return Array.from(text.matchAll(/\{\{\s*([^}]+)\s*\}\}/g), (match) => match[1].trim());
}

export function ReviewLaunchStep({
  progress,
  busy,
  onLaunchStarted,
}: {
  progress: AgencyOnboardingProgress;
  busy: boolean;
  onLaunchStarted: () => Promise<void>;
}) {
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [accounts, setAccounts] = useState<SendingAccount[]>([]);
  const [healthNote, setHealthNote] = useState("");
  const [criticalHealth, setCriticalHealth] = useState(false);
  const [replyReady, setReplyReady] = useState(false);
  const [eligible, setEligible] = useState(true);
  const [eligibilityReason, setEligibilityReason] = useState("");
  const [postalReady, setPostalReady] = useState(false);
  const [previewIndex, setPreviewIndex] = useState(0);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const [campaignData, leadPage, sendingAccounts, health, eligibility, profile] =
          await Promise.all([
            progress.campaignId
              ? getCampaignById(INBOX_CAMPAIGN_DOMAIN_ID, progress.campaignId)
              : Promise.resolve(null),
            getLeads(1, 25),
            listSendingAccounts().catch(() => []),
            getSenderHealth().catch(() => null),
            getCampaignEligibility().catch(() => null),
            apiClient.get("/settings/profile").catch(() => null),
          ]);
        if (!active) return;
        setCampaign(campaignData);
        setLeads(leadPage.data.leads || []);
        setAccounts(sendingAccounts);
        const critical = health?.domains.some(
          (domain) =>
            domain.status === "critical" ||
            domain.accounts.some((account) => account.status === "critical"),
        );
        const replyOk = Boolean(
          health?.domains.some((domain) =>
            domain.accounts.some((account) =>
              account.issues.some(
                (issue) =>
                  (issue.checkKey === "reply_monitor" || issue.checkKey === "imap_monitor") &&
                  issue.result === "pass",
              ),
            ),
          ),
        );
        setCriticalHealth(Boolean(critical));
        setReplyReady(replyOk);
        setHealthNote(
          critical
            ? "A sending check needs attention before this campaign can launch."
            : health?.domains.length
              ? "Mailbox health looks ready enough to continue."
              : "Connect a mailbox so we can check sending health.",
        );
        if (eligibility && eligibility.eligible === false) {
          setEligible(false);
          setEligibilityReason(
            eligibility.ineligibleReason ||
              "Your current plan does not include campaign sending.",
          );
        }
        const data = profile?.data?.data ?? profile?.data ?? {};
        setPostalReady(
          Boolean(
            String(data.companyAddress || "").trim() &&
              String(data.companyCity || "").trim() &&
              String(data.companyZipcode || "").trim() &&
              String(data.companyCountry || "").trim(),
          ),
        );
      } catch {
        if (active) setError("We couldn't load the campaign review. Try again.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [progress.campaignId]);

  const template = AGENCY_CAMPAIGN_TEMPLATES.find((item) => item.id === progress.templateId);
  const previewLead = leads[previewIndex] || null;
  const firstStep = campaign?.sequence?.[0];
  const missingFields = useMemo(() => {
    if (!previewLead) return [] as string[];
    const keys = sequenceVariables(campaign).filter((key) => key !== "senderName");
    return [...new Set(keys.filter((key) => !leadValue(previewLead, key)))];
  }, [previewLead, campaign]);

  const campaignLeadCount = campaign?.leadIds?.length || campaign?.totalLeads || 0;
  const unsubscribeReady = Boolean(campaign?.unsubscribeLinkText || campaign);
  const checks = [
    {
      ok: accounts.length > 0,
      blocking: true,
      label: accounts.length ? "Mailbox connected" : "Connect a sending mailbox",
    },
    {
      ok: !criticalHealth && accounts.length > 0,
      blocking: true,
      label: healthNote,
    },
    {
      ok: replyReady || (campaign?.sequence?.length || 0) <= 1,
      blocking: (campaign?.sequence?.length || template?.steps.length || 0) > 1,
      label: replyReady
        ? "Reply monitoring operational"
        : "Reply monitoring is not confirmed. Automated follow-ups need a working inbox connection.",
    },
    {
      ok: campaignLeadCount > 0 || leads.length > 0,
      blocking: true,
      label:
        campaignLeadCount > 0
          ? `${campaignLeadCount} prospects on this campaign`
          : leads.length
            ? `${leads.length} imported prospects ready to add`
            : "Import at least one valid prospect",
    },
    {
      ok: missingFields.length === 0,
      blocking: true,
      label: missingFields.length
        ? `Fill these prospect fields before launch: ${missingFields.join(", ")}`
        : "Required personalization fields are present",
    },
    {
      ok: Boolean(campaign?.scheduleConfig || progress.timezone),
      blocking: true,
      label: "Sending schedule configured",
    },
    {
      ok: unsubscribeReady,
      blocking: true,
      label: "Unsubscribe handling enabled",
    },
    {
      ok: postalReady,
      blocking: false,
      label: postalReady
        ? "Business postal address saved"
        : "We'll ask for your business postal address before the first send.",
    },
    {
      ok: eligible,
      blocking: true,
      label: eligible ? "Plan includes campaign sending" : eligibilityReason,
    },
  ];
  const canLaunch = checks.every((check) => check.ok || !check.blocking) && confirmed && !busy;

  async function launch() {
    if (!progress.campaignId) return;
    setError("");
    try {
      if (!(campaign?.leadIds?.length) && leads.length) {
        await addLeadsToCampaign(
          INBOX_CAMPAIGN_DOMAIN_ID,
          progress.campaignId,
          leads.map((lead) => lead.id),
        );
      }
      await sendCampaign(INBOX_CAMPAIGN_DOMAIN_ID, progress.campaignId, {
        requireLeadVerification: true,
      });
      await onLaunchStarted();
    } catch (launchError: unknown) {
      const message =
        launchError instanceof Error ? launchError.message : "Launch failed.";
      if (message !== "Launch cancelled.") setError(message);
    }
  }

  if (loading) return <p className="text-sm text-slate-500">Loading your campaign review…</p>;

  return (
    <div className="space-y-5">
      <p className="text-sm text-slate-600">
        Nothing sends until you confirm. You can still personalize the sequence
        in the campaign builder or save this as a draft.
      </p>
      <div className="grid gap-4 lg:grid-cols-2">
        <dl className="space-y-2 rounded-xl border border-slate-200 bg-white p-4 text-sm">
          {[
            ["Campaign", campaign?.name || template?.name || "Draft campaign"],
            ["Target market", progress.markets.join(", ") || "Not set"],
            ["Prospects", String(campaignLeadCount || leads.length || 0)],
            ["Sending accounts", String(accounts.length)],
            ["Sequence", `${campaign?.sequence?.length || template?.steps.length || 0} emails`],
            ["Sending schedule", progress.timezone || "Account default"],
            ["Daily limit", "Based on mailbox readiness"],
            ["Stop on reply", "Enabled"],
            ["Unsubscribe handling", "Enabled"],
          ].map(([label, value]) => (
            <div key={label} className="flex justify-between gap-4">
              <dt className="text-slate-500">{label}</dt>
              <dd className="text-right font-medium text-slate-900">{value}</dd>
            </div>
          ))}
        </dl>
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="mb-2 flex items-center justify-between gap-3">
              <p className="text-sm font-semibold">Personalization preview</p>
              {leads.length > 1 && (
                <button
                  type="button"
                  className="text-sm text-blue-700"
                  onClick={() => setPreviewIndex((previewIndex + 1) % leads.length)}
                >
                  Next prospect
                </button>
              )}
            </div>
            {previewLead && firstStep ? (
              <>
                <p className="text-xs text-slate-500">To {previewLead.email}</p>
                <p className="mt-2 font-medium">{fillTemplate(firstStep.subject, previewLead)}</p>
                <div
                  className="mt-2 text-sm text-slate-700 [&_p]:my-2"
                  dangerouslySetInnerHTML={{
                    __html: fillTemplate(firstStep.body, previewLead),
                  }}
                />
              </>
            ) : (
              <p className="text-sm text-slate-600">
                Import a prospect to preview how the first email will read.
              </p>
            )}
          </div>
          <ul className="space-y-2 rounded-xl border border-slate-200 p-4 text-sm">
            {checks.map((check) => (
              <li key={check.label} className={check.ok ? "text-emerald-700" : "text-amber-800"}>
                {check.ok ? "✓" : "!"} {check.label}
              </li>
            ))}
          </ul>
        </div>
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-1"
          checked={confirmed}
          onChange={(event) => setConfirmed(event.target.checked)}
        />
        I confirm this campaign is ready to send. Replies will stop the sequence,
        and unsubscribed contacts will not be emailed again.
      </label>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        {progress.campaignId && (
          <Link
            className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium"
            href={`/email/campaigns/${progress.campaignId}?from=onboarding`}
          >
            Personalize in builder
          </Link>
        )}
        <button
          type="button"
          disabled={!canLaunch}
          onClick={() => void launch()}
          className="rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
        >
          Launch campaign
        </button>
      </div>
    </div>
  );
}

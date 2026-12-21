"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "react-hot-toast";

import { AcquisitionFunnel } from "@/components/email-dashboard/AcquisitionFunnel";
import { ActionsRequiredCard } from "@/components/email-dashboard/ActionsRequiredCard";
import { CampaignPerformanceTable } from "@/components/email-dashboard/CampaignPerformanceTable";
import { InfrastructureHealthCard } from "@/components/email-dashboard/InfrastructureHealthCard";
import { RecentRepliesCard } from "@/components/email-dashboard/RecentRepliesCard";
import ContactPlanLimitBanner from "@/components/leads/ContactPlanLimitBanner";
import WorkspaceRoleBanner from "@/components/workspace/WorkspaceRoleBanner";
import { useAuthContext } from "@/context/AuthContext";
import { useWorkspace } from "@/context/WorkspaceContext";
import {
  ContactMetrics,
  EMPTY_ACQUISITION_DASHBOARD,
  getAcquisitionDashboard,
  getContactMetrics,
  getSesCredentialsStatus,
  type AcquisitionDashboard,
} from "@/utils/api/emailClient";
import apiClient, { getEmailProvider, type SesProvider } from "@/utils/api/apiClient";
import {
  hasOnboardingExited,
  progressWasExited,
  type AgencyOnboardingChecklist,
  type AgencyOnboardingProgress,
} from "@/lib/agencyOnboarding";
import { trackEvent } from "@/utils/analytics/track";
import { useEmailProvider } from "@/hooks/useEmailProvider";
import {
  IconAlertTriangle,
  IconMail,
  IconPlus,
  IconSettings,
} from "@tabler/icons-react";

type RangeDays = 7 | 30;

function greetingForNow(name?: string | null) {
  const hour = new Date().getHours();
  const hello =
    hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const first = (name || "").trim().split(/\s+/)[0];
  return first ? `${hello}, ${first}` : hello;
}

export default function DashboardPage() {
  const router = useRouter();
  const { state } = useAuthContext();
  const { role, activeWorkspace, isLoading: workspaceLoading } = useWorkspace();
  const {
    isByoSes,
    isConnectedInboxUser,
    hasConnectedSendingAccount,
    primarySendingMethod,
    sesConnected: byoSesConnected,
  } = useEmailProvider();
  const [loading, setLoading] = useState(true);
  const [dashboard, setDashboard] = useState<AcquisitionDashboard>(
    EMPTY_ACQUISITION_DASHBOARD,
  );
  const [contactMetrics, setContactMetrics] = useState<ContactMetrics | null>(
    null,
  );
  const [range, setRange] = useState<RangeDays>(30);
  const [campaignId, setCampaignId] = useState("");
  const [sesConnected, setSesConnected] = useState(true);

  const [setup, setSetup] = useState<AgencyOnboardingProgress | null>(null);
  const [checklist, setChecklist] = useState<AgencyOnboardingChecklist | null>(
    null,
  );
  const [setupLoaded, setSetupLoaded] = useState(false);
  useEffect(() => {
    let active = true;
    if (state.user)
      apiClient
        .get("/onboarding/agency")
        .then(({ data }) => {
          if (!active) return;
          try {
            setSetup(
              typeof data.progress === "string"
                ? JSON.parse(data.progress)
                : data.progress,
            );
          } catch {
            setSetup(data.progress);
          }
          setChecklist(data.checklist || null);
          setSetupLoaded(true);
        })
        .catch(() => {
          if (active) setSetupLoaded(true);
        });
    return () => {
      active = false;
    };
  }, [state.user?.id]);
  useEffect(() => {
    if (!checklist?.firstReplyReceived) return;
    const key = "leadsnipper:first-reply-tracked";
    if (localStorage.getItem(key) === "1") return;
    trackEvent("first_reply_received");
    localStorage.setItem(key, "1");
  }, [checklist?.firstReplyReceived]);

  useEffect(() => {
    if (!state.isLoading && state.isAuthenticated && state.user) {
      if (
        !state.user.onboardingCompleted &&
        setupLoaded &&
        !progressWasExited(setup) &&
        !hasOnboardingExited()
      ) {
        router.push("/onboarding");
      }
    }
  }, [
    state.isLoading,
    state.isAuthenticated,
    state.user,
    router,
    setupLoaded,
    setup?.exited,
  ]);

  useEffect(() => {
    if (workspaceLoading || !activeWorkspace) return;
    void fetchDashboardData(range, campaignId);
  }, [range, campaignId, workspaceLoading, activeWorkspace?.id]);

  const fetchDashboardData = async (days: RangeDays, selectedCampaignId: string) => {
    try {
      setLoading(true);
      const [acquisition, contactMetricsData] = await Promise.all([
        getAcquisitionDashboard({
          days,
          campaignId: selectedCampaignId || undefined,
        }).catch((err) => {
          console.error("Failed to fetch acquisition dashboard:", err);
          return EMPTY_ACQUISITION_DASHBOARD;
        }),
        getContactMetrics().catch(() => null),
      ]);

      setDashboard(acquisition);
      setContactMetrics(contactMetricsData);

      try {
        const provider = await getEmailProvider();
        const prov = (provider.sesProvider as SesProvider) || null;
        const method = provider.primarySendingMethod ?? null;
        if (prov === "custom" || method === "byo_ses") {
          try {
            const creds = await getSesCredentialsStatus();
            setSesConnected(creds.connected);
          } catch {
            setSesConnected(false);
          }
        }
      } catch {
        // non-fatal
      }
    } catch (error) {
      console.error("Failed to fetch dashboard data:", error);
      toast.error("Failed to load dashboard data");
    } finally {
      setLoading(false);
    }
  };

  const greeting = useMemo(
    () => greetingForNow(state.user?.name),
    [state.user?.name],
  );

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg-100">
        <div className="text-center">
          <div className="mx-auto mb-4 h-12 w-12 animate-spin rounded-full border-4 border-brand-main border-t-transparent" />
          <p className="text-text-200">Loading dashboard...</p>
        </div>
      </div>
    );
  }

  const sesNotConfigured = isByoSes && !byoSesConnected;
  const kpis = dashboard.kpis;

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 via-bg-100 to-bg-100">
      <main className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
        {role && role !== "admin" && (
          <WorkspaceRoleBanner variant="dashboard" />
        )}
        {setup && !setup.dismissed && (
          <section className="rounded-xl border bg-white p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold">Finish setting up LeadSnipper</h2>
              <button
                className="text-sm"
                onClick={async () => {
                  try {
                    await apiClient.patch("/onboarding/agency/dismiss");
                    setSetup({ ...setup, dismissed: true });
                  } catch {
                    toast.error("Couldn’t dismiss the checklist. Try again.");
                  }
                }}
              >
                Dismiss
              </button>
            </div>
            <p className="mt-1 text-sm text-slate-600">
              These items follow your actual mailbox, prospects, and campaigns.
            </p>
            <ul className="my-3 space-y-1 text-sm">
              {[
                [
                  checklist?.agencyProfile ?? Boolean(setup.company),
                  "Complete agency profile",
                ],
                [
                  checklist?.mailboxConnected ||
                    hasConnectedSendingAccount ||
                    byoSesConnected,
                  "Connect sending mailbox",
                ],
                ...(setup.goal === "monitor"
                  ? []
                  : [
                      [
                        checklist?.prospectsImported ||
                          Boolean(contactMetrics?.contacts.total),
                        "Import first prospects",
                      ],
                      [
                        checklist?.campaignCreated ||
                          dashboard.campaigns.length > 0,
                        "Create first campaign",
                      ],
                      [
                        checklist?.campaignLaunched || kpis.emailsSent > 0,
                        "Launch first campaign",
                      ],
                    ]),
              ].map(([done, label]) => (
                <li key={String(label)}>
                  {done ? "✓" : "○"} {label}
                </li>
              ))}
            </ul>
            {!state.user?.onboardingCompleted && (
              <Link
                className="text-sm font-medium text-blue-700"
                href="/onboarding"
              >
                Resume setup
              </Link>
            )}
          </section>
        )}

        <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              {greeting}
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              Here&apos;s how your client acquisition is progressing.
            </p>
          </div>
          <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center xl:justify-end">
            <select
              aria-label="Date range"
              value={range}
              onChange={(e) => setRange(Number(e.target.value) as RangeDays)}
              className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-medium text-slate-800 sm:w-[150px]"
            >
              <option value={30}>Last 30 days</option>
              <option value={7}>Last 7 days</option>
            </select>
            <select
              aria-label="Campaign filter"
              value={campaignId}
              onChange={(e) => setCampaignId(e.target.value)}
              className="h-10 w-full min-w-0 max-w-full truncate rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-medium text-slate-800 sm:w-[220px]"
            >
              <option value="">All campaigns</option>
              {dashboard.campaigns.map((campaign) => (
                <option key={campaign.id} value={campaign.id}>
                  {campaign.name}
                </option>
              ))}
            </select>
            <Link
              href="/email/campaigns"
              className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-brand-main px-4 text-sm font-semibold text-white shadow-sm hover:bg-brand-main/90 sm:w-auto"
            >
              <IconPlus className="h-4 w-4" />
              New campaign
            </Link>
          </div>
        </div>

        {sesNotConfigured && (
          <div className="flex items-start gap-4 rounded-xl border border-amber-300 bg-amber-50 p-5 shadow-sm">
            <IconAlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div className="min-w-0 flex-1">
              <h3 className="mb-1 text-base font-semibold text-gray-900">
                Connect AWS SES to unlock sending
              </h3>
              <p className="mb-3 text-sm text-gray-700">
                Connect AWS SES and import your verified domains and senders to
                start campaigns.
              </p>
              <Link
                href="/email/sending-accounts?showSes=true"
                className="inline-flex items-center gap-2 rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700"
              >
                <IconSettings className="h-4 w-4" />
                Connect AWS SES
              </Link>
            </div>
          </div>
        )}

        {isConnectedInboxUser && !hasConnectedSendingAccount && (
          <div className="flex items-start gap-4 rounded-xl border border-amber-300 bg-amber-50 p-5 shadow-sm">
            <IconAlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div className="min-w-0 flex-1">
              <h3 className="mb-1 text-base font-semibold text-gray-900">
                Connect your sending account
              </h3>
              <p className="mb-3 text-sm text-gray-700">
                Finish setup by connecting your{" "}
                {primarySendingMethod === "gmail"
                  ? "Google"
                  : primarySendingMethod === "outlook"
                    ? "Microsoft"
                    : primarySendingMethod === "zoho"
                      ? "Zoho"
                      : "SMTP"}{" "}
                account before launching campaigns.
              </p>
              <Link
                href={
                  primarySendingMethod === "gmail"
                    ? "/email/sending-accounts?connect=gmail"
                    : primarySendingMethod === "outlook"
                      ? "/email/sending-accounts?connect=outlook"
                      : primarySendingMethod === "zoho"
                        ? "/email/sending-accounts?connect=zoho"
                        : "/email/sending-accounts?showSmtp=true"
                }
                className="inline-flex items-center gap-2 rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700"
              >
                <IconMail className="h-4 w-4" />
                Set up sending account
              </Link>
            </div>
          </div>
        )}

        <ContactPlanLimitBanner metrics={contactMetrics} />

        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[
            {
              label: "Prospects",
              value: kpis.prospectsContacted,
              hint: "Unique leads with a successful send",
            },
            {
              label: "Replies",
              value: kpis.replies,
              hint: "Unique leads with a human reply. Out of office excluded",
            },
            {
              label: "Interested",
              value: kpis.interested,
              hint: "Hot or Warm inbox replies, or marked Interested",
            },
            {
              label: "Meetings",
              value: kpis.meetings,
              hint: "Leads marked Meeting booked. Not guessed from reply text",
            },
          ].map((card) => (
            <div
              key={card.label}
              className="flex min-h-[132px] flex-col justify-between rounded-xl border border-slate-200/80 bg-white p-5 shadow-sm"
            >
              <p className="text-sm font-medium text-slate-500">{card.label}</p>
              <p className="mt-3 text-3xl font-bold tracking-tight text-slate-900">
                {card.value.toLocaleString()}
              </p>
              <p className="mt-2 text-xs leading-5 text-slate-500">{card.hint}</p>
            </div>
          ))}
        </section>

        {kpis.replies > 0 && kpis.interested === 0 ? (
          <p className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">
            {kpis.replies} human {kpis.replies === 1 ? "reply is" : "replies are"} in
            this range, but none are Hot/Warm yet. Open{" "}
            <Link href="/email/inbox" className="font-semibold text-brand-main hover:underline">
              Inbox
            </Link>
            , set Category to Hot or Warm, or set Opportunity to Interested.
          </p>
        ) : null}

        {kpis.interested > 0 && kpis.meetings === 0 ? (
          <p className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">
            Meetings count only after you mark a thread{" "}
            <span className="font-medium text-slate-800">Meeting booked</span> in{" "}
            <Link href="/email/inbox" className="font-semibold text-brand-main hover:underline">
              Inbox
            </Link>
            .
          </p>
        ) : null}

        <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="rounded-xl border border-slate-200/80 bg-white p-6 shadow-sm lg:col-span-2">
            <div className="mb-5 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                Acquisition funnel
              </h2>
              <span className="text-xs font-medium text-slate-500">
                Last {range} days
                {kpis.prospectsContacted > 0
                  ? ` · ${kpis.replyRate.toFixed(1)}% reply rate`
                  : ""}
              </span>
            </div>
            <AcquisitionFunnel
              contacted={dashboard.funnel.contacted}
              steps={[
                { label: "Contacted", value: dashboard.funnel.contacted },
                { label: "Replied", value: dashboard.funnel.replied },
                { label: "Interested", value: dashboard.funnel.interested },
                { label: "Meetings", value: dashboard.funnel.meetings },
              ]}
            />
          </div>
          <InfrastructureHealthCard
            healthyMailboxes={dashboard.secondary.healthyMailboxes}
            totalMailboxes={dashboard.secondary.totalMailboxes}
            activeIncidents={dashboard.secondary.activeIncidents}
            followUpsPending={dashboard.secondary.followUpsPending}
          />
        </section>

        <CampaignPerformanceTable rows={dashboard.campaignPerformance} />

        <section className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <RecentRepliesCard replies={dashboard.recentReplies} />
          <ActionsRequiredCard
            repliesToReview={dashboard.actionsRequired.repliesToReview}
            mailboxIssues={dashboard.actionsRequired.mailboxIssues}
          />
        </section>
      </main>
    </div>
  );
}

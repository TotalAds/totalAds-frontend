"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { toast } from "react-hot-toast";

import { ESP_FAMILIES } from "@/components/campaigns/EspMatchingCard";
import { LargeDailyEmailCapModal } from "@/components/email/LargeDailyEmailCapModal";
import { ProviderLogo, providerLabel } from "@/components/email/ProviderLogo";
import { SenderPacingSettingsForm } from "@/components/email/SenderPacingSettingsForm";
import { Button } from "@/components/ui/button";
import { formatSenderFromPreview } from "@/lib/senderDisplayName";
import {
  isAboveRecommendedDailyEmailCap,
  SENDER_PACING_DEFAULTS,
  SenderPacingFormValues,
} from "@/lib/senderPacing";
import {
  getSendingAccount,
  getSendingAccountWarmup,
  SendingAccount,
  SendingAccountWarmupState,
  updateSendingAccount,
  updateSendingAccountWarmup,
} from "@/utils/api/emailClient";
import {
  IconArrowDownLeft,
  IconArrowLeft,
  IconArrowUpRight,
  IconCheck,
  IconFlame,
  IconInfoCircle,
  IconMail,
  IconRefresh,
  IconSettings,
} from "@tabler/icons-react";

type SettingsTab = "settings" | "warmup";

function formatShortTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function statusPillClasses(status: string): string {
  switch (status) {
    case "replied":
      return "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200";
    case "delivered":
    case "opened":
      return "bg-sky-50 text-sky-700 ring-1 ring-sky-200";
    case "sent":
      return "bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200";
    case "failed":
      return "bg-rose-50 text-rose-700 ring-1 ring-rose-200";
    default:
      return "bg-slate-100 text-slate-600 ring-1 ring-slate-200";
  }
}

export default function SendingAccountSettingsPage() {
  const params = useParams();
  const router = useRouter();
  const senderId = params.id as string;

  const [activeTab, setActiveTab] = useState<SettingsTab>("settings");
  const [account, setAccount] = useState<SendingAccount | null>(null);
  const [warmup, setWarmup] = useState<SendingAccountWarmupState | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [warmupBusy, setWarmupBusy] = useState(false);
  const [refreshingWarmup, setRefreshingWarmup] = useState(false);

  const [displayName, setDisplayName] = useState("");
  const [pacing, setPacing] = useState<SenderPacingFormValues>({
    ...SENDER_PACING_DEFAULTS,
  });
  const [largeCapModalOpen, setLargeCapModalOpen] = useState(false);
  const [senderFamily, setSenderFamily] = useState("other_smtp");
  const [warmupDailyLimit, setWarmupDailyLimit] = useState<number>(10);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const [acct, warmupState] = await Promise.all([
        getSendingAccount(senderId),
        getSendingAccountWarmup(senderId).catch(() => null),
      ]);
      setAccount(acct);
      setDisplayName(acct.displayName?.trim() || "");
      setSenderFamily(acct.senderProviderFamily || "other_smtp");
      setPacing({
        campaignDailyLimit:
          acct.campaignDailyLimit ?? SENDER_PACING_DEFAULTS.campaignDailyLimit,
        minWaitMinutes:
          acct.minWaitMinutes ?? SENDER_PACING_DEFAULTS.minWaitMinutes,
        slowRampEnabled:
          acct.slowRampEnabled ?? SENDER_PACING_DEFAULTS.slowRampEnabled,
      });
      if (warmupState) {
        setWarmup(warmupState);
        setWarmupDailyLimit(warmupState.dailyLimit || 10);
      }
    } catch (error: unknown) {
      const msg =
        error instanceof Error ? error.message : "Failed to load sender";
      toast.error(msg);
      router.push("/email/sending-accounts");
    } finally {
      setLoading(false);
    }
  }, [senderId, router]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // If warmup gets deactivated while viewing the Warmup tab, return to Settings
  useEffect(() => {
    if (activeTab === "warmup" && !warmup?.enabled) {
      setActiveTab("settings");
    }
  }, [activeTab, warmup?.enabled]);

  const refreshWarmupOnly = async () => {
    try {
      setRefreshingWarmup(true);
      const next = await getSendingAccountWarmup(senderId);
      setWarmup(next);
      setWarmupDailyLimit(next.dailyLimit || 10);
    } catch (error: unknown) {
      toast.error(
        error instanceof Error ? error.message : "Failed to refresh warmup",
      );
    } finally {
      setRefreshingWarmup(false);
    }
  };

  const handleToggleWarmup = async (nextEnabled: boolean) => {
    setWarmupBusy(true);
    try {
      const clampedLimit = Math.max(1, Math.min(50, Math.round(warmupDailyLimit || 10)));
      const updated = await updateSendingAccountWarmup(senderId, {
        enabled: nextEnabled,
        dailyLimit: clampedLimit,
      });
      setWarmup(updated);
      setWarmupDailyLimit(updated.dailyLimit || 10);
      if (nextEnabled) {
        toast.success("Warmup activated for this mailbox");
      } else {
        toast.success("Warmup deactivated");
        setActiveTab("settings");
      }
    } catch (error: unknown) {
      toast.error(
        error instanceof Error ? error.message : "Failed to update warmup",
      );
    } finally {
      setWarmupBusy(false);
    }
  };

  const handleSaveWarmupLimit = async () => {
    const clampedLimit = Math.max(1, Math.min(50, Math.round(warmupDailyLimit || 10)));
    setWarmupDailyLimit(clampedLimit);
    setWarmupBusy(true);
    try {
      const updated = await updateSendingAccountWarmup(senderId, {
        dailyLimit: clampedLimit,
      });
      setWarmup(updated);
      toast.success(`Daily warmup limit updated to ${updated.dailyLimit}/day`);
    } catch (error: unknown) {
      toast.error(
        error instanceof Error ? error.message : "Failed to save warmup limit",
      );
    } finally {
      setWarmupBusy(false);
    }
  };

  const persistSettings = async () => {
    const trimmedName = displayName.trim();
    if (!trimmedName) {
      toast.error("Enter a sender name");
      return;
    }
    setSaving(true);
    try {
      await updateSendingAccount(senderId, {
        displayName: trimmedName,
        campaignDailyLimit: pacing.campaignDailyLimit,
        minWaitMinutes: pacing.minWaitMinutes,
        slowRampEnabled: pacing.slowRampEnabled,
        ...(account?.provider === "smtp"
          ? { senderProviderFamily: senderFamily }
          : {}),
      });
      if (warmup?.eligible && warmup.enabled && warmupDailyLimit !== warmup.dailyLimit) {
        const clamped = Math.max(1, Math.min(50, Math.round(warmupDailyLimit || 10)));
        const updatedWarmup = await updateSendingAccountWarmup(senderId, {
          dailyLimit: clamped,
        });
        setWarmup(updatedWarmup);
      }
      toast.success("Settings saved");
      await loadData();
    } catch (error: unknown) {
      const msg =
        error instanceof Error ? error.message : "Failed to save settings";
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleSave = () => {
    if (isAboveRecommendedDailyEmailCap(pacing.campaignDailyLimit)) {
      setLargeCapModalOpen(true);
      return;
    }
    void persistSettings();
  };

  if (loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-brand-main border-t-transparent" />
      </div>
    );
  }

  if (!account) return null;

  const warmupActive = Boolean(warmup?.enabled);

  return (
    <>
      <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
        <Link
          href={`/email/sending-accounts?account=${encodeURIComponent(senderId)}`}
          className="mb-5 inline-flex items-center gap-1.5 text-sm font-medium text-brand-main hover:underline"
        >
          <IconArrowLeft className="h-4 w-4" />
          Back to account overview
        </Link>

        {/* Main Card */}
        <div className="overflow-hidden rounded-3xl border border-slate-200/90 bg-white shadow-[0_16px_40px_-28px_rgba(15,23,42,0.45)]">
          {/* Header */}
          <div className="border-b border-slate-200/90 bg-slate-50/70 px-6 py-5 sm:px-7">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-3.5">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-brand-main/10">
                  <IconSettings className="h-5 w-5 text-brand-main" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="text-lg font-semibold text-slate-900">
                      Inbox settings
                    </h1>
                    {warmupActive && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-700 ring-1 ring-amber-200">
                        <IconFlame className="h-3.5 w-3.5" />
                        Warmup active · {warmup?.dailyLimit ?? 10}/day
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-sm text-slate-600">{account.email}</p>
                  <p className="mt-1 font-mono text-xs text-slate-400">
                    {formatSenderFromPreview(
                      account.email,
                      displayName || account.displayName,
                    )}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <ProviderLogo
                  provider={account.provider === "smtp" ? (account.senderProviderFamily || account.provider) : account.provider}
                  email={account.email}
                  showLabel
                  size="sm"
                  labelClassName="text-xs font-medium text-slate-600"
                />
              </div>
            </div>

            {/* Tabs — Warmup tab appears only when warmup is active */}
            <div className="mt-5 flex items-center gap-1 border-b border-slate-200/80 -mb-5">
              <button
                type="button"
                onClick={() => setActiveTab("settings")}
                className={`inline-flex items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-sm font-medium transition-colors ${
                  activeTab === "settings"
                    ? "border-brand-main text-brand-main"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                <IconSettings className="h-4 w-4" />
                Settings
              </button>

              {warmupActive && (
                <button
                  type="button"
                  onClick={() => setActiveTab("warmup")}
                  className={`inline-flex items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-sm font-medium transition-colors ${
                    activeTab === "warmup"
                      ? "border-brand-main text-brand-main"
                      : "border-transparent text-slate-500 hover:text-slate-800"
                  }`}
                >
                  <IconFlame className="h-4 w-4" />
                  Warmup
                </button>
              )}
            </div>
          </div>

          {/* Tab Content */}
          <div className="p-6 sm:p-7">
            {activeTab === "settings" ? (
              <div className="space-y-6">
                {/* Name in inbox */}
                <section className="rounded-2xl border border-slate-200/90 p-5">
                  <label className="block text-sm font-semibold text-slate-900">
                    Name in inbox
                  </label>
                  <p className="mt-1 text-xs text-slate-500">
                    What recipients see next to your email address (for example,
                    &quot;Alex from Acme&quot;).
                  </p>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    maxLength={100}
                    placeholder="e.g. Alex from Acme"
                    className="mt-3 w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 text-sm text-slate-900 focus:border-brand-main focus:bg-white focus:outline-none"
                  />
                </section>

                {/* Mailbox Warmup Control */}
                <section className="rounded-2xl border border-slate-200/90 p-5">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                          warmupActive
                            ? "bg-amber-50 text-amber-600"
                            : "bg-slate-100 text-slate-500"
                        }`}
                      >
                        <IconFlame className="h-5 w-5" />
                      </div>
                      <div>
                        <h2 className="text-sm font-semibold text-slate-900">
                          Mailbox warmup
                        </h2>
                        <p className="mt-0.5 text-xs text-slate-500">
                          Automatically exchange natural conversations with other
                          opted-in mailboxes to build sender reputation.
                        </p>
                      </div>
                    </div>

                    {warmup?.eligible ? (
                      <button
                        type="button"
                        role="switch"
                        aria-checked={warmupActive}
                        disabled={warmupBusy}
                        onClick={() => void handleToggleWarmup(!warmupActive)}
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:opacity-50 ${
                          warmupActive ? "bg-brand-main" : "bg-slate-200"
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                            warmupActive ? "translate-x-6" : "translate-x-1"
                          }`}
                        />
                      </button>
                    ) : null}
                  </div>

                  {warmup && !warmup.eligible ? (
                    <div className="mt-4 flex items-start gap-2.5 rounded-xl bg-slate-50 p-3.5 text-xs text-slate-600 ring-1 ring-slate-200/80">
                      <IconInfoCircle className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                      <span>{warmup.ineligibleReason}</span>
                    </div>
                  ) : (
                    <div className="mt-4 flex flex-wrap items-end justify-between gap-3 rounded-xl bg-slate-50/80 p-4 ring-1 ring-slate-200/70">
                      <div>
                        <label
                          htmlFor="warmup-daily-limit"
                          className="block text-xs font-medium text-slate-700"
                        >
                          Daily warmup limit
                        </label>
                        <p className="mt-0.5 text-xs text-slate-500">
                          Default is 10 emails/day (you can set between 1 and 50).
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          id="warmup-daily-limit"
                          type="number"
                          min={1}
                          max={50}
                          value={warmupDailyLimit}
                          onChange={(e) =>
                            setWarmupDailyLimit(
                              Math.max(1, Math.min(50, Number(e.target.value) || 1)),
                            )
                          }
                          className="w-20 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-center text-sm font-medium text-slate-900 focus:border-brand-main focus:outline-none"
                        />
                        <span className="text-xs text-slate-500">/ day</span>
                        {warmupActive && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={
                              warmupBusy || warmupDailyLimit === warmup?.dailyLimit
                            }
                            onClick={() => void handleSaveWarmupLimit()}
                          >
                            Update
                          </Button>
                        )}
                      </div>
                    </div>
                  )}
                </section>

                {/* Pacing Settings */}
                <SenderPacingSettingsForm
                  values={pacing}
                  onChange={setPacing}
                  mode="sender-defaults"
                />

                {/* Sender provider */}
                <section className="rounded-2xl border border-slate-200/90 p-5">
                  <p className="text-sm font-semibold text-slate-900">
                    Sender provider
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    The From domain is not used to detect the sending provider.
                  </p>
                  {account.provider === "smtp" ? (
                    <div className="mt-3 flex items-center gap-2.5">
                      <ProviderLogo provider={senderFamily} email={account.email} size="md" />
                      <select
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
                        value={senderFamily}
                        onChange={(event) => setSenderFamily(event.target.value)}
                      >
                        {ESP_FAMILIES.filter((family) => family !== "unknown").map(
                          (family) => (
                            <option key={family} value={family}>
                              {providerLabel(family)}
                            </option>
                          ),
                        )}
                      </select>
                    </div>
                  ) : (
                    <div className="mt-3">
                      <ProviderLogo
                        provider={account.provider}
                        email={account.email}
                        showLabel
                        size="md"
                        labelClassName="text-sm text-slate-700"
                      />
                    </div>
                  )}
                </section>

                {/* Save Footer */}
                <div className="flex items-center gap-2.5 border-t border-slate-200 pt-5">
                  <Button onClick={handleSave} disabled={saving}>
                    {saving ? "Saving…" : "Save settings"}
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => router.push("/email/sending-accounts")}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            ) : (
              /* Warmup Activity Tab */
              <div className="space-y-6">
                {/* Top Status & Quick Controls */}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200/80 bg-amber-50/50 p-4">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
                      <IconFlame className="h-5 w-5" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        Warmup is running
                      </p>
                      <p className="text-xs text-slate-600">
                        Daily limit: <strong>{warmup?.dailyLimit ?? 10} emails/day</strong>
                        {warmup?.lastActivityAt
                          ? ` · Last activity ${formatShortTime(warmup.lastActivityAt)}`
                          : " · Waiting for first scheduled send"}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={refreshingWarmup}
                      onClick={() => void refreshWarmupOnly()}
                    >
                      <IconRefresh
                        className={`mr-1.5 h-3.5 w-3.5 ${
                          refreshingWarmup ? "animate-spin" : ""
                        }`}
                      />
                      Refresh
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={warmupBusy}
                      onClick={() => void handleToggleWarmup(false)}
                    >
                      Deactivate
                    </Button>
                  </div>
                </div>

                {/* Simple Stats Strip */}
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-2xl border border-slate-200/90 bg-slate-50/50 p-4">
                    <p className="text-xs font-medium text-slate-500">Sent today</p>
                    <p className="mt-1.5 text-2xl font-semibold text-slate-900">
                      {warmup?.summary.sentToday ?? 0}
                      <span className="text-sm font-normal text-slate-400">
                        {" "}
                        / {warmup?.dailyLimit ?? 10}
                      </span>
                    </p>
                  </div>
                  <div className="rounded-2xl border border-slate-200/90 bg-slate-50/50 p-4">
                    <p className="text-xs font-medium text-slate-500">Total sent</p>
                    <p className="mt-1.5 text-2xl font-semibold text-slate-900">
                      {warmup?.summary.totalSent ?? 0}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-slate-200/90 bg-slate-50/50 p-4">
                    <p className="text-xs font-medium text-slate-500">Replies</p>
                    <p className="mt-1.5 text-2xl font-semibold text-slate-900">
                      {warmup?.summary.totalReplies ?? 0}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-slate-200/90 bg-slate-50/50 p-4">
                    <p className="text-xs font-medium text-slate-500">Inbox rate</p>
                    <p className="mt-1.5 text-2xl font-semibold text-emerald-700">
                      {warmup?.summary.inboxRate ?? 0}%
                    </p>
                  </div>
                </div>

                {/* Recent Warmup Activity */}
                <section className="rounded-2xl border border-slate-200/90">
                  <div className="flex items-center justify-between border-b border-slate-200/80 px-5 py-3.5">
                    <h2 className="text-sm font-semibold text-slate-900">
                      Recent warmup activity
                    </h2>
                    <span className="text-xs text-slate-500">
                      Latest {warmup?.recentActivity.length ?? 0} exchanges
                    </span>
                  </div>

                  {!warmup?.recentActivity.length ? (
                    <div className="px-5 py-10 text-center">
                      <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                        <IconMail className="h-5 w-5" />
                      </div>
                      <p className="mt-3 text-sm font-medium text-slate-800">
                        No warmup emails sent yet
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        Warmup emails are scheduled automatically and exchanged
                        gradually with natural delays.
                      </p>
                    </div>
                  ) : (
                    <ul className="divide-y divide-slate-100">
                      {warmup.recentActivity.map((item) => (
                        <li
                          key={item.id}
                          className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                                item.direction === "sent"
                                  ? "bg-indigo-50 text-indigo-600"
                                  : "bg-emerald-50 text-emerald-600"
                              }`}
                            >
                              {item.direction === "sent" ? (
                                <IconArrowUpRight className="h-4 w-4" />
                              ) : (
                                <IconArrowDownLeft className="h-4 w-4" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium text-slate-900">
                                {item.direction === "sent" ? "Sent to " : "Received from "}
                                <span className="font-normal text-slate-600">
                                  {item.peerEmail}
                                </span>
                              </p>
                              <p className="text-xs text-slate-400">
                                {formatShortTime(item.sentAt || item.sendAt)}
                                {item.replyCount > 0
                                  ? ` · ${item.replyCount} ${
                                      item.replyCount === 1 ? "reply" : "replies"
                                    }`
                                  : ""}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            {item.inboxDetected && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
                                <IconCheck className="h-3 w-3" />
                                Inbox
                              </span>
                            )}
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ${statusPillClasses(
                                item.status,
                              )}`}
                            >
                              {item.status}
                            </span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
            )}
          </div>
        </div>
      </div>

      <LargeDailyEmailCapModal
        open={largeCapModalOpen}
        onOpenChange={setLargeCapModalOpen}
        dailyCap={pacing.campaignDailyLimit}
        onConfirm={() => void persistSettings()}
      />
    </>
  );
}

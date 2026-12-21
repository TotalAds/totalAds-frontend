"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import apiClient, { setPrimarySendingMethodStep5 } from "@/utils/api/apiClient";
import { useAuthContext } from "@/context/AuthContext";
import {
  getStoredAuthProduct,
  isSocialSnipperUser,
} from "@/utils/auth/productIntent";
import {
  AGENCY_SERVICES,
  EMPTY_ONBOARDING,
  GOAL_CARDS,
  MARKET_CARDS,
  MARKET_CHIPS,
  clearOnboardingExited,
  markOnboardingExited,
  migrateOnboardingProgress,
  nextStepKey,
  previousStepKey,
  stepIndex,
  visibleSteps,
  type AgencyOnboardingProgress,
  type OnboardingStepKey,
} from "@/lib/agencyOnboarding";
import { getEmailServiceErrorMessage } from "@/utils/api/emailClient";
import { buildTimezoneSelectOptions } from "@/utils/timezones";
import { trackEvent } from "@/utils/analytics/track";
import Mailbox from "./onboarding/step3Combined";

const field =
  "mt-1 block w-full rounded-lg border border-slate-300 bg-white p-2.5 text-sm";
const action =
  "rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50";
const pick = (selected: boolean) =>
  "rounded-xl border px-4 py-3 text-left text-sm font-medium transition-colors " +
  (selected
    ? "border-blue-600 bg-blue-50 text-blue-900"
    : "border-slate-300 hover:border-blue-400");
const toggle = (items: string[], item: string) =>
  items.includes(item) ? items.filter((x) => x !== item) : [...items, item];

const STEP_COPY: Record<OnboardingStepKey, { title: string; body: string }> = {
  agency: {
    title: "Let's set up your agency.",
    body: "Two details are enough. We'll personalize the rest after you enter the app.",
  },
  goal: {
    title: "What do you want to achieve?",
    body: "Pick the outcome that matters most right now. You can change this later.",
  },
  market: {
    title: "Where are your ideal clients located?",
    body: "We'll use this later for weekday sending hours. Nothing is sent from this choice.",
  },
  mailbox: {
    title: "Connect the email you'll send from.",
    body: "Google, Microsoft, Zoho, or SMTP. You can skip this and connect later from Sending Accounts.",
  },
};

export function OnboardingComponent() {
  const { state, refreshUser } = useAuthContext();
  const router = useRouter();
  const [p, set] = useState<AgencyOnboardingProgress>(EMPTY_ONBOARDING);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const social = isSocialSnipperUser(state.user, getStoredAuthProduct());
  const stepKey = (ALL_STEP_KEY(p.stepKey) || "agency") as OnboardingStepKey;
  const steps = useMemo(() => visibleSteps(p.goal), [p.goal]);
  const copy = STEP_COPY[stepKey];

  useEffect(() => {
    if (state.isLoading) return;
    if (social) {
      router.replace("/social/onboarding");
      return;
    }
    if (state.user?.onboardingCompleted) {
      router.replace("/email/dashboard");
      return;
    }
    let active = true;
    apiClient
      .get("/onboarding/agency")
      .then(({ data }) => {
        if (!active) return;
        set(migrateOnboardingProgress(data.progress));
        setReady(true);
        setError("");
        if (!data.progress) trackEvent("onboarding_started");
      })
      .catch((loadError: unknown) => {
        if (!active) return;
        const status = (loadError as { response?: { status?: number } })?.response?.status;
        const message =
          (loadError as { response?: { data?: { message?: string } } })?.response
            ?.data?.message || "We couldn't load your saved setup.";
        setError(
          status === 503
            ? "Your setup can't be loaded yet. Please try again in a moment."
            : message,
        );
      });
    return () => {
      active = false;
    };
  }, [state.isLoading, state.user?.onboardingCompleted, social, router, retry]);

  async function save(next: AgencyOnboardingProgress, complete = false) {
    const payload = {
      ...next,
      step: stepIndex(String(next.stepKey || "agency")),
      complete,
    };
    await apiClient.put("/onboarding/agency", payload);
    set(next);
  }

  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (e) {
      setError(
        getEmailServiceErrorMessage(
          e,
          "Couldn't save your setup. Please try again.",
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  async function goTo(nextKey: OnboardingStepKey, skip = false) {
    const currentIndex = stepIndex(stepKey);
    const completedSteps = new Set(p.completedSteps);
    const skippedSteps = new Set(p.skippedSteps);
    if (skip) {
      skippedSteps.add(currentIndex);
      completedSteps.delete(currentIndex);
    } else {
      completedSteps.add(currentIndex);
      skippedSteps.delete(currentIndex);
    }
    const next = {
      ...p,
      stepKey: nextKey,
      step: stepIndex(nextKey),
      completedSteps: [...completedSteps],
      skippedSteps: [...skippedSteps],
    };
    await save(next);
    if (stepKey === "agency") trackEvent("agency_profile_completed");
    if (stepKey === "market") trackEvent("target_market_selected");
  }

  async function finishSetup(destination: string) {
    await save(
      {
        ...p,
        exited: true,
        stepKey,
        step: stepIndex(stepKey),
        completedSteps: [...new Set([...p.completedSteps, stepIndex(stepKey)])],
      },
      true,
    );
    clearOnboardingExited();
    await refreshUser();
    router.push(destination);
  }

  const valid =
    stepKey === "agency"
      ? Boolean(p.company.trim() && p.services.length)
      : stepKey === "goal"
        ? Boolean(p.goal)
        : stepKey === "market"
          ? Boolean(p.markets.length && p.timezone)
          : true;

  if (!ready)
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
          <p className="text-sm font-medium text-slate-900">
            {error || "Loading your setup…"}
          </p>
          {error && (
            <button
              className="mt-4 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white"
              onClick={() => setRetry(retry + 1)}
            >
              Try again
            </button>
          )}
        </div>
      </main>
    );

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 text-slate-900">
      <header className="mx-auto mb-6 flex max-w-6xl items-center justify-between">
        <strong>LeadSnipper</strong>
        <button
          disabled={busy}
          className="text-sm font-medium text-slate-600 hover:text-slate-900"
          onClick={() =>
            run(async () => {
              await save({ ...p, exited: true });
              markOnboardingExited();
              router.push("/email/dashboard");
            })
          }
        >
          Save & exit
        </button>
      </header>
      <div className="mx-auto grid max-w-6xl overflow-hidden rounded-2xl border border-slate-200 bg-white md:grid-cols-[240px_1fr]">
        <aside className="hidden border-r border-slate-200 bg-slate-50 p-6 md:block">
          <p className="mb-4 text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">
            4-step setup
          </p>
          <ol className="space-y-4">
            {steps.map((step) => {
              const index = stepIndex(step.key);
              const done = p.completedSteps.includes(index);
              const current = stepKey === step.key;
              return (
                <li
                  key={step.key}
                  aria-current={current ? "step" : undefined}
                  className={
                    current
                      ? "font-semibold text-blue-700"
                      : done
                        ? "text-slate-800"
                        : "text-slate-500"
                  }
                >
                  {done && !current ? "✓ " : current ? "● " : "○ "}
                  {step.label}
                </li>
              );
            })}
          </ol>
        </aside>
        <section className="min-w-0 space-y-5 p-6 md:p-9">
          <div className="md:hidden">
            <div className="h-1.5 overflow-hidden rounded-full bg-slate-200">
              <div
                className="h-full bg-blue-700"
                style={{
                  width: `${((steps.findIndex((step) => step.key === stepKey) + 1) / steps.length) * 100}%`,
                }}
              />
            </div>
          </div>
          <p className="text-sm text-slate-500">
            Step {steps.findIndex((step) => step.key === stepKey) + 1} of {steps.length}
            <span className="md:hidden">
              {" "}
              · {steps.find((step) => step.key === stepKey)?.label}
            </span>
          </p>
          <div>
            <h1 className="text-2xl font-semibold">{copy.title}</h1>
            <p className="mt-2 text-sm text-slate-600">{copy.body}</p>
          </div>

          {stepKey === "agency" && (
            <>
              <label className="block text-sm font-medium">
                Agency name
                <input
                  autoComplete="organization"
                  maxLength={255}
                  placeholder="e.g. Northstar Digital"
                  className={field}
                  value={p.company}
                  onChange={(e) => set({ ...p, company: e.target.value })}
                />
              </label>
              <fieldset>
                <legend className="mb-2 text-sm font-medium">
                  What services do you offer? Choose all that apply.
                </legend>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {AGENCY_SERVICES.map((service) => (
                    <button
                      key={service}
                      type="button"
                      aria-pressed={p.services.includes(service)}
                      className={pick(p.services.includes(service))}
                      onClick={() =>
                        set({ ...p, services: toggle(p.services, service) })
                      }
                    >
                      {service}
                    </button>
                  ))}
                </div>
              </fieldset>
              <details className="rounded-lg border border-slate-200 p-3">
                <summary className="cursor-pointer text-sm font-medium">
                  Optional: website and team size
                </summary>
                <label className="mt-3 block text-sm">
                  Website
                  <input
                    className={field}
                    value={p.website}
                    onChange={(e) => set({ ...p, website: e.target.value })}
                  />
                </label>
                <label className="mt-3 block text-sm">
                  Team size
                  <select
                    className={field}
                    value={p.teamSize}
                    onChange={(e) => set({ ...p, teamSize: e.target.value })}
                  >
                    {["", "1", "2–10", "11–50", "51+"].map((size) => (
                      <option key={size}>{size}</option>
                    ))}
                  </select>
                </label>
              </details>
            </>
          )}

          {stepKey === "goal" && (
            <div className="grid gap-3 sm:grid-cols-2">
              {GOAL_CARDS.map((goal) => (
                <button
                  key={goal.id}
                  type="button"
                  aria-pressed={p.goal === goal.id}
                  className={pick(p.goal === goal.id) + " min-h-[120px]"}
                  onClick={() => set({ ...p, goal: goal.id })}
                >
                  <span className="block font-semibold">{goal.title}</span>
                  <span className="mt-2 block text-sm font-normal text-slate-600">
                    {goal.body}
                  </span>
                </button>
              ))}
            </div>
          )}

          {stepKey === "market" && (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                {MARKET_CARDS.map((market) => (
                  <button
                    key={market.name}
                    type="button"
                    className={pick(p.markets.includes(market.name)) + " min-h-[96px]"}
                    onClick={() =>
                      set({
                        ...p,
                        markets: toggle(p.markets, market.name),
                        timezone: p.timezone || market.timezone,
                      })
                    }
                  >
                    <span className="block font-semibold">{market.name}</span>
                    <span className="mt-1 block text-xs font-normal text-slate-500">
                      {market.hint}
                    </span>
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                {MARKET_CHIPS.map((market) => (
                  <button
                    key={market.name}
                    type="button"
                    className={pick(p.markets.includes(market.name))}
                    onClick={() =>
                      set({
                        ...p,
                        markets: toggle(p.markets, market.name),
                        timezone: p.timezone || market.timezone,
                      })
                    }
                  >
                    {market.name}
                  </button>
                ))}
              </div>
              <label className="block text-sm font-medium">
                Time zone for weekday sending hours
                <select
                  className={field}
                  value={p.timezone}
                  onChange={(e) => set({ ...p, timezone: e.target.value })}
                >
                  <option value="">Choose a time zone</option>
                  {buildTimezoneSelectOptions(p.timezone, "").map((zone) => (
                    <option key={zone.value} value={zone.value}>
                      {zone.label}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}

          {stepKey === "mailbox" && (
            <Mailbox
              isLoading={busy}
              onBack={() => run(() => goTo(previousStepKey(stepKey)))}
              onCompleteWithMethod={async (method) => {
                await run(async () => {
                  if (!state.user?.primarySendingMethod)
                    await setPrimarySendingMethodStep5(method);
                  trackEvent("mailbox_connected");
                  await finishSetup(
                    p.goal === "monitor" ? "/email/sending-accounts" : "/email/dashboard",
                  );
                });
                return null;
              }}
              onSkipForNow={async () => {
                await run(() =>
                  finishSetup(
                    p.goal === "monitor" ? "/email/sending-accounts" : "/email/dashboard",
                  ),
                );
                return null;
              }}
            />
          )}

          {error && (
            <p role="alert" className="text-red-700">
              {error}
            </p>
          )}

          {stepKey !== "mailbox" && (
            <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
              <button
                type="button"
                disabled={busy || stepKey === "agency"}
                onClick={() => run(() => goTo(previousStepKey(stepKey)))}
              >
                Back
              </button>
              <button
                type="button"
                className={action}
                disabled={busy || !valid}
                onClick={() => run(() => goTo(nextStepKey(stepKey)))}
              >
                {busy ? "Saving…" : "Continue"}
              </button>
            </footer>
          )}
        </section>
      </div>
    </main>
  );
}

function ALL_STEP_KEY(key?: string): OnboardingStepKey {
  return (migrateOnboardingProgress({ stepKey: key }).stepKey || "agency") as OnboardingStepKey;
}

export default OnboardingComponent;

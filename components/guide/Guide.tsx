"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Compass } from "lucide-react";
import toast from "react-hot-toast";
import { useAuthContext } from "@/context/AuthContext";
import { useWorkspace } from "@/context/WorkspaceContext";
import apiClient from "@/utils/api/apiClient";
import emailClient from "@/utils/api/emailClient";
import { trackEvent } from "@/utils/analytics/track";
import {
  buildGuide,
  lessonAt,
  milestones,
  routes,
  type Saved,
  type Snapshot,
  type Milestone,
} from "./model";
import { Walkthrough } from "./Walkthrough";

const writes = new Map<string, Promise<void>>();
const primary =
  "inline-flex items-center justify-center rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700";

export function Guide({
  healthReady = false,
  suggest,
}: {
  healthReady?: boolean;
  suggest?: (name: string) => void;
}) {
  const {
    state: { user },
  } = useAuthContext();
  const { activeWorkspace, isLoading } = useWorkspace();
  const path = usePathname();
  if (!user?.emailVerified || !activeWorkspace || isLoading) return null;
  const scope = user.id + ":" + activeWorkspace.id;
  return (
    <Panel
      key={scope + path}
      scope={scope}
      suggest={suggest}
      workspace={String(activeWorkspace.id)}
      name={user.name?.trim().split(/\s+/)[0]}
      healthReady={healthReady}
    />
  );
}

function Panel({
  scope,
  workspace,
  name,
  healthReady,
  suggest,
}: {
  suggest?: (name: string) => void;
  scope: string;
  workspace: string;
  name: string;
  healthReady: boolean;
}) {
  const path = usePathname();
  const search = useSearchParams();
  const router = useRouter();
  const { canEdit, canManageMembers } = useWorkspace();
  const lesson = lessonAt(path);
  const dashboard = path === "/email/dashboard";
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [index, setIndex] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const initiated = useRef(false);
  const monitorWelcome = useRef(false);
  const revision = useRef(0);
  const refresh = useCallback(async () => {
    const current = ++revision.current;
    await writes.get(scope);
    try {
      const { data } = await apiClient.get("/onboarding/guide", {
        headers: { "X-Workspace-Id": workspace },
      });
      if (revision.current !== current) return;
      const response = data.payload ?? data;
      setSnapshot({ ...response, saved: response.saved ?? {} });
      setFailed(false);
    } catch {
      if (current === revision.current) setFailed(true);
    }
  }, [scope, workspace]);

  useEffect(() => {
    void refresh();
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(refresh, 900);
    };
    const id = emailClient.interceptors.response.use((response) => {
      if (
        response.config.method !== "get" &&
        /campaign|sender|lead|account/.test(response.config.url || "")
      )
        schedule();
      return response;
    });
    window.addEventListener("focus", schedule);
    return () => {
      revision.current++;
      emailClient.interceptors.response.eject(id);
      clearTimeout(timer);
      window.removeEventListener("focus", schedule);
    };
  }, [refresh]);

  const save = useCallback(
    (patch: Saved) => {
      revision.current++;
      setSnapshot((s) => s && { ...s, saved: { ...s.saved, ...patch } });
      const write = (writes.get(scope) ?? Promise.resolve())
        .then(async () => {
          await apiClient.patch("/onboarding/guide", patch, {
            headers: { "X-Workspace-Id": workspace },
          });
        })
        .catch(() => {
          toast.error(
            "Guide progress couldn’t be saved. Your work is unchanged.",
          );
        });
      writes.set(scope, write);
      void write.then(() => {
        if (writes.get(scope) === write) writes.delete(scope);
      });
    },
    [scope, workspace],
  );

  const goal = snapshot?.profile?.goal || "agency";
  const event = useCallback(
    (type: string, props: Record<string, unknown> = {}) => {
      trackEvent(type, {
        workspace_id: workspace,
        goal,
        guide_id: lesson || "overview",
        guide_version: 1,
        ...props,
      });
    },
    [workspace, goal, lesson],
  );

  const monitorIntro =
    lesson === "accounts" &&
    goal === "monitor" &&
    !search.has("guide") &&
    !search.has("account") &&
    !search.has("connect") &&
    !search.has("showSmtp") &&
    !search.has("showSes");
  useEffect(() => {
    if (!snapshot) return;
    if (suggest)
      suggest(
        snapshot.campaign
          ? ""
          : buildGuide(snapshot, name, canEdit, canManageMembers).suggestion,
      );
    const known = snapshot.saved.milestones || [];
    const fresh = (Object.keys(milestones) as Milestone[]).filter(
      (k) => snapshot[k] && !known.includes(k),
    );
    if (fresh.length || !snapshot.saved.milestones) {
      for (const key of fresh)
        if (
          snapshot.saved.milestones ||
          (key === "mailbox" && !snapshot.campaign)
        )
          event(milestones[key], {
            source: "workspace_observation",
            initial_snapshot: !snapshot.saved.milestones,
          });
      save({ milestones: [...known, ...fresh] });
    }
    if (healthReady && snapshot.mailbox && !snapshot.saved.reviewedHealth)
      save({ reviewedHealth: true });
    if (initiated.current) return;
    initiated.current = true;
    const requested = search.get("guide");
    const resume = snapshot.saved.tour?.status === "paused";
    const auto =
      !snapshot.saved.tour &&
      !snapshot.profile?.dismissed &&
      (snapshot.profile?.exited || !snapshot.launched);
    if (monitorIntro && auto && canEdit && !snapshot.profile?.exited) {
      monitorWelcome.current = true;
      setIndex(0);
    } else if (
      (dashboard && (auto || requested === "tour")) ||
      (lesson && requested === "lesson" && canEdit)
    ) {
      setIndex(dashboard && resume ? snapshot.saved.tour!.step : 0);
      if (requested) {
        const params = new URLSearchParams(search.toString());
        params.delete("guide");
        router.replace(path + (params.size ? "?" + params : ""), {
          scroll: false,
        });
      }
    }
  }, [
    snapshot,
    save,
    event,
    healthReady,
    dashboard,
    lesson,
    search,
    goal,
    path,
    router,
    canEdit,
    monitorIntro,
    suggest,
    name,
    canManageMembers,
  ]);

  useEffect(() => {
    if (index !== null) event("product_tour_step_viewed", { step: index + 1 });
  }, [index, event]);

  if (!snapshot)
    return failed ? (
      <button className="text-sm text-blue-700" onClick={refresh}>
        Retry loading guide
      </button>
    ) : null;
  const { saved } = snapshot;
  const { tasks, tour, lessons, monitor } = buildGuide(
    snapshot,
    name,
    canEdit,
    canManageMembers,
  );
  const tips = lesson ? lessons[lesson] : tour;
  const step = Math.min(index ?? 0, tips.length - 1);
  const paused = saved.tour?.status === "paused";
  const next = tasks.find(([done]) => !done);
  const completed = tasks.filter(([done]) => done).length;
  const checklist =
    saved.checklist ?? (snapshot.profile?.dismissed ? "hidden" : "open");
  const destination = next?.[3] || (monitor ? routes.accounts : routes.inbox);
  const start = () => {
    const resume = !lesson && paused;
    if (!resume && (lesson ? saved[lesson] : saved.tour))
      event("product_tour_replayed");
    if (resume) event("product_tour_resumed");
    monitorWelcome.current = false;
    setIndex(resume ? saved.tour!.step : 0);
  };
  const move = (i: number) => {
    if (step === 0 && i === 1) event("product_tour_started");
    if (i < tips.length) {
      setIndex(i);
      if (!lesson) save({ tour: { step: i, status: "paused" } });
      return;
    }
    event("product_tour_completed");
    setIndex(null);
    if (lesson)
      save({
        [lesson]: true,
        ...(monitorWelcome.current
          ? { tour: { status: "completed" as const, step: 0 } }
          : {}),
      });
    else {
      save({ tour: { step, status: "completed" } });
      router.push(destination);
    }
  };
  const close = () => {
    setIndex(null);
    event(step && !lesson ? "product_tour_paused" : "product_tour_skipped", {
      step: step + 1,
    });
    if (lesson)
      save({
        [lesson]: true,
        ...(monitorWelcome.current
          ? { tour: { status: "skipped" as const, step: 0 } }
          : {}),
      });
    else save({ tour: { step, status: step ? "paused" : "skipped" } });
  };
  const overlay = index !== null && (
    <Walkthrough
      hiring={goal === "recruitment"}
      practice={() =>
        event("product_tour_practiced", {
          step: step + 1,
          feature: tips[step][2],
        })
      }
      tips={tips}
      index={step}
      welcome={!lesson}
      finish={
        lesson
          ? "Got it"
          : next?.[1] || (monitor ? "View accounts" : "View inbox")
      }
      close={close}
      move={move}
    />
  );
  if (path === "/help")
    return (
      <section className="mb-6 rounded-xl border border-slate-200 bg-white p-5 text-slate-900">
        <h2 className="font-semibold">Learn LeadSnipper</h2>
        <div className="mt-3 flex flex-wrap gap-3 text-sm text-blue-700">
          <Link href="/email/dashboard?guide=tour">
            {paused ? "Resume" : "Take"} product tour
          </Link>
          {canEdit &&
            Object.entries(routes).map(([key, url]) => (
              <Link key={key} href={url + "?guide=lesson"}>
                {
                  {
                    accounts: "Mailbox health",
                    leads: "Import leads",
                    campaigns: "Create a campaign",
                    inbox: "Manage replies",
                  }[key]
                }
              </Link>
            ))}
          {snapshot.draft && canEdit && (
            <Link
              href={routes.campaigns + "/" + snapshot.draft + "?guide=lesson"}
            >
              Review draft
            </Link>
          )}
          {checklist === "hidden" && (
            <button onClick={() => save({ checklist: "open" })}>
              Restore checklist
            </button>
          )}
        </div>
      </section>
    );
  if (lesson)
    return canEdit ? (
      <>
        <button
          className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50"
          onClick={start}
        >
          <Compass size={15} />
          {saved[lesson] ? "Guide" : lessons[lesson][0][0]}
        </button>
        {lesson === "leads" && !saved.leads && (
          <a
            className="ml-2 text-xs text-blue-700 underline"
            href="/sample-leads.csv"
            download
          >
            Sample CSV
          </a>
        )}
        {overlay}
      </>
    ) : null;
  if (!dashboard) return null;
  const replay = (
    <button
      className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-700"
      onClick={start}
    >
      <Compass size={16} />
      {paused ? "Resume tour" : "Product tour"}
    </button>
  );
  if (!next || checklist === "hidden")
    return (
      <div>
        {replay}
        {overlay}
      </div>
    );
  return (
    <section className="rounded-2xl border border-blue-100 bg-white p-5 text-slate-900 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">
          {monitor ? "Check your sending setup" : "Launch your first campaign"}
          <span className="ml-2 text-xs font-medium text-slate-500">
            {completed} of {tasks.length} done
          </span>
        </h2>
        <div className="flex gap-4 text-sm text-slate-500">
          {replay}
          <button
            onClick={() =>
              save({
                checklist: checklist === "collapsed" ? "open" : "collapsed",
              })
            }
          >
            {checklist === "collapsed" ? "Expand" : "Minimize"}
          </button>
          <button onClick={() => save({ checklist: "hidden" })}>Dismiss</button>
        </div>
      </div>
      {checklist === "open" && (
        <>
          <div className="my-4 grid grid-cols-2 gap-2 sm:flex">
            {tasks.map(([done, label, , href], i) => (
              <Link
                key={label}
                href={href}
                onClick={() =>
                  event("setup_checklist_action_clicked", { task: i + 1 })
                }
                className={
                  "flex flex-1 items-center gap-1.5 border-t-4 pt-2 text-xs font-medium " +
                  (done
                    ? "border-emerald-500 text-emerald-700"
                    : label === next[1]
                      ? "border-blue-600 text-blue-700"
                      : "border-slate-100 text-slate-500")
                }
              >
                {done && <CheckCircle2 size={14} />}
                {label}
              </Link>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 px-4 py-3">
            <p className="text-sm text-slate-600">{next[2]}</p>
            <Link
              className={primary}
              href={destination}
              onClick={() =>
                event("setup_checklist_action_clicked", {
                  task: tasks.indexOf(next) + 1,
                })
              }
            >
              {next[1]} →
            </Link>
          </div>
        </>
      )}
      {overlay}
    </section>
  );
}

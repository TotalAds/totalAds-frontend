"use client";

import { Guide } from "@/components/guide/Guide";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { toast } from "sonner";

import InboxCategoryChip from "@/components/inbox/InboxCategoryChip";
import InboxEmailMessage from "@/components/inbox/InboxEmailMessage";
import InboxReplyModal from "@/components/inbox/InboxReplyModal";
import {
  INBOX_CATEGORIES,
  formatRelativeTime,
  sequenceStateLabel,
  sequenceStepLabel,
} from "@/components/inbox/inboxUtils";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import WorkspaceRoleBanner from "@/components/workspace/WorkspaceRoleBanner";
import { useCanEdit } from "@/context/WorkspaceContext";
import {
  getAllCampaigns,
  getInboxThread,
  getEmailServiceErrorMessage,
  listInboxThreads,
  listSendingAccounts,
  markInboxThreadRead,
  resumeInboxOooHold,
  sendInboxReply,
  updateInboxThreadCategory,
  updateInboxThreadOpportunity,
  type InboxListCategory,
  type InboxOpportunityStatus,
  type InboxReplyCategory,
  type InboxThreadDetail,
  type InboxThreadSummary,
} from "@/utils/api/emailClient";
import {
  IconInbox,
  IconLoader2,
  IconMailOpened,
  IconRefresh,
  IconSearch,
  IconSend,
} from "@tabler/icons-react";

type FilterState = {
  category: InboxListCategory;
  unreadOnly: boolean;
  campaignId: string;
  senderId: string;
  search: string;
};

const EMPTY_FILTERS: FilterState = {
  category: "all",
  unreadOnly: false,
  campaignId: "",
  senderId: "",
  search: "",
};

const LAYOUT_STORAGE_KEY = "leadsnipper.inbox.panel-widths.v1";
const DEFAULT_FILTERS_W = 148;
const DEFAULT_LIST_W = 300;
const MIN_FILTERS_W = 120;
const MAX_FILTERS_W = 240;
const MIN_LIST_W = 220;
const MAX_LIST_W = 480;

function loadPanelWidths(): { filtersW: number; listW: number } {
  if (typeof window === "undefined") {
    return { filtersW: DEFAULT_FILTERS_W, listW: DEFAULT_LIST_W };
  }
  try {
    const raw = window.localStorage.getItem(LAYOUT_STORAGE_KEY);
    if (!raw) return { filtersW: DEFAULT_FILTERS_W, listW: DEFAULT_LIST_W };
    const parsed = JSON.parse(raw) as { filtersW?: number; listW?: number };
    return {
      filtersW: clamp(
        Number(parsed.filtersW) || DEFAULT_FILTERS_W,
        MIN_FILTERS_W,
        MAX_FILTERS_W,
      ),
      listW: clamp(
        Number(parsed.listW) || DEFAULT_LIST_W,
        MIN_LIST_W,
        MAX_LIST_W,
      ),
    };
  } catch {
    return { filtersW: DEFAULT_FILTERS_W, listW: DEFAULT_LIST_W };
  }
}

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}

function ResizeHandle({
  onDragStart,
  label,
}: {
  onDragStart: (clientX: number) => void;
  label: string;
}) {
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      tabIndex={0}
      onPointerDown={(e: ReactPointerEvent<HTMLDivElement>) => {
        e.preventDefault();
        (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
        onDragStart(e.clientX);
      }}
      className="group relative z-10 hidden w-1.5 shrink-0 cursor-col-resize bg-transparent lg:block"
    >
      <div className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-slate-200 transition group-hover:bg-sky-400 group-active:bg-sky-500" />
    </div>
  );
}

export default function InboxPage() {
  const canEdit = useCanEdit();
  const [filters, setFilters] = useState<FilterState>(EMPTY_FILTERS);
  const [searchInput, setSearchInput] = useState("");
  const [threads, setThreads] = useState<InboxThreadSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<InboxThreadDetail | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [sending, setSending] = useState(false);
  const [replyOpen, setReplyOpen] = useState(false);
  const [campaignOptions, setCampaignOptions] = useState<
    Array<{ id: string; name: string }>
  >([]);
  const [senderOptions, setSenderOptions] = useState<
    Array<{ id: string; email: string }>
  >([]);
  const [filtersW, setFiltersW] = useState(DEFAULT_FILTERS_W);
  const [listW, setListW] = useState(DEFAULT_LIST_W);
  const dragRef = useRef<{
    which: "filters" | "list";
    startX: number;
    startW: number;
  } | null>(null);

  useEffect(() => {
    const widths = loadPanelWidths();
    setFiltersW(widths.filtersW);
    setListW(widths.listW);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(
        LAYOUT_STORAGE_KEY,
        JSON.stringify({ filtersW, listW }),
      );
    } catch {
      /* ignore */
    }
  }, [filtersW, listW]);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const delta = e.clientX - drag.startX;
      if (drag.which === "filters") {
        setFiltersW(clamp(drag.startW + delta, MIN_FILTERS_W, MAX_FILTERS_W));
      } else {
        setListW(clamp(drag.startW + delta, MIN_LIST_W, MAX_LIST_W));
      }
    };
    const onUp = () => {
      dragRef.current = null;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, []);

  const startDrag = (which: "filters" | "list", clientX: number) => {
    dragRef.current = {
      which,
      startX: clientX,
      startW: which === "filters" ? filtersW : listW,
    };
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  };

  const loadThreads = useCallback(async () => {
    setLoadingList(true);
    try {
      const data = await listInboxThreads({
        category: filters.category,
        campaignId: filters.campaignId || undefined,
        senderId: filters.senderId || undefined,
        unreadOnly: filters.unreadOnly,
        search: filters.search || undefined,
        page: 1,
        limit: 75,
      });
      setThreads(data.threads || []);
    } catch (error) {
      toast.error(getEmailServiceErrorMessage(error, "Failed to load inbox"));
    } finally {
      setLoadingList(false);
    }
  }, [filters]);

  const loadDetail = useCallback(async (threadId: string) => {
    setLoadingDetail(true);
    try {
      const data = await getInboxThread(threadId);
      setDetail(data);
      if (data.thread && !data.thread.isRead) {
        try {
          await markInboxThreadRead(threadId, true);
          setThreads((prev) =>
            prev.map((t) => (t.id === threadId ? { ...t, isRead: true } : t)),
          );
          setDetail((prev) =>
            prev
              ? { ...prev, thread: { ...prev.thread, isRead: true } }
              : prev,
          );
        } catch {
          /* non-fatal */
        }
      }
    } catch (error) {
      toast.error(getEmailServiceErrorMessage(error, "Failed to load thread"));
      setDetail(null);
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const thread = params.get("thread");
    const unread = params.get("unread") === "true";
    if (unread) {
      setFilters((prev) => ({ ...prev, unreadOnly: true }));
    }
    if (thread) setSelectedId(thread);
  }, []);

  useEffect(() => {
    void loadThreads();
  }, [loadThreads]);

  useEffect(() => {
    const handle = window.setTimeout(() => {
      setFilters((f) =>
        f.search === searchInput ? f : { ...f, search: searchInput },
      );
    }, 250);
    return () => window.clearTimeout(handle);
  }, [searchInput]);

  useEffect(() => {
    void (async () => {
      try {
        const [campaignsRes, senders] = await Promise.all([
          getAllCampaigns(1, 100),
          listSendingAccounts(),
        ]);
        setCampaignOptions(
          (campaignsRes.data || []).map((c: any) => ({
            id: String(c.id),
            name: c.name || `Campaign ${c.id}`,
          })),
        );
        setSenderOptions(
          (senders || [])
            .filter((s) =>
              ["gmail", "outlook", "zoho", "smtp"].includes(s.provider),
            )
            .map((s) => ({ id: String(s.id), email: s.email })),
        );
      } catch {
        /* filters optional */
      }
    })();
  }, []);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      setReplyOpen(false);
      return;
    }
    void loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  const selectedSummary = useMemo(
    () => threads.find((t) => t.id === selectedId) || null,
    [threads, selectedId],
  );

  const handleSendReply = async (payload: {
    bodyHtml: string;
    bodyText: string;
  }) => {
    if (!selectedId) return;
    if (!canEdit) {
      toast.error("Viewers cannot send replies");
      return;
    }
    setSending(true);
    try {
      await sendInboxReply(selectedId, {
        bodyHtml: payload.bodyHtml,
        bodyText: payload.bodyText,
      });
      toast.success("Reply sent");
      setReplyOpen(false);
      await loadDetail(selectedId);
      await loadThreads();
    } catch (error) {
      toast.error(getEmailServiceErrorMessage(error, "Failed to send reply"));
    } finally {
      setSending(false);
    }
  };

  const handleResumeHold = async () => {
    if (!selectedId || !canEdit) return;
    try {
      await resumeInboxOooHold(selectedId);
      toast.success("Sequence resumed");
      await loadDetail(selectedId);
    } catch (error) {
      toast.error(getEmailServiceErrorMessage(error, "Failed to resume sequence"));
    }
  };

  const handleOpportunityChange = async (status: InboxOpportunityStatus) => {
    if (!selectedId || !canEdit) return;
    try {
      const data = await updateInboxThreadOpportunity(selectedId, status);
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              thread: {
                ...prev.thread,
                opportunityStatus: data.opportunityStatus,
                opportunitySource: data.opportunitySource,
                meetingBookedAt: data.meetingBookedAt,
              },
            }
          : prev,
      );
      toast.success("Opportunity updated");
    } catch (error) {
      toast.error(
        getEmailServiceErrorMessage(error, "Failed to update opportunity"),
      );
    }
  };

  const handleCategoryChange = async (category: InboxReplyCategory) => {
    if (!selectedId || !canEdit) return;
    try {
      await updateInboxThreadCategory(selectedId, category);
      setThreads((prev) =>
        prev.map((t) =>
          t.id === selectedId
            ? { ...t, replyCategory: category, categorySource: "manual" }
            : t,
        ),
      );
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              thread: {
                ...prev.thread,
                replyCategory: category,
                categorySource: "manual",
              },
            }
          : prev,
      );
      toast.success("Category updated");
    } catch (error) {
      toast.error(
        getEmailServiceErrorMessage(error, "Failed to update category"),
      );
    }
  };

  const viewActive = !filters.unreadOnly && filters.category === "all";
  const unreadActive = filters.unreadOnly && filters.category === "all";

  return (
    <div className="flex h-[calc(100vh-4rem)] flex-col gap-3 p-4 md:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 shrink-0">
          <h1 data-guide="inbox-header" className="text-xl font-semibold text-slate-900">Inbox</h1>
          <Guide />
          <p className="text-sm text-slate-500">
            Replies from connected sending accounts, tagged and ready to answer.
          </p>
        </div>

        <div className="flex min-w-0 flex-1 items-center gap-2 sm:max-w-2xl sm:justify-end">
          <div className="relative min-w-0 flex-1">
            <IconSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search email or subject"
              className="w-full rounded-full border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm text-slate-800 outline-none transition focus:border-slate-300 focus:bg-white focus:ring-2 focus:ring-sky-100"
            />
          </div>
          <button
            type="button"
            onClick={() => void loadThreads()}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 hover:bg-slate-50"
          >
            <IconRefresh className="h-4 w-4" />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>
      </div>

      <WorkspaceRoleBanner variant="viewer-action" className="mb-0" />

      <div
        className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white lg:flex-row"
        style={
          {
            ["--inbox-filters-w" as string]: `${filtersW}px`,
            ["--inbox-list-w" as string]: `${listW}px`,
          } as Record<string, string>
        }
      >
        {/* Filters */}
        <aside className="flex min-h-0 w-full shrink-0 flex-col border-b border-slate-200 p-2 lg:w-[var(--inbox-filters-w)] lg:border-b-0">
          <p className="px-2 pb-1 pt-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Views
          </p>
          <button
            type="button"
            onClick={() =>
              setFilters((f) => ({
                ...f,
                unreadOnly: false,
                category: "all",
              }))
            }
            className={`mb-0.5 flex w-full items-center rounded-full px-2.5 py-1.5 text-left text-[13px] ${
              viewActive
                ? "bg-sky-100 font-semibold text-sky-900"
                : "text-slate-700 hover:bg-slate-50"
            }`}
          >
            All replies
          </button>
          <button
            type="button"
            onClick={() =>
              setFilters((f) => ({
                ...f,
                unreadOnly: true,
                category: "all",
              }))
            }
            className={`mb-2 flex w-full items-center rounded-full px-2.5 py-1.5 text-left text-[13px] ${
              unreadActive
                ? "bg-sky-100 font-semibold text-sky-900"
                : "text-slate-700 hover:bg-slate-50"
            }`}
          >
            Unread only
          </button>

          <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Categories
          </p>
          <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto">
            {INBOX_CATEGORIES.filter((c) => c.id !== "all").map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() =>
                  setFilters((f) => ({
                    ...f,
                    category: cat.id as InboxListCategory,
                    unreadOnly: false,
                  }))
                }
                className={`flex w-full items-center rounded-full px-2.5 py-1.5 text-left text-[13px] ${
                  filters.category === cat.id
                    ? "bg-slate-100 font-medium text-slate-900"
                    : "text-slate-600 hover:bg-slate-50"
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="mt-2 space-y-2 border-t border-slate-100 px-1 pt-2">
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Campaign
              <select
                value={filters.campaignId}
                onChange={(e) =>
                  setFilters((f) => ({ ...f, campaignId: e.target.value }))
                }
                className="mt-1 w-full truncate rounded-md border border-slate-200 bg-white px-1.5 py-1 text-xs text-slate-800"
              >
                <option value="">All campaigns</option>
                {campaignOptions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Inbox
              <select
                value={filters.senderId}
                onChange={(e) =>
                  setFilters((f) => ({ ...f, senderId: e.target.value }))
                }
                className="mt-1 w-full truncate rounded-md border border-slate-200 bg-white px-1.5 py-1 text-xs text-slate-800"
              >
                <option value="">All inboxes</option>
                {senderOptions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.email}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </aside>

        <ResizeHandle
          label="Resize filters panel"
          onDragStart={(x) => startDrag("filters", x)}
        />

        {/* Thread list */}
        <section className="flex min-h-0 w-full shrink-0 flex-col border-b border-slate-200 lg:w-[var(--inbox-list-w)] lg:border-b-0">
          <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2">
            <p className="text-xs font-medium text-slate-500">
              {loadingList
                ? "Loading…"
                : `${threads.length} conversation${threads.length === 1 ? "" : "s"}`}
            </p>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {loadingList ? (
              <div className="flex items-center justify-center gap-2 p-8 text-sm text-slate-500">
                <IconLoader2 className="h-4 w-4 animate-spin" />
                Loading…
              </div>
            ) : threads.length === 0 ? (
              <div className="flex flex-col items-center gap-2 p-8 text-center text-sm text-slate-500">
                <IconInbox className="h-8 w-8 text-slate-300" />
                No replies yet. Connect inboxes and send campaigns to collect
                replies here.
              </div>
            ) : (
              threads.map((thread) => {
                const active = thread.id === selectedId;
                return (
                  <button
                    key={thread.id}
                    type="button"
                    onClick={() => setSelectedId(thread.id)}
                    className={`group block w-full border-b border-slate-100 px-3 py-2.5 text-left transition-colors ${
                      active ? "bg-sky-50" : "bg-white hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <p
                        className={`min-w-0 truncate text-[13px] ${
                          thread.isRead
                            ? "font-medium text-slate-700"
                            : "font-semibold text-slate-900"
                        }`}
                      >
                        {thread.leadName || thread.leadEmail}
                      </p>
                      <span className="shrink-0 text-[11px] text-slate-400">
                        {formatRelativeTime(thread.lastMessageAt)}
                      </span>
                    </div>
                    <p
                      className={`mt-0.5 truncate text-[13px] ${
                        thread.isRead
                          ? "font-normal text-slate-600"
                          : "font-semibold text-slate-800"
                      }`}
                    >
                      {thread.subject || "(no subject)"}
                      <span className="font-normal text-slate-400">
                        {" "}
                        · {thread.campaignName}
                      </span>
                    </p>
                    <div className="mt-1.5 flex items-center gap-1.5">
                      <InboxCategoryChip category={thread.replyCategory} />
                      {!thread.isRead ? (
                        <span className="h-1.5 w-1.5 rounded-full bg-sky-500" />
                      ) : null}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        <ResizeHandle
          label="Resize conversation list"
          onDragStart={(x) => startDrag("list", x)}
        />

        {/* Reading pane */}
        <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-white">
          {!selectedId ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-sm text-slate-500">
              <IconMailOpened className="h-8 w-8 text-slate-300" />
              Select a conversation to read and reply.
            </div>
          ) : loadingDetail || !detail ? (
            <div className="flex flex-1 items-center justify-center gap-2 text-sm text-slate-500">
              <IconLoader2 className="h-4 w-4 animate-spin" />
              Loading conversation…
            </div>
          ) : (
            <>
              <div className="shrink-0 border-b border-slate-100">
                <div className="flex items-center gap-3 px-5 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <h2 className="truncate text-lg font-normal text-slate-900">
                        {detail.thread.subject || "(no subject)"}
                      </h2>
                      <InboxCategoryChip
                        category={detail.thread.replyCategory}
                      />
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={!canEdit}
                    onClick={() => setReplyOpen(true)}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-sky-600 px-3.5 py-1.5 text-sm font-medium text-white hover:bg-sky-700 disabled:opacity-50"
                  >
                    <IconSend className="h-4 w-4" />
                    Reply
                  </button>
                </div>

                <Accordion
                  type="single"
                  collapsible
                  defaultValue=""
                  className="border-t border-slate-100"
                >
                  <AccordionItem value="details" className="border-b-0">
                    <AccordionTrigger className="px-5 py-2.5 text-xs font-medium text-slate-500 hover:no-underline">
                      Thread details ·{" "}
                      {detail.thread.leadName || detail.thread.leadEmail}
                      {detail.thread.campaignName
                        ? ` · ${detail.thread.campaignName}`
                        : ""}
                    </AccordionTrigger>
                    <AccordionContent className="space-y-3 px-5 pb-4">
                      <div className="space-y-1 text-sm">
                        <p className="text-slate-700">
                          {detail.thread.leadName || detail.thread.leadEmail}
                          {detail.thread.leadName ? (
                            <span className="text-slate-400">
                              {" "}
                              &lt;{detail.thread.leadEmail}&gt;
                            </span>
                          ) : null}
                        </p>
                        <p className="text-xs text-slate-500">
                          {detail.thread.campaignName}
                          {detail.thread.senderEmail
                            ? ` · via ${detail.thread.senderEmail}`
                            : ""}
                        </p>
                        <p className="text-xs text-slate-500">
                          {sequenceStateLabel(
                            detail.thread.sequenceStatus,
                            detail.thread.sequenceStoppedReason,
                          )}
                        </p>
                        <p className="text-xs text-slate-500">
                          Lead status:{" "}
                          <span className="font-medium text-slate-700">
                            {detail.thread.leadStatus || "—"}
                          </span>
                          {selectedSummary?.leadEmail || detail.thread.leadEmail
                            ? ` · ${selectedSummary?.leadEmail || detail.thread.leadEmail}`
                            : ""}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {detail.sequenceTimeline.length === 0 ? (
                          <span className="rounded-full bg-slate-50 px-2.5 py-1 text-[11px] text-slate-500">
                            No sequence emails
                          </span>
                        ) : (
                          detail.sequenceTimeline.map((step) => (
                            <span
                              key={step.id}
                              title={step.subject}
                              className={`inline-flex max-w-full items-center truncate rounded-full px-2.5 py-1 text-[11px] font-medium ${
                                step.isReplyStep
                                  ? "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200"
                                  : "bg-slate-50 text-slate-600 ring-1 ring-slate-200"
                              }`}
                            >
                              {sequenceStepLabel(step)}
                              {step.subject ? ` · ${step.subject}` : ""}
                            </span>
                          ))
                        )}
                      </div>

                      {canEdit ? (
                        <label className="block text-xs text-slate-500">
                          Opportunity
                          <select
                            value={detail.thread.opportunityStatus || ""}
                            onChange={(e) =>
                              void handleOpportunityChange(
                                e.target.value as InboxOpportunityStatus,
                              )
                            }
                            className="mt-1 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700"
                          >
                            <option value="" disabled>
                              Set opportunity
                            </option>
                            <option value="interested">Interested</option>
                            <option value="meeting_booked">Meeting booked</option>
                            <option value="won">Won</option>
                            <option value="lost">Lost</option>
                            <option value="not_interested">Not interested</option>
                          </select>
                        </label>
                      ) : detail.thread.opportunityStatus ? (
                        <p className="text-xs text-slate-500">
                          Opportunity:{" "}
                          <span className="font-medium text-slate-700">
                            {detail.thread.opportunityStatus.replace(/_/g, " ")}
                          </span>
                        </p>
                      ) : null}
                      {canEdit ? (
                        <label className="block text-xs text-slate-500">
                          Category
                          <select
                            value={detail.thread.replyCategory}
                            onChange={(e) =>
                              void handleCategoryChange(
                                e.target.value as InboxReplyCategory,
                              )
                            }
                            className="mt-1 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700"
                          >
                            {INBOX_CATEGORIES.filter(
                              (c) =>
                                c.id !== "all" &&
                                c.id !== "interested" &&
                                c.id !== "replied",
                            ).map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.label}
                                </option>
                              ))}
                          </select>
                        </label>
                      ) : null}
                      {canEdit &&
                      detail.thread.sequenceStatus === "paused" &&
                      detail.thread.sequenceStoppedReason === "ooo_hold" ? (
                        <button
                          type="button"
                          onClick={() => void handleResumeHold()}
                          className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Resume sequence
                        </button>
                      ) : null}
                    </AccordionContent>
                  </AccordionItem>
                </Accordion>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto px-5 md:px-8">
                {detail.messages.length === 0 ? (
                  <p className="py-10 text-center text-sm text-slate-500">
                    No messages in this thread yet.
                  </p>
                ) : (
                  detail.messages.map((message) => (
                    <InboxEmailMessage
                      key={message.id}
                      message={message}
                      leadName={detail.thread.leadName}
                      ourDisplayName={
                        detail.thread.senderDisplayName || "You"
                      }
                      ourEmail={detail.thread.senderEmail}
                    />
                  ))
                )}
              </div>
            </>
          )}
        </section>
      </div>

      {detail ? (
        <InboxReplyModal
          open={replyOpen}
          onOpenChange={setReplyOpen}
          toName={detail.thread.leadName}
          toEmail={detail.thread.leadEmail}
          fromEmail={detail.thread.senderEmail}
          subject={detail.thread.subject || "(no subject)"}
          sending={sending}
          onSend={handleSendReply}
        />
      ) : null}
    </div>
  );
}

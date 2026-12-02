"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import InboxCategoryChip from "@/components/inbox/InboxCategoryChip";
import {
  INBOX_CATEGORIES,
  formatRelativeTime,
  plainPreview,
} from "@/components/inbox/inboxUtils";
import WorkspaceRoleBanner from "@/components/workspace/WorkspaceRoleBanner";
import { useCanEdit } from "@/context/WorkspaceContext";
import {
  getAllCampaigns,
  getInboxThread,
  getEmailServiceErrorMessage,
  listInboxThreads,
  listSendingAccounts,
  markInboxThreadRead,
  sendInboxReply,
  updateInboxThreadCategory,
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
  category: InboxReplyCategory | "all";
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

export default function InboxPage() {
  const canEdit = useCanEdit();
  const [filters, setFilters] = useState<FilterState>(EMPTY_FILTERS);
  const [threads, setThreads] = useState<InboxThreadSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<InboxThreadDetail | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [sending, setSending] = useState(false);
  const [replyText, setReplyText] = useState("");
  const [campaignOptions, setCampaignOptions] = useState<
    Array<{ id: string; name: string }>
  >([]);
  const [senderOptions, setSenderOptions] = useState<
    Array<{ id: string; email: string }>
  >([]);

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
    void loadThreads();
  }, [loadThreads]);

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
      setReplyText("");
      return;
    }
    void loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  const selectedSummary = useMemo(
    () => threads.find((t) => t.id === selectedId) || null,
    [threads, selectedId],
  );

  const handleSendReply = async () => {
    if (!selectedId || !replyText.trim()) return;
    if (!canEdit) {
      toast.error("Viewers cannot send replies");
      return;
    }
    setSending(true);
    try {
      await sendInboxReply(selectedId, { bodyText: replyText.trim() });
      toast.success("Reply sent");
      setReplyText("");
      await loadDetail(selectedId);
      await loadThreads();
    } catch (error) {
      toast.error(getEmailServiceErrorMessage(error, "Failed to send reply"));
    } finally {
      setSending(false);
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

  return (
    <div className="flex h-[calc(100vh-4rem)] flex-col gap-3 p-4 md:p-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-zinc-900">Inbox</h1>
          <p className="text-sm text-zinc-500">
            Replies from connected sending accounts, tagged and ready to answer.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadThreads()}
          className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-sm text-zinc-700 hover:bg-zinc-50"
        >
          <IconRefresh className="h-4 w-4" />
          Refresh
        </button>
      </div>

      <WorkspaceRoleBanner variant="viewer-action" className="mb-2" />

      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden rounded-xl border border-zinc-200 bg-white lg:grid-cols-[220px_300px_minmax(0,1fr)]">
        {/* Filters */}
        <aside className="border-b border-zinc-200 p-3 lg:border-b-0 lg:border-r">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-400">
            Views
          </p>
          <button
            type="button"
            onClick={() =>
              setFilters((f) => ({ ...f, unreadOnly: false, category: "all" }))
            }
            className={`mb-1 flex w-full items-center rounded-md px-2 py-1.5 text-left text-sm ${
              !filters.unreadOnly && filters.category === "all"
                ? "bg-zinc-900 text-white"
                : "text-zinc-700 hover:bg-zinc-50"
            }`}
          >
            All replies
          </button>
          <button
            type="button"
            onClick={() =>
              setFilters((f) => ({ ...f, unreadOnly: true, category: "all" }))
            }
            className={`mb-3 flex w-full items-center rounded-md px-2 py-1.5 text-left text-sm ${
              filters.unreadOnly
                ? "bg-zinc-900 text-white"
                : "text-zinc-700 hover:bg-zinc-50"
            }`}
          >
            Unread only
          </button>

          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-400">
            Categories
          </p>
          <div className="space-y-0.5">
            {INBOX_CATEGORIES.filter((c) => c.id !== "all").map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() =>
                  setFilters((f) => ({
                    ...f,
                    category: cat.id as InboxReplyCategory,
                    unreadOnly: false,
                  }))
                }
                className={`flex w-full items-center rounded-md px-2 py-1.5 text-left text-sm ${
                  filters.category === cat.id
                    ? "bg-zinc-100 font-medium text-zinc-900"
                    : "text-zinc-600 hover:bg-zinc-50"
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="mt-4 space-y-2 border-t border-zinc-100 pt-3">
            <label className="block text-xs font-medium text-zinc-500">
              Campaign
              <select
                value={filters.campaignId}
                onChange={(e) =>
                  setFilters((f) => ({ ...f, campaignId: e.target.value }))
                }
                className="mt-1 w-full rounded-md border border-zinc-200 bg-white px-2 py-1.5 text-sm text-zinc-800"
              >
                <option value="">All campaigns</option>
                {campaignOptions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-medium text-zinc-500">
              Inbox
              <select
                value={filters.senderId}
                onChange={(e) =>
                  setFilters((f) => ({ ...f, senderId: e.target.value }))
                }
                className="mt-1 w-full rounded-md border border-zinc-200 bg-white px-2 py-1.5 text-sm text-zinc-800"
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

        {/* Thread list */}
        <section className="flex min-h-0 flex-col border-b border-zinc-200 lg:border-b-0 lg:border-r">
          <div className="border-b border-zinc-100 p-2">
            <div className="relative">
              <IconSearch className="pointer-events-none absolute left-2 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
              <input
                value={filters.search}
                onChange={(e) =>
                  setFilters((f) => ({ ...f, search: e.target.value }))
                }
                placeholder="Search email or subject"
                className="w-full rounded-md border border-zinc-200 py-1.5 pl-8 pr-2 text-sm outline-none focus:border-zinc-400"
              />
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {loadingList ? (
              <div className="flex items-center justify-center gap-2 p-8 text-sm text-zinc-500">
                <IconLoader2 className="h-4 w-4 animate-spin" />
                Loading…
              </div>
            ) : threads.length === 0 ? (
              <div className="flex flex-col items-center gap-2 p-8 text-center text-sm text-zinc-500">
                <IconInbox className="h-8 w-8 text-zinc-300" />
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
                    className={`block w-full border-b border-zinc-100 px-3 py-3 text-left transition-colors ${
                      active ? "bg-zinc-50" : "hover:bg-zinc-50/70"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p
                          className={`truncate text-sm ${
                            thread.isRead
                              ? "font-medium text-zinc-700"
                              : "font-semibold text-zinc-900"
                          }`}
                        >
                          {thread.leadName || thread.leadEmail}
                        </p>
                        <p className="truncate text-xs text-zinc-500">
                          {thread.subject || "(no subject)"}
                        </p>
                      </div>
                      <span className="shrink-0 text-[11px] text-zinc-400">
                        {formatRelativeTime(thread.lastMessageAt)}
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <InboxCategoryChip category={thread.replyCategory} />
                      <span className="truncate text-[11px] text-zinc-400">
                        {thread.campaignName}
                      </span>
                      {!thread.isRead ? (
                        <span className="h-1.5 w-1.5 rounded-full bg-blue-500" />
                      ) : null}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Detail */}
        <section className="flex min-h-0 flex-col">
          {!selectedId ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-sm text-zinc-500">
              <IconMailOpened className="h-8 w-8 text-zinc-300" />
              Select a conversation to read and reply.
            </div>
          ) : loadingDetail || !detail ? (
            <div className="flex flex-1 items-center justify-center gap-2 text-sm text-zinc-500">
              <IconLoader2 className="h-4 w-4 animate-spin" />
              Loading conversation…
            </div>
          ) : (
            <>
              <header className="border-b border-zinc-100 px-4 py-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="truncate text-base font-semibold text-zinc-900">
                      {detail.thread.leadName || detail.thread.leadEmail}
                    </h2>
                    <p className="truncate text-sm text-zinc-500">
                      {detail.thread.subject}
                    </p>
                    <p className="mt-1 text-xs text-zinc-400">
                      {detail.thread.campaignName}
                      {detail.thread.senderEmail
                        ? ` · via ${detail.thread.senderEmail}`
                        : ""}
                      {detail.thread.matchedSequenceStep != null
                        ? ` · replied on step ${Number(detail.thread.matchedSequenceStep) + 1}`
                        : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <InboxCategoryChip category={detail.thread.replyCategory} />
                    {canEdit ? (
                      <select
                        value={detail.thread.replyCategory}
                        onChange={(e) =>
                          void handleCategoryChange(
                            e.target.value as InboxReplyCategory,
                          )
                        }
                        className="rounded-md border border-zinc-200 bg-white px-2 py-1 text-xs text-zinc-700"
                      >
                        {INBOX_CATEGORIES.filter((c) => c.id !== "all").map(
                          (c) => (
                            <option key={c.id} value={c.id}>
                              {c.label}
                            </option>
                          ),
                        )}
                      </select>
                    ) : null}
                  </div>
                </div>
              </header>

              <div className="grid min-h-0 flex-1 grid-cols-1 xl:grid-cols-[minmax(0,1fr)_240px]">
                <div className="flex min-h-0 flex-col">
                  <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
                    {detail.messages.map((message) => {
                      const inbound = message.direction === "inbound";
                      return (
                        <div
                          key={message.id}
                          className={`rounded-lg border px-3 py-2.5 ${
                            inbound
                              ? "border-zinc-200 bg-white"
                              : "border-emerald-100 bg-emerald-50/40"
                          }`}
                        >
                          <div className="mb-1 flex items-center justify-between gap-2 text-xs text-zinc-500">
                            <span>
                              {inbound ? "Lead" : "You"} · {message.fromEmail}
                            </span>
                            <span>
                              {formatRelativeTime(
                                message.receivedAt || message.sentAt,
                              )}
                            </span>
                          </div>
                          {message.bodyHtml ? (
                            <div
                              className="prose prose-sm max-w-none text-zinc-800"
                              dangerouslySetInnerHTML={{
                                __html: message.bodyHtml,
                              }}
                            />
                          ) : (
                            <pre className="whitespace-pre-wrap font-sans text-sm text-zinc-800">
                              {message.bodyText ||
                                plainPreview(
                                  message.bodyText,
                                  message.bodyHtml,
                                ) ||
                                "(empty)"}
                            </pre>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <div className="border-t border-zinc-100 p-3">
                    <textarea
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      rows={4}
                      disabled={!canEdit}
                      placeholder={
                        canEdit
                          ? `Reply as ${detail.thread.senderEmail || "connected inbox"}…`
                          : "Viewers cannot send replies"
                      }
                      className="w-full resize-none rounded-md border border-zinc-200 px-3 py-2 text-sm outline-none focus:border-zinc-400 disabled:bg-zinc-50"
                    />
                    <div className="mt-2 flex justify-end">
                      <button
                        type="button"
                        disabled={!canEdit || sending || !replyText.trim()}
                        onClick={() => void handleSendReply()}
                        className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50"
                      >
                        {sending ? (
                          <IconLoader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <IconSend className="h-4 w-4" />
                        )}
                        Send reply
                      </button>
                    </div>
                  </div>
                </div>

                <aside className="hidden border-l border-zinc-100 p-3 xl:block">
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-400">
                    Sequence
                  </p>
                  <div className="space-y-2">
                    {detail.sequenceTimeline.length === 0 ? (
                      <p className="text-xs text-zinc-500">No sequence emails.</p>
                    ) : (
                      detail.sequenceTimeline.map((step) => (
                        <div
                          key={step.id}
                          className={`rounded-md border px-2 py-1.5 text-xs ${
                            step.isReplyStep
                              ? "border-emerald-300 bg-emerald-50"
                              : "border-zinc-200 bg-white"
                          }`}
                        >
                          <p className="font-medium text-zinc-800">
                            Step {Number(step.sequenceStepIndex) + 1}
                            {step.isReplyStep ? " · reply here" : ""}
                          </p>
                          <p className="truncate text-zinc-500">{step.subject}</p>
                          <div className="mt-1 flex flex-wrap gap-1 text-[10px] text-zinc-500">
                            {step.sentAt ? <span>Sent</span> : null}
                            {step.openedAt || step.readAt ? (
                              <span>· Opened</span>
                            ) : null}
                            {step.clickedAt ? <span>· Clicked</span> : null}
                            {step.repliedAt ? <span>· Replied</span> : null}
                            {step.bouncedAt ? <span>· Bounced</span> : null}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                  <div className="mt-4 border-t border-zinc-100 pt-3 text-xs text-zinc-500">
                    <p>
                      Lead status:{" "}
                      <span className="text-zinc-800">
                        {detail.thread.leadStatus || "—"}
                      </span>
                    </p>
                    <p className="mt-1 truncate">
                      {selectedSummary?.leadEmail || detail.thread.leadEmail}
                    </p>
                  </div>
                </aside>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

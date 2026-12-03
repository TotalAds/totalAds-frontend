"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";

import { useWorkspace } from "@/context/WorkspaceContext";
import { IconAlertTriangle, IconArrowUpRight, IconX } from "@tabler/icons-react";

function bannerFingerprint(parts: {
  seatsUsed: number;
  maxSeats: number;
  workspacesUsed: number;
  maxWorkspaces: number;
  kind: "seat" | "workspace" | "seat-near" | "workspace-near";
}) {
  return [
    "workspace-limit-banner",
    parts.kind,
    parts.seatsUsed,
    parts.maxSeats,
    parts.workspacesUsed,
    parts.maxWorkspaces,
  ].join(":");
}

export default function WorkspaceLimitBanner() {
  const { activeWorkspace, billingAccount, canManageBilling, isLoading } =
    useWorkspace();
  const [dismissed, setDismissed] = useState(false);

  const seatLimit =
    !!activeWorkspace &&
    activeWorkspace.maxSeats > 0 &&
    activeWorkspace.seatsUsed >= activeWorkspace.maxSeats;
  const seatNear =
    !!activeWorkspace &&
    activeWorkspace.maxSeats > 0 &&
    activeWorkspace.seatsUsed >= activeWorkspace.maxSeats - 1 &&
    !seatLimit;

  const wsLimit =
    !!billingAccount &&
    billingAccount.maxWorkspaces > 0 &&
    billingAccount.workspacesUsed >= billingAccount.maxWorkspaces;
  const wsNear =
    !!billingAccount &&
    billingAccount.maxWorkspaces > 0 &&
    billingAccount.workspacesUsed >= billingAccount.maxWorkspaces - 1 &&
    !wsLimit;

  const kind = seatLimit
    ? "seat"
    : wsLimit
      ? "workspace"
      : seatNear
        ? "seat-near"
        : wsNear
          ? "workspace-near"
          : null;

  const fingerprint = useMemo(() => {
    if (!kind || !activeWorkspace) return null;
    return bannerFingerprint({
      kind,
      seatsUsed: activeWorkspace.seatsUsed,
      maxSeats: activeWorkspace.maxSeats,
      workspacesUsed: billingAccount?.workspacesUsed ?? 0,
      maxWorkspaces: billingAccount?.maxWorkspaces ?? 0,
    });
  }, [kind, activeWorkspace, billingAccount]);

  useEffect(() => {
    if (!fingerprint || typeof window === "undefined") {
      setDismissed(false);
      return;
    }
    setDismissed(window.sessionStorage.getItem(fingerprint) === "1");
  }, [fingerprint]);

  if (isLoading || !canManageBilling || !activeWorkspace || !kind || !fingerprint) {
    return null;
  }
  if (dismissed) return null;

  const isAtLimit = seatLimit || wsLimit;
  const message = seatLimit
    ? `This workspace has reached its seat limit (${activeWorkspace.seatsUsed}/${activeWorkspace.maxSeats}).`
    : wsLimit
      ? `Your plan has reached its workspace limit (${billingAccount?.workspacesUsed}/${billingAccount?.maxWorkspaces}).`
      : seatNear
        ? `This workspace is almost at its seat limit (${activeWorkspace.seatsUsed}/${activeWorkspace.maxSeats}).`
        : `Your plan is almost at its workspace limit (${billingAccount?.workspacesUsed}/${billingAccount?.maxWorkspaces}).`;

  const dismiss = () => {
    try {
      window.sessionStorage.setItem(fingerprint, "1");
    } catch {
      /* ignore */
    }
    setDismissed(true);
  };

  return (
    <div
      className={`mx-4 mt-4 mb-0 flex items-start gap-3 rounded-xl border px-4 py-3 shadow-sm ${
        isAtLimit
          ? "border-amber-400 bg-amber-50"
          : "border-amber-200 bg-amber-50/90"
      }`}
    >
      <div
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
          isAtLimit ? "bg-amber-100" : "bg-amber-100/80"
        }`}
      >
        <IconAlertTriangle
          className={`h-5 w-5 ${isAtLimit ? "text-amber-700" : "text-amber-600"}`}
        />
      </div>
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-semibold text-amber-950">
          {isAtLimit ? "Plan limit reached" : "Approaching plan limit"}
        </p>
        <p className="mt-0.5 text-amber-900/90">{message}</p>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <Link
          href="/email/pricing"
          className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-amber-700"
        >
          Upgrade
          <IconArrowUpRight className="h-3.5 w-3.5" />
        </Link>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss plan limit banner"
          className="rounded-lg p-1.5 text-amber-800/70 transition-colors hover:bg-amber-100 hover:text-amber-950"
        >
          <IconX className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

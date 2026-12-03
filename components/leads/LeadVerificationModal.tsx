"use client";

import { useEffect, useState } from "react";
import {
  IconAlertTriangle,
  IconCircleCheck,
  IconLoader2,
  IconShieldCheck,
  IconShieldX,
} from "@tabler/icons-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  BulkVerifyLeadsResponse,
  LeadVerificationResult,
  verifyLeadWithReoon,
} from "@/utils/api/reoonClient";

interface LeadVerificationModalProps {
  isOpen: boolean;
  lead: {
    id: string;
    email: string;
  } | null;
  onClose: () => void;
}

type FlagTone = "risk" | "ok";

function statusBadgeClass(status: string | undefined) {
  if (!status) return "bg-slate-100 text-slate-600";
  const normalized = status.toLowerCase();
  if (normalized === "safe" || normalized === "valid") {
    return "bg-emerald-50 text-emerald-700";
  }
  if (["invalid", "disposable", "spamtrap"].includes(normalized)) {
    return "bg-rose-50 text-rose-700";
  }
  if (["catch_all", "role_account", "unknown"].includes(normalized)) {
    return "bg-amber-50 text-amber-700";
  }
  return "bg-slate-100 text-slate-600";
}

function formatStatusLabel(status: string | undefined) {
  if (!status) return "Unknown";
  return status.replace(/_/g, " ");
}

function FlagCell({
  label,
  value,
  tone,
}: {
  label: string;
  value: boolean | null | undefined;
  tone: FlagTone;
}) {
  if (value == null) return null;

  const isPositive = tone === "ok" ? value : !value;
  const isNegative = tone === "ok" ? !value : value;

  return (
    <div className="flex items-center justify-between gap-3 rounded-md bg-white px-3 py-2 ring-1 ring-slate-100">
      <span className="text-xs font-medium text-slate-600">{label}</span>
      <span
        className={
          isPositive
            ? "text-xs font-semibold text-emerald-700"
            : isNegative
              ? "text-xs font-semibold text-rose-700"
              : "text-xs font-medium text-slate-500"
        }
      >
        {value ? "Yes" : "No"}
      </span>
    </div>
  );
}

function VerdictPanel({ result }: { result: LeadVerificationResult }) {
  const isSafe = result.isSafeToSend === true;
  const isUnsafe = result.isSafeToSend === false;

  const panelClass = isSafe
    ? "border-emerald-200 bg-emerald-50"
    : isUnsafe
      ? "border-rose-200 bg-rose-50"
      : "border-amber-200 bg-amber-50";

  const iconClass = isSafe
    ? "text-emerald-600"
    : isUnsafe
      ? "text-rose-600"
      : "text-amber-600";

  const titleClass = isSafe
    ? "text-emerald-900"
    : isUnsafe
      ? "text-rose-900"
      : "text-amber-900";

  const subtitleClass = isSafe
    ? "text-emerald-700/80"
    : isUnsafe
      ? "text-rose-700/80"
      : "text-amber-700/80";

  const Icon = isSafe
    ? IconShieldCheck
    : isUnsafe
      ? IconShieldX
      : IconAlertTriangle;

  const title = isSafe
    ? "Safe to send"
    : isUnsafe
      ? "Not safe to send"
      : "Needs review";

  const subtitle = isSafe
    ? "This address passed Reoon checks and can be used in campaigns."
    : isUnsafe
      ? "Do not treat this lead as send-ready until the risk is resolved."
      : "Reoon could not confirm a clear safe/unsafe result for this address.";

  return (
    <div className={`rounded-xl border px-4 py-3.5 ${panelClass}`}>
      <div className="flex items-start gap-3">
        <div className={`mt-0.5 shrink-0 ${iconClass}`}>
          <Icon size={22} stroke={1.75} />
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <div>
            <p className={`text-sm font-semibold ${titleClass}`}>{title}</p>
            <p className={`mt-0.5 text-xs leading-relaxed ${subtitleClass}`}>
              {subtitle}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
              Status
            </span>
            <span
              className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize ${statusBadgeClass(
                result.status
              )}`}
            >
              {formatStatusLabel(result.status)}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function LeadVerificationModal({
  isOpen,
  lead,
  onClose,
}: LeadVerificationModalProps) {
  const [isVerifying, setIsVerifying] = useState(false);
  const [result, setResult] = useState<LeadVerificationResult | null>(null);

  useEffect(() => {
    if (!isOpen || !lead) {
      setResult(null);
      setIsVerifying(false);
      return;
    }

    const runVerification = async () => {
      try {
        setIsVerifying(true);
        const response: BulkVerifyLeadsResponse = await verifyLeadWithReoon({
          leadId: lead.id,
          mode: "power",
        });

        const match = response.results.find((r) => r.leadId === lead.id);
        if (match) {
          setResult(match);
        } else if (response.results.length > 0) {
          setResult(response.results[0]);
        } else {
          toast.error("No verification result returned for this lead.");
        }
      } catch (error: any) {
        console.error("Lead verification error:", error);
        const message =
          error?.response?.data?.message ||
          error?.message ||
          "Failed to verify lead with Reoon. Please check your Reoon configuration in Settings → Integrations.";
        toast.error(message);
      } finally {
        setIsVerifying(false);
      }
    };

    runVerification();
  }, [isOpen, lead]);

  const riskFlags = result
    ? [
        { label: "Disposable", value: result.isDisposable },
        { label: "Spamtrap", value: result.isSpamtrap },
        { label: "Catch-all", value: result.isCatchAll },
        { label: "Role account", value: result.isRoleAccount },
        { label: "Inbox full", value: result.hasInboxFull },
        { label: "Disabled", value: result.isDisabled },
      ].filter((flag) => flag.value != null)
    : [];

  const mailboxFlags = result
    ? [
        { label: "SMTP connectable", value: result.canConnectSmtp },
        { label: "MX accepts mail", value: result.mxAcceptsMail },
      ].filter((flag) => flag.value != null)
    : [];

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md overflow-hidden border-slate-200 bg-white p-0 shadow-xl">
        <DialogHeader className="border-b border-slate-200 px-6 py-4">
          <DialogTitle className="pr-8 text-lg font-semibold text-slate-900">
            Verify lead with Reoon
          </DialogTitle>
          <DialogDescription className="mt-1 truncate text-sm text-slate-500">
            {lead ? lead.email : "No lead selected"}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 px-6 py-5">
          {!lead ? (
            <p className="py-6 text-center text-sm text-slate-500">
              No lead selected.
            </p>
          ) : isVerifying && !result ? (
            <div className="flex flex-col items-center justify-center gap-3 py-10">
              <IconLoader2
                className="animate-spin text-brand-main"
                size={28}
                stroke={1.75}
              />
              <div className="text-center">
                <p className="text-sm font-medium text-slate-800">
                  Verifying email
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Checking this address with Reoon Email Verifier…
                </p>
              </div>
            </div>
          ) : result ? (
            <>
              <VerdictPanel result={result} />

              {riskFlags.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Risk signals
                  </h3>
                  <div className="grid grid-cols-2 gap-2">
                    {riskFlags.map((flag) => (
                      <FlagCell
                        key={flag.label}
                        label={flag.label}
                        value={flag.value}
                        tone="risk"
                      />
                    ))}
                  </div>
                </section>
              )}

              {mailboxFlags.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Mailbox checks
                  </h3>
                  <div className="grid grid-cols-2 gap-2">
                    {mailboxFlags.map((flag) => (
                      <FlagCell
                        key={flag.label}
                        label={flag.label}
                        value={flag.value}
                        tone="ok"
                      />
                    ))}
                  </div>
                </section>
              )}

              <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-slate-500">
                <IconCircleCheck
                  size={14}
                  className="mt-0.5 shrink-0 text-slate-400"
                  stroke={1.75}
                />
                <span>
                  Provider {result.provider}
                  {result.mode ? ` · ${result.mode} mode` : ""}. Cached{" "}
                  {new Date(result.verifiedAt).toLocaleString()}.
                </span>
              </p>
            </>
          ) : (
            <p className="py-6 text-center text-sm text-slate-500">
              No verification result yet. Close and try again.
            </p>
          )}
        </div>

        <DialogFooter className="border-t border-slate-200 bg-slate-50 px-6 py-3">
          <Button
            variant="outline"
            onClick={onClose}
            disabled={isVerifying}
            className="border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
          >
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

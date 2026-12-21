"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";

import {
  getSenderHealth,
  listSendingAccounts,
  type SenderHealthIssue,
  type SenderHealthResponse,
  type SendingAccount,
} from "@/utils/api/emailClient";

type CheckRow = {
  ok: boolean;
  warn: boolean;
  label: string;
};

function issueResult(issues: SenderHealthIssue[], key: string) {
  return issues.find((issue) => issue.checkKey === key)?.result;
}

function rowFromResult(label: string, result?: string): CheckRow {
  if (result === "pass") return { ok: true, warn: false, label };
  if (!result || result === "unavailable" || result === "pending") {
    return { ok: false, warn: true, label: `${label} not confirmed yet` };
  }
  return { ok: false, warn: true, label: `${label} needs attention` };
}

export function HealthCheckStep() {
  const [accounts, setAccounts] = useState<SendingAccount[]>([]);
  const [health, setHealth] = useState<SenderHealthResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    Promise.all([
      listSendingAccounts().catch(() => []),
      getSenderHealth().catch(() => null),
    ]).then(([sendingAccounts, healthData]) => {
      if (!active) return;
      setAccounts(sendingAccounts);
      setHealth(healthData);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  const rows = useMemo(() => {
    const domain = health?.domains[0];
    const account = domain?.accounts[0];
    const domainIssues = domain?.issues || [];
    const accountIssues = account?.issues || [];
    const connected = accounts.length > 0;
    const reply = issueResult(accountIssues, "reply_monitor") || issueResult(accountIssues, "imap_monitor");
    const dnsRows = domain?.providerOwned
      ? [
          {
            ok: true,
            warn: false,
            label: "Provider mailbox · SPF, DKIM, and DMARC stay with the email host",
          },
        ]
      : [
          rowFromResult("SPF record found", issueResult(domainIssues, "spf")),
          rowFromResult("DKIM verification", issueResult(domainIssues, "dkim")),
          rowFromResult("DMARC record found", issueResult(domainIssues, "dmarc")),
        ];
    return [
      {
        ok: connected,
        warn: !connected,
        label: connected
          ? `Sending connection established · ${accounts[0].email}`
          : "Connect a sending mailbox to continue toward launch",
      },
      rowFromResult("Incoming email connection established", reply),
      ...dnsRows,
    ] as CheckRow[];
  }, [accounts, health]);

  const hasWarning = rows.some((row) => !row.ok);
  const recommendationHref = accounts[0]
    ? `/email/sending-accounts/${accounts[0].id}/settings`
    : "/email/sending-accounts";

  if (loading) {
    return <p className="text-sm text-slate-500">Checking mailbox, DNS, and reply monitoring…</p>;
  }

  return (
    <div className="space-y-4">
      <ul className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
        {rows.map((row) => (
          <li
            key={row.label}
            className={row.ok ? "text-emerald-700" : "text-amber-800"}
          >
            {row.ok ? "✓" : "!"} {row.label}
          </li>
        ))}
      </ul>
      {hasWarning ? (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Your mailbox has a configuration warning. You can still prepare a draft.
          Critical sending failures will block launch until they are fixed.
        </p>
      ) : (
        <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          Sending setup looks ready. You can continue to campaign setup.
        </p>
      )}
      <Link
        href={recommendationHref}
        className="inline-flex text-sm font-medium text-blue-700 hover:text-blue-800"
      >
        View recommendation
      </Link>
    </div>
  );
}

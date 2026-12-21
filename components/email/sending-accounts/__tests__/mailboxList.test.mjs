import assert from "node:assert/strict";
import { test } from "node:test";
import { buildMailboxRows } from "../mailboxHealth.ts";
import {
  filterMailboxRows, paginateRows, pauseBlockReason, resumeBlockReason,
  sortMailboxRows, summaryCounts,
} from "../mailboxList.ts";
import { summarizeBulk, uniqueDomains } from "../bulkAccountActions.ts";

function account(id, overrides = {}) {
  return {
    id: String(id),
    email: `user${id}@agency.com`,
    provider: "zoho",
    verificationStatus: "verified",
    sendsToday: id % 30,
    status: "active",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    campaignDailyLimit: 30,
    ...overrides,
  };
}

function healthIndex(accounts, statusFor) {
  const index = new Map();
  for (const item of accounts) {
    const status = statusFor(item);
    index.set(String(item.id), {
      mailbox: {
        senderId: String(item.id),
        infrastructureStatus: status,
        operationalState: item.status === "paused" ? "manually_paused" : "active",
        issues: status === "healthy" ? [] : [{ checkKey: "spf", result: "fail", severity: status === "critical" ? "critical" : "recommended", title: "SPF missing", chipLabel: "SPF missing", showsCard: true, fresh: true, code: "D5" }],
        sendsToday: item.sendsToday,
        stale: false,
      },
      domain: {
        domain: item.email.split("@")[1],
        infrastructureStatus: status,
        providerOwned: false,
        issues: [],
        stale: false,
      },
    });
  }
  return index;
}

function dataset(count) {
  return Array.from({ length: count }, (_, index) => account(index + 1, {
    email: `user${index + 1}@${index % 2 ? "agency.com" : "agency.xyz"}`,
    provider: index % 3 === 0 ? "gmail" : index % 3 === 1 ? "zoho" : "smtp",
    status: index % 11 === 0 ? "paused" : "active",
  }));
}

for (const size of [7, 50, 100]) {
  test(`filters, sorts and paginates a ${size}-account dataset`, () => {
    const accounts = dataset(size);
    const rows = buildMailboxRows(accounts, healthIndex(accounts, (item) => Number(item.id) % 5 === 0 ? "critical" : Number(item.id) % 3 === 0 ? "unknown" : "healthy"));
    const counts = summaryCounts(rows);
    assert.equal(counts.all, size);
    const filtered = filterMailboxRows(rows, { search: "agency.xyz", provider: "all", health: "all", status: "all", domain: "all" });
    assert.ok(filtered.every((row) => row.domain === "agency.xyz"));
    const sorted = sortMailboxRows(filtered, "email", "asc");
    assert.equal(sorted[0].account.email <= sorted[sorted.length - 1].account.email, true);
    const page = paginateRows(sorted, 1, 25);
    assert.ok(page.rows.length <= 25);
    assert.equal(page.end, Math.min(25, sorted.length));
  });
}

test("page select-all only covers the current page", () => {
  const accounts = dataset(50);
  const rows = sortMailboxRows(buildMailboxRows(accounts, healthIndex(accounts, () => "healthy")), "email", "asc");
  const page = paginateRows(rows, 2, 25);
  assert.equal(page.rows.length, 25);
  assert.equal(page.start, 25);
  assert.notEqual(page.rows[0].account.id, rows[0].account.id);
});

test("resume is blocked for safety pauses and allowed for manual pauses", () => {
  const paused = account(1, { status: "paused" });
  assert.equal(resumeBlockReason(paused, { mailbox: { operationalState: "manually_paused" } }, true), null);
  assert.match(resumeBlockReason(paused, { mailbox: { operationalState: "safety_paused" } }, true), /Safety pause/);
  assert.equal(pauseBlockReason(account(2)), null);
  assert.equal(pauseBlockReason(paused), "Already paused");
});

test("bulk summary does not report full success when some accounts fail", () => {
  const result = summarizeBulk("Pause sending", [
    { id: "1", email: "a@agency.com", outcome: "success" },
    { id: "2", email: "b@agency.com", outcome: "skipped", reason: "Already paused" },
    { id: "3", email: "c@agency.com", outcome: "failed", reason: "Update failed" },
  ]);
  assert.deepEqual({ success: result.success, skipped: result.skipped, failed: result.failed }, { success: 1, skipped: 1, failed: 1 });
  assert.deepEqual(uniqueDomains(["a@one.com", "b@one.com", "c@two.com"]), ["one.com", "two.com"]);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checkStatus, getMailboxIssues, getMailboxStatus, indexMailboxHealth,
} from "../mailboxHealth.ts";

function issue(overrides = {}) {
  return {
    checkKey: "spf", result: "pass", severity: "healthy", fresh: true,
    showsCard: false, listingDetail: null, code: null, ...overrides,
  };
}
function resource(overrides = {}) {
  return { infrastructureStatus: "healthy", issues: [], ...overrides };
}
function health(mailbox = {}, domain = {}) {
  return { mailbox: resource(mailbox), domain: resource(domain) };
}

test("a domain warning affects the mailbox, even when its account checks pass", () => {
  assert.equal(getMailboxStatus(health({}, { infrastructureStatus: "warning" })), "warning");
});
test("a critical account with a healthy domain remains critical", () => {
  assert.equal(getMailboxStatus(health({ infrastructureStatus: "critical" })), "critical");
});
test("manual pause does not make otherwise healthy infrastructure unhealthy", () => {
  assert.equal(getMailboxStatus(health({ operationalState: "manually_paused" })), "healthy");
});
test("missing or stale evidence is not displayed as healthy", () => {
  assert.equal(getMailboxStatus(undefined), "unknown");
  assert.equal(getMailboxStatus(health({ stale: true })), "unknown");
  assert.equal(checkStatus(issue({ fresh: false })).label, "Stale");
});
test("provider-owned DNS is not a failed required check", () => {
  assert.equal(getMailboxStatus(health({}, { providerOwned: true, infrastructureStatus: "unknown" })), "healthy");
});
test("unsupported checks are not actionable warnings", () => {
  const unsupported = issue({ checkKey: "smtp_security", result: "unavailable", code: "P1", severity: "pending" });
  assert.equal(getMailboxIssues(health({ issues: [unsupported] })).length, 0);
  assert.equal(checkStatus(unsupported).label, "Not applicable");
});
test("unknown DKIM selector and unavailable reply monitoring are reviewable", () => {
  const dkim = issue({ checkKey: "dkim", result: "pending", listingDetail: "selector_unknown" });
  const replies = issue({ checkKey: "reply_monitor", result: "unavailable", severity: "pending" });
  const h = health({ issues: [replies] }, { issues: [dkim] });
  assert.equal(getMailboxIssues(h).length, 2);
  assert.equal(checkStatus(dkim).label, "Not verified");
  assert.equal(getMailboxStatus(h), "unknown");
});
test("live API unknown and legacy healthy are not collapsed", () => {
  assert.equal(getMailboxStatus({ mailbox: { status: "healthy", issues: [] }, domain: resource() }), "unknown");
});
test("indexing matches sender ID, not an email or another mailbox", () => {
  const domain = { domain: "example.test", accounts: [{ senderId: "1" }, { senderId: "2" }] };
  const index = indexMailboxHealth({ domains: [domain] });
  assert.equal(index.get("2").mailbox.senderId, "2");
  assert.equal(index.get("3"), undefined);
});

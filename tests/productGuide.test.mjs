import test from "node:test";
import assert from "node:assert/strict";
import { buildGuide, lessonAt } from "../components/guide/model.ts";

const setup = (goal, progress = {}, editor = true, admin = true) =>
  buildGuide(
    {
      profile: { goal, services: ["SEO"], markets: ["United Kingdom"] },
      saved: {},
      ...progress,
    },
    "Priya",
    editor,
    admin,
  );

test("agency welcome and suggested campaign use saved setup", () => {
  const g = setup("agency");
  assert.equal(g.tour.length, 7);
  assert.match(g.tour[0][0], /Priya/);
  assert.match(g.tour[0][1], /the United Kingdom/);
  assert.equal(g.suggestion, "SEO · United Kingdom");
});
test("monitoring users don't need leads or campaigns", () => {
  const g = setup("monitor", { mailbox: true });
  assert.equal(g.tasks.length, 2);
  assert.ok(g.tasks.every((t) => t[3] === "/email/sending-accounts"));
  assert.ok(
    g.tour.every((t) => !["campaigns", "leads", "inbox"].includes(t[2])),
  );
});
test("recruitment and client outreach have dedicated guidance", () => {
  assert.match(setup("recruitment").tour[0][1], /candidates/);
  assert.ok(setup("clients").tour.some((t) => t[2] === "workspaces"));
  assert.ok(
    !setup("clients", {}, true, false).tour.some((t) => t[2] === "workspaces"),
  );
});
test("viewers receive no editing tasks", () => {
  assert.equal(setup("agency", {}, false, false).tasks.length, 0);
});
test("actions follow workspace progress, including the current draft", () => {
  const next = (progress) =>
    setup("agency", progress).tasks.find((t) => !t[0])?.[3];
  assert.equal(next({}), "/email/sending-accounts");
  assert.equal(next({ mailbox: true }), "/email/leads");
  const ready = { mailbox: true, leads: true };
  assert.equal(next(ready), "/email/campaigns");
  assert.equal(
    next({ ...ready, campaign: true, draft: "23" }),
    "/email/campaigns/23",
  );
  assert.equal(next({ ...ready, campaign: true, launched: true }), undefined);
  assert.equal(lessonAt("/email/campaigns/23"), "editor");
  assert.equal(lessonAt("/email/campaigns/builder"), undefined);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { rank, sample, draft } from "./data";
test("points match their breakdown and never exceed 100", () => {
  const p = {
    ...sample,
    Education: "  iIT Roorkee  ",
    Companies: "Groww; RAZORPAY",
    Interests: "Fintech, Payments, APIs, Banking, Investing",
  };
  const rows = rank(p);
  assert.equal(rows[0].score, 100);
  for (const f of rows) {
    assert.equal(f.score, f.schoolPoints + f.companyPoints + f.topicPoints);
    assert.ok(f.score >= 0 && f.score <= 100);
  }
});
test("each founder has a distinct draft using the supplied profile", () => {
  const p = {
    ...sample,
    Name: "Riya",
    Project: "I built a budgeting app.",
    Goal: "a product role.",
  };
  const rows = rank(p);
  const bodies = rows.map((f) => draft(p, f).body);
  assert.equal(new Set(bodies).size, rows.length);
  for (const body of bodies) {
    assert.ok(body.includes(p.Project));
    assert.ok(body.endsWith(p.Name));
    assert.ok(body.includes("a product role. Would"));
  }
});
test("employer match is exact and can personalize a draft", () => {
  const p = { ...sample, Education: "", Companies: "Groww, Razorpay Labs" };
  const rows = rank(p);
  assert.equal(rows.find((f) => f.company === "Razorpay")!.companyPoints, 0);
  assert.match(
    draft(
      p,
      rows.find((f) => f.company === "Groww")!,
    ).body,
    /previously worked at Groww/,
  );
});
test("sample score counts overlapping tags once", () =>
  assert.equal(
    rank({ ...sample, Skills: "APIs, APIs, Payments" })[0].score,
    45,
  ));
test("education and retail change the ranking", () => {
  const p = {
    ...sample,
    Education: "IIT Delhi",
    Interests: "Retail, Commerce",
    Skills: "",
  };
  const f = rank(p)[0];
  assert.equal(f.company, "Meesho");
  assert.match(draft(p, f).body, /IIT Delhi/);
});
test("no invented overlap", () => {
  const p = { ...sample, Education: "", Skills: "", Interests: "" };
  for (const f of rank(p)) {
    assert.equal(f.score, 0);
    assert.doesNotMatch(draft(p, f).body, /both/);
  }
});

import { contact } from "./directory";
import { extract } from "./resume";
import { people, rewrite } from "./data";
test("directory has unique founder keys and published addresses are distinguished", () => {
  assert.equal(people.length, 33);
  assert.equal(new Set(people.map((f) => f.domain)).size, 30);
  assert.equal(new Set(people.map((f) => f.name)).size, 33);
  assert.equal(people.filter((f) => contact(f).published).length, 5);
  for (const f of people)
    assert.ok(contact(f).address.endsWith("@" + f.domain));
});
test("PDF field extraction avoids substring skills and clears sample data", () => {
  const p = extract(
    "Dev Sharma\nEducation: IIT Delhi\nI maintain JavaScript tools.\nInterests: Commerce",
  );
  assert.equal(p.Name, "Dev Sharma");
  assert.equal(p.Education, "IIT Delhi");
  assert.equal(p.Skills, "JavaScript");
  assert.equal(p.Project, "");
});
test("short formal template preserves goal and omits project", () => {
  const f = rank(sample)[0];
  const msg = rewrite(sample, f, "Formal", true, false);
  assert.ok(msg.body.startsWith("Dear " + f.name));
  assert.ok(msg.body.includes(sample.Goal));
  assert.ok(!msg.body.includes(sample.Project));
});

import {
  hashPassword,
  verifyPassword,
  parseCookies,
  validateEmail,
  validatePassword,
  validateDisplayName,
} from "./auth";
import { RelayStore } from "./db";
import { coachFallback } from "./intelligence";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("password hashing uses scrypt salts and verifies accurately", async () => {
  const h1 = await hashPassword("correct-horse-battery");
  const h2 = await hashPassword("correct-horse-battery");
  assert.notEqual(h1, h2);
  assert.equal(await verifyPassword("correct-horse-battery", h1), true);
  assert.equal(await verifyPassword("wrong-password", h1), false);
  assert.equal(await verifyPassword("anything", "malformed"), false);
});

test("auth validators enforce format and bounds", () => {
  assert.equal(validateEmail("  User@Example.COM "), "user@example.com");
  assert.equal(validateEmail("not-an-email"), null);
  assert.equal(validatePassword("short"), null);
  assert.equal(validatePassword("validpass123"), "validpass123");
  assert.equal(validateDisplayName("Shwetang\r\nBcc"), null);
  assert.equal(validateDisplayName("  Shwetang Yadav "), "Shwetang Yadav");
  assert.deepEqual(parseCookies("a=1; relay_session=abc%20123"), {
    a: "1",
    relay_session: "abc 123",
  });
});

test("store isolates workspaces and prevents duplicate job inbox delivery", async () => {
  const dir = await mkdtemp(join(tmpdir(), "relay-unit-"));
  const store = new RelayStore();
  try {
    await store.init({ dbName: "test", folder: dir });
    const w1 = await store.getOrCreateWorkspace("demo_a", true);
    const w2 = await store.getOrCreateWorkspace("demo_b", true);
    w1.profile.Name = "Alice";
    await store.saveWorkspace(w1);
    const w2After = await store.getOrCreateWorkspace("demo_b", true);
    assert.equal(w2After.profile.Name, sample.Name);
    assert.notEqual(w2After.profile.Name, "Alice");

    const now = new Date();
    const job = {
      jobId: "job-unique-1",
      ownerId: "demo_a",
      founderName: "Vidit Aatrey",
      kind: "scheduled" as const,
      subject: "Hi",
      body: "Body",
      scheduledAt: new Date(now.getTime() - 1000),
      status: "pending" as const,
      attempts: 0,
      maxAttempts: 3,
      createdAt: now,
      updatedAt: now,
    };
    await store.upsertJob(job);
    const claimed1 = await store.claimNextDueJob();
    const claimed2 = await store.claimNextDueJob();
    assert.equal(claimed1?.jobId, "job-unique-1");
    assert.equal(claimed2, null);

    const firstInsert = await store.recordInboxMessage({
      id: "m1",
      ownerId: "demo_a",
      jobId: "job-unique-1",
      founderName: "Vidit Aatrey",
      company: "Meesho",
      to: "inbox@relay.test",
      from: "me@relay.test",
      subject: "Hi",
      body: "Body",
      mime: "MIME",
      kind: "scheduled",
      sentAt: now.toISOString(),
    });
    const dupInsert = await store.recordInboxMessage({
      id: "m2",
      ownerId: "demo_a",
      jobId: "job-unique-1",
      founderName: "Vidit Aatrey",
      company: "Meesho",
      to: "inbox@relay.test",
      from: "me@relay.test",
      subject: "Hi",
      body: "Body",
      mime: "MIME",
      kind: "scheduled",
      sentAt: now.toISOString(),
    });
    assert.equal(firstInsert, true);
    assert.equal(dupInsert, false);
    assert.match(coachFallback("Suggest three subject lines", sample), /Template/);
  } finally {
    await store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

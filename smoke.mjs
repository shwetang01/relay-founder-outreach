import { chromium } from "playwright-core";
import { fork } from "node:child_process";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { MongoClient } from "mongodb";

const proc = fork("server.ts", ["--production", "--smoke"], {
  execArgv: ["--import", "tsx"],
});
let browser;
try {
  const [{ url, folder }] = await Promise.race([
    once(proc, "message"),
    once(proc, "exit").then(() => {
      throw Error("QA server stopped");
    }),
  ]);

  // Verify unauthenticated protection first
  assert.equal((await fetch(url + "/api/state")).status, 401);
  const demoRes = await fetch(url + "/api/auth/demo", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal(demoRes.status, 201);
  const apiCookie = demoRes.headers.get("set-cookie").split(";")[0];

  const state = async (cookie = apiCookie) =>
    (await fetch(url + "/api/state", { headers: { Cookie: cookie } })).json();
  const post = async (action, data, code, headers = {}, cookie = apiCookie) => {
    const r = await fetch(url + "/api/" + action, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookie,
        ...headers,
      },
      body: JSON.stringify(data),
    });
    assert.equal(r.status, code, action + " unexpected status " + r.status);
  };

  const { profile, mail } = await state();
  assert.deepEqual(mail, {});
  const msg = { name: "Ishan Bansal", subject: "Test", body: "Hello" };
  for (const invalid of [
    {},
    { ...profile, Name: "  " },
    { ...profile, Goal: 3 },
    { ...profile, Project: "x".repeat(351) },
  ])
    await post("profile", { profile: invalid }, 400);
  for (const invalid of [
    { name: "missing" },
    { body: " " },
    { subject: "a\r\nBcc: x" },
    { subject: "s".repeat(201) },
    { body: "x".repeat(5001) },
  ])
    await post("send", { ...msg, ...invalid }, 400);
  await post("draft", msg, 403, { Origin: "https://example.test" });
  await post("draft", msg, 403, { "Content-Type": "text/plain" });
  await post("status", { ...msg, status: "Closed" }, 400);
  assert.deepEqual((await state()).mail, {});
  console.log("PASS validation, origin, invalid transitions");

  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "msedge",
    headless: true,
  });
  const ctx = await browser.newContext({
    viewport: { width: 1366, height: 900 },
  });
  const p = await ctx.newPage();
  p.setDefaultTimeout(7000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  const text = (t) => p.getByText(t, { exact: true }).first();
  const click = (t) => text(t).click();
  const rows = p.locator("button.row");
  const nav = (i) => p.locator("nav button").nth(i).click();
  const close = () =>
    p.getByRole("button", { name: "Close", exact: true }).click();
  const snap = async (label) =>
    p.screenshot({ path: ".local/" + label + ".png", fullPage: true });
  const resize = async (width) => {
    await p.setViewportSize({ width, height: 812 });
    assert.ok(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      "overflow at " + width,
    );
  };

  await p.route("**/api/auth/me", (route) => route.fulfill({ status: 503 }), {
    times: 1,
  });
  await p.goto(url);
  await text("Try Demo").waitFor({ timeout: 15000 });
  await snap("landing");

  // Second browser context isolation check
  const ctx2 = await browser.newContext({
    viewport: { width: 1366, height: 900 },
  });
  const p2 = await ctx2.newPage();
  await p2.goto(url);
  await p2.getByText("Try Demo", { exact: true }).first().click();
  await p2.locator("button.row").first().waitFor();

  // First context starts on Build my profile
  await click("Build my profile");
  const cv = await browser.newPage();
  await cv.setContent(
    "<p>Dev Sharma</p><p>Education: IIT Bombay</p><p>Skills: React, TypeScript</p><p>Project: I made a dashboard.</p><p>Goal: an internship</p>",
  );
  const pdf = await cv.pdf();
  await cv.close();
  await p.locator("input[type=file]").setInputFiles({
    name: "cv.pdf",
    mimeType: "application/pdf",
    buffer: pdf,
  });
  await p.getByText(/Review extracted/).waitFor({ timeout: 15000 });
  assert.equal(await p.locator("[name=Name]").inputValue(), "Dev Sharma");
  assert.equal(await p.locator("[name=Education]").inputValue(), "IIT Bombay");
  p.once("dialog", (d) => d.accept());
  await nav(0);
  await rows.first().waitFor();
  assert.equal(await rows.count(), 33);
  await rows.first().click();
  await click("Save to shortlist");
  await text("Remove from shortlist").waitFor();
  await close();
  await click("Shortlist");
  assert.equal(await rows.count(), 1);
  await click("Shortlist");
  await nav(3);
  await click("Published only");
  assert.equal(await p.locator(".contact").count(), 5);
  const dns = p.waitForResponse((r) => r.url().endsWith("/api/domains"), {
    timeout: 65000,
  });
  await click("Check domains");
  const domains = await (await dns).json();
  assert.equal(Object.keys(domains).length, 30);
  console.log(
    "MX records",
    Object.values(domains).filter((x) => x.result === "MX found").length,
  );
  await snap("contacts");
  await nav(0);
  await snap("desktop");
  await p.keyboard.press("Control+k");
  const studio = p.locator(".studio");
  await studio.getByText("+ Track").first().click();
  for (const tab of [
    "Pipeline",
    "Compare",
    "Calendar",
    "Costs",
    "CSV",
    "Coach",
  ])
    await studio.getByText(tab, { exact: true }).click();
  await studio.getByText("Dark mode", { exact: true }).click();
  await studio.getByText("Light mode", { exact: true }).click();
  await studio.getByText("Close", { exact: true }).click();

  for (const width of [320, 375, 390, 430, 680, 681, 768, 900, 901, 1024, 1366, 1920]) {
    await resize(width);
    if (width === 375) {
      assert.match(await rows.first().innerText(), /Razorpay/);
      await snap("mobile");
    }
  }
  await nav(1);
  await click("Discover founders");
  await p.getByLabel("city", { exact: true }).selectOption("Mumbai");
  assert.equal(await rows.count(), 2);
  await p.getByLabel("city", { exact: true }).selectOption("");
  await p.getByLabel("stage", { exact: true }).selectOption("Public");
  assert.equal(await rows.count(), 4);
  await p.getByLabel("stage", { exact: true }).selectOption("");
  await p.getByLabel("sector", { exact: true }).selectOption("Commerce");
  assert.equal(await rows.count(), 4);
  await p.getByLabel("sector", { exact: true }).selectOption("Fintech");
  assert.equal(await rows.count(), 13);
  const search = p.getByRole("searchbox");
  await search.fill("   grOWw ");
  assert.equal(await rows.count(), 2);
  await search.fill("missing");
  await click("Reset filters");
  assert.equal(await rows.count(), 33);
  for (let i = 0; i < 33; i++) {
    const row = rows.nth(i);
    await row.focus();
    await p.keyboard.press("Enter");
    const dialog = p.getByRole("dialog");
    await dialog.waitFor();
    assert.match(
      await dialog
        .getByRole("link", { name: "YC company profile" })
        .getAttribute("href"),
      /^https:\/\/www.ycombinator.com\/companies\//,
    );
    await p.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    await p.waitForFunction(() => document.activeElement.matches("button.row"));
  }
  console.log(
    "PASS recovery, viewports, filters, all founder dialogs, keyboard",
  );
  await nav(2);
  await resize(375);
  await snap("profile");
  await resize(1280);
  await click("Start fresh");
  await click("Save and find founders");
  assert.ok((await p.locator("input:invalid").count()) >= 3);
  p.once("dialog", (d) => d.accept());
  await click("Restore saved profile");
  await p.locator("[name=Education]").fill(" IIT Delhi ");
  await p.locator("[name=Interests]").fill("Retail, Commerce, Marketplaces");
  await click("Save and find founders");
  await rows.first().waitFor();
  assert.match(await rows.first().innerText(), /Vidit Aatrey/);

  // Verify second session is still isolated with Shwetang Yadav
  await p2.locator("nav button").nth(2).click();
  assert.equal(
    await p2.locator("[name=Name]").inputValue(),
    "Shwetang Yadav",
  );
  await ctx2.close();

  await rows.first().click();
  await snap("founder");
  await click("Write email");
  const body = p.locator("textarea[name=body]");
  assert.match(await body.inputValue(), /IIT Delhi/);
  await p.getByLabel("Tone").selectOption("Formal");
  await p.getByLabel("Length").selectOption("Short");
  const generation = p.waitForResponse(
    (r) => r.url().endsWith("/api/generate"),
    { timeout: 95000 },
  );
  await p.getByRole("button", { name: /Regenerate/ }).click();
  const generated = await (await generation).json();
  console.log("Local AI used:", generated.usedAI);
  await p.waitForFunction(() =>
    document
      .querySelector("textarea[name=body]")
      ?.value.startsWith("Dear Vidit"),
  );
  await click("Preview");
  await click("Close preview");
  await body.fill("  ");
  await click("Save draft");
  await text("Enter both a subject and a message.").waitFor();
  await body.fill("Local smoke test");
  p.once("dialog", (d) => d.dismiss());
  await p.keyboard.press("Escape");
  assert.equal(await body.inputValue(), "Local smoke test");
  await p.route("**/api/draft", (route) => route.fulfill({ status: 500 }), {
    times: 1,
  });
  await click("Save draft");
  await p.getByRole("alert").waitFor();
  assert.equal(await body.inputValue(), "Local smoke test");
  await click("Save draft");
  await rows.filter({ hasText: "Draft" }).click();
  assert.equal(await body.inputValue(), "Local smoke test");
  const name = "Vidit Aatrey";
  await close();
  await nav(2);
  await p.locator("[name=Project]").fill("A different project.");
  await click("Save and find founders");
  await p.locator(".discover").waitFor();
  await nav(1);
  await rows.filter({ hasText: "Draft" }).click();
  assert.equal(await body.inputValue(), "Local smoke test");
  await resize(375);
  await snap("compose");
  await click("Send test");
  await rows.filter({ hasText: "Test sent" }).click();
  assert.ok(await body.evaluate((el) => el.readOnly));
  const mime = await readFile(folder + "/" + name + ".eml", "utf8");
  assert.match(mime, /To: inbox@relay.test/);
  assert.match(mime, /Local smoke test/);

  // Verify simulated inbox shows delivered message
  const reminder = p.waitForResponse((r) => r.url().endsWith("/api/reminder"));
  await p.locator("input[type=date]").fill("2027-03-20");
  assert.equal((await reminder).status(), 200);
  for (const value of ["Follow up", "Closed", "Test sent", "Replied"]) {
    const saved = p.waitForResponse((r) => r.url().endsWith("/api/status"));
    await p.locator("dialog[open] select").selectOption(value);
    assert.equal((await saved).status(), 200);
  }
  await close();
  await p.reload();
  await nav(1);
  await rows.filter({ hasText: "Replied" }).waitFor();
  await p.getByText(/Simulated Inbox/).click();
  await p.locator(".inboxBox").getByText(/Vidit Aatrey/).waitFor();
  await snap("outreach");
  await p.locator(".statusFilter select").selectOption("Closed");
  assert.equal(await rows.count(), 0);
  await click("Reset filters");
  assert.equal(await rows.count(), 1);
  assert.deepEqual(errors, []);
  console.log(
    "PASS profile, isolation, validation, draft recovery, simulated inbox, local MIME, all statuses, mobile tracking",
  );

  // Verify browser context persisted workspace to storage
  const browserCookies = await ctx.cookies();
  const browserCookieHeader = browserCookies
    .map((c) => `${c.name}=${c.value}`)
    .join("; ");
  const browserState = await state(browserCookieHeader);
  if (process.env.RELAY_TEST_URI) {
    const db = await new MongoClient(process.env.RELAY_TEST_URI).connect();
    try {
      const persisted = await db
        .db("relay_" + folder.split("/").pop())
        .collection("workspaces")
        .findOne({ ownerId: browserState.session.ownerId });
      assert.deepEqual(persisted.mail, browserState.mail);
      assert.deepEqual(persisted.profile, browserState.profile);
    } finally {
      await db.close();
    }
  } else {
    const storeJson = JSON.parse(
      await readFile(folder + "/store.json", "utf8"),
    );
    const persisted = storeJson.workspaces.find(
      (w) => w.ownerId === browserState.session.ownerId,
    );
    assert.deepEqual(persisted.mail, browserState.mail);
    assert.deepEqual(persisted.profile, browserState.profile);
  }
  console.log("PASS storage", process.env.RELAY_TEST_URI ? "MongoDB" : "JSON");
} finally {
  await browser?.close();
  proc.kill();
}

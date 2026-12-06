import { fork } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

function cookieFrom(res) {
  const raw = res.headers.get("set-cookie");
  assert.ok(raw, "Expected Set-Cookie header");
  assert.match(raw, /HttpOnly/i);
  assert.match(raw, /SameSite=Lax/i);
  return raw.split(";")[0];
}

const proc = fork("server.ts", ["--production", "--smoke"], {
  execArgv: ["--import", "tsx"],
});

try {
  const [{ url, folder }] = await Promise.race([
    once(proc, "message"),
    once(proc, "exit").then(() => {
      throw Error("Integration server exited unexpectedly");
    }),
  ]);

  // 1. Health & public endpoints
  const health = await fetch(url + "/api/health");
  assert.equal(health.status, 200);
  const healthJson = await health.json();
  assert.equal(healthJson.ok, true);
  assert.equal(healthJson.foundersCount, 33);

  const authMeAnon = await (await fetch(url + "/api/auth/me")).json();
  assert.equal(authMeAnon.authenticated, false);

  // 2. Unauthenticated protection
  assert.equal((await fetch(url + "/api/state")).status, 401);
  assert.equal(
    (
      await fetch(url + "/api/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Vidit Aatrey",
          subject: "Hi",
          body: "Body",
        }),
      })
    ).status,
    401,
  );

  // 3. Demo isolation across two visitors
  const demo1Res = await fetch(url + "/api/auth/demo", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal(demo1Res.status, 201);
  const cookie1 = cookieFrom(demo1Res);

  const demo2Res = await fetch(url + "/api/auth/demo", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal(demo2Res.status, 201);
  const cookie2 = cookieFrom(demo2Res);

  const s1 = await (
    await fetch(url + "/api/state", { headers: { Cookie: cookie1 } })
  ).json();
  assert.equal(s1.session.isDemo, true);
  assert.equal(s1.profile.Name, "Shwetang Yadav");

  // Mutate demo1 workspace
  const editRes = await fetch(url + "/api/profile", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie1 },
    body: JSON.stringify({
      profile: { ...s1.profile, Name: "Visitor One" },
    }),
  });
  assert.equal(editRes.status, 200);

  const sendRes = await fetch(url + "/api/send", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie1 },
    body: JSON.stringify({
      name: "Vidit Aatrey",
      subject: "Demo 1 test",
      body: "Isolated message",
    }),
  });
  assert.equal(sendRes.status, 200);

  // Verify demo2 is completely untouched
  const s2 = await (
    await fetch(url + "/api/state", { headers: { Cookie: cookie2 } })
  ).json();
  assert.equal(s2.profile.Name, "Shwetang Yadav");
  assert.deepEqual(s2.mail, {});
  assert.equal(s2.inbox.length, 0);

  // 4. Registration, login, logout & security checks
  const regRes = await fetch(url + "/api/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "Test User",
      email: "evaluator@relay.test",
      password: "securepassword123",
    }),
  });
  assert.equal(regRes.status, 201);
  const userCookie = cookieFrom(regRes);

  // Duplicate email fails with 409
  const dupRes = await fetch(url + "/api/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "Test User",
      email: "evaluator@relay.test",
      password: "securepassword123",
    }),
  });
  assert.equal(dupRes.status, 409);

  // Origin & content-type enforcement
  assert.equal(
    (
      await fetch(url + "/api/draft", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: userCookie,
          Origin: "https://evil.example",
        },
        body: JSON.stringify({
          name: "Ishan Bansal",
          subject: "Test",
          body: "Hello",
        }),
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await fetch(url + "/api/draft", {
        method: "POST",
        headers: { "Content-Type": "text/plain", Cookie: userCookie },
        body: "plain",
      })
    ).status,
    403,
  );

  // Public self-email is blocked (403)
  assert.equal(
    (
      await fetch(url + "/api/self", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: userCookie },
        body: JSON.stringify({ subject: "Test", body: "Hello" }),
      })
    ).status,
    403,
  );

  // 5. Scheduling + simulated inbox + local MIME check
  const schedRes = await fetch(url + "/api/schedule", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: userCookie },
    body: JSON.stringify({
      name: "Harshil Mathur",
      subject: "Scheduled integration test",
      body: "Delivered via DB-backed scheduler",
      scheduled: new Date(Date.now() + 1200).toISOString(),
    }),
  });
  assert.equal(schedRes.status, 200);
  await new Promise((r) => setTimeout(r, 2500));

  const userState = await (
    await fetch(url + "/api/state", { headers: { Cookie: userCookie } })
  ).json();
  assert.equal(userState.mail["Harshil Mathur"].status, "Test sent");
  assert.equal(userState.inbox.length, 1);
  assert.match(
    await readFile(folder + "/Harshil Mathur.eml", "utf8"),
    /Delivered via DB-backed scheduler/,
  );

  // 6. Logout invalidates session
  await fetch(url + "/api/auth/logout", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: userCookie },
    body: "{}",
  });
  assert.equal(
    (await fetch(url + "/api/state", { headers: { Cookie: userCookie } }))
      .status,
    401,
  );

  // Re-login restores persisted user workspace
  const loginRes = await fetch(url + "/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: "evaluator@relay.test",
      password: "securepassword123",
    }),
  });
  assert.equal(loginRes.status, 200);
  const reLoginCookie = cookieFrom(loginRes);
  const restored = await (
    await fetch(url + "/api/state", { headers: { Cookie: reLoginCookie } })
  ).json();
  assert.equal(restored.mail["Harshil Mathur"].status, "Test sent");

  console.log("PASS integration: auth, demo isolation, security, scheduler, inbox");
} finally {
  proc.kill();
}

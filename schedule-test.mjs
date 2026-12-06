import { fork } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const child = fork("server.ts", ["--production", "--smoke"], {
  execArgv: ["--import", "tsx"],
});
try {
  const [{ url, folder }] = await once(child, "message");
  const demo = await fetch(url + "/api/auth/demo", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal(demo.status, 201);
  const cookie = demo.headers.get("set-cookie").split(";")[0];

  const name = "Vidit Aatrey";
  async function post(action, ms, code = 200) {
    const r = await fetch(url + "/api/" + action, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        name,
        subject: "Testing",
        body: "Scheduled test",
        scheduled: new Date(Date.now() + ms).toISOString(),
      }),
    });
    assert.equal(r.status, code);
    if (r.ok) return (await r.json()).mail[name].status;
  }
  await post("schedule", -1000, 400);
  assert.equal(await post("schedule", 60000), "Scheduled");
  assert.equal(await post("cancel", 0), "Draft");
  await post("schedule", 60000);
  await post("schedule", 1500);
  await new Promise((r) => setTimeout(r, 3500));
  const after = await (
    await fetch(url + "/api/state", { headers: { Cookie: cookie } })
  ).json();
  assert.equal(after.mail[name].status, "Test sent");
  assert.equal(after.inbox.length, 1);
  assert.match(
    await readFile(folder + "/" + name + ".eml", "utf8"),
    /Scheduled test/,
  );
  console.log("Scheduling passed");
} finally {
  child.kill();
}

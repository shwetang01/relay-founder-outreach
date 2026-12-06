import { useEffect, useState, type RefObject } from "react";
import {
  Send,
  ArrowRight,
  FileText,
  Users,
  ShieldCheck,
  Calendar,
  Upload,
  Sparkles,
  Eye,
  Bookmark,
  Cpu,
  Inbox,
  LogIn,
  UserPlus,
} from "lucide-react";
import {
  people,
  rewrite,
  tones,
  type InboxMessage,
  type Person,
  type Profile,
  type SessionInfo,
  type State,
} from "./data";
import { contact } from "./directory";
import { resume } from "./resume";
import type { Check } from "./intelligence";
import {
  generateOpeningInBrowser,
  loadBrowserAi,
  subscribeBrowserAi,
  type BrowserAiStatus,
} from "./browserAi";

export type ToolsInfo = {
  model: boolean;
  self: string;
  publicMode?: boolean;
  browserAiSupported?: boolean;
};

export function Welcome({
  session,
  onDemo,
  onAuth,
  onContinue,
  onLogout,
}: {
  session: SessionInfo | null;
  onDemo: (targetPage: number) => Promise<void>;
  onAuth: (
    mode: "login" | "register",
    payload: { email: string; password: string; name?: string },
  ) => Promise<string | null>;
  onContinue: (targetPage: number) => void;
  onLogout: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [authMode, setAuthMode] = useState<"none" | "login" | "register">(
    "none",
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");

  async function runDemo(page: number) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (session?.authenticated) {
        onContinue(page);
      } else {
        await onDemo(page);
      }
    } catch {
      setError("Could not start demo workspace. Please retry.");
    } finally {
      setBusy(false);
    }
  }

  async function submitAuth(e: React.FormEvent) {
    e.preventDefault();
    if (busy || authMode === "none") return;
    setBusy(true);
    setError("");
    try {
      const msg = await onAuth(authMode, {
        email,
        password,
        ...(authMode === "register" ? { name } : {}),
      });
      if (msg) setError(msg);
    } catch {
      setError("Authentication failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="welcome">
      <div className="welcomeTop">
        <div className="brand">
          <Send fill="currentColor" /> relay
        </div>
        <div className="line">
          {session?.authenticated ? (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => onContinue(0)}
              >
                Continue workspace
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void onLogout()}
              >
                Sign out
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setError("");
                  setAuthMode(authMode === "login" ? "none" : "login");
                }}
              >
                <LogIn /> Sign in
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setError("");
                  setAuthMode(authMode === "register" ? "none" : "register");
                }}
              >
                <UserPlus /> Create account
              </button>
            </>
          )}
        </div>
      </div>

      <div className="pitch">
        <div>
          <small>CAREERS &nbsp; / &nbsp; INDIA</small>
          <h1>
            Find the founders
            <br />
            you want to <span>meet.</span>
          </h1>
          <p>
            Explore 30 Indian startups. See what you have in common and turn it
            into a personal introduction.
          </p>
          <div className="line">
            <button
              className="primary"
              disabled={busy}
              onClick={() => void runDemo(0)}
            >
              {busy
                ? "Starting workspace…"
                : session?.authenticated
                  ? "Open workspace"
                  : "Try Demo"}{" "}
              <ArrowRight />
            </button>
            <button disabled={busy} onClick={() => void runDemo(2)}>
              Build my profile
            </button>
            <button disabled={busy} onClick={() => void runDemo(0)}>
              Explore sample
            </button>
          </div>
          <p className="demoNote">
            Instant isolated demo workspace · no account needed · safe simulated
            inbox only (no real emails sent).
          </p>
          {error && authMode === "none" && <p role="alert">{error}</p>}

          {authMode !== "none" && !session?.authenticated && (
            <form className="authBox" onSubmit={submitAuth}>
              <h3>
                {authMode === "register"
                  ? "Create an isolated account"
                  : "Sign in to your workspace"}
              </h3>
              {authMode === "register" && (
                <label>
                  Name
                  <input
                    required
                    maxLength={80}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Your name"
                  />
                </label>
              )}
              <label>
                Email
                <input
                  type="email"
                  required
                  maxLength={200}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                />
              </label>
              <label>
                Password
                <input
                  type="password"
                  required
                  minLength={8}
                  maxLength={128}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 8 characters"
                />
              </label>
              {error && <p role="alert">{error}</p>}
              <div className="line">
                <button className="primary" disabled={busy}>
                  {busy
                    ? "Please wait…"
                    : authMode === "register"
                      ? "Create account"
                      : "Sign in"}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setError("");
                    setAuthMode(authMode === "login" ? "register" : "login");
                  }}
                >
                  {authMode === "login"
                    ? "Need an account?"
                    : "Already have an account?"}
                </button>
              </div>
            </form>
          )}
        </div>

        <div className="sampleCard">
          <small>EXAMPLE MATCH</small>
          <h2>Harshil Mathur</h2>
          <p>Co-founder · Razorpay</p>
          <div className="line">
            <em>Fintech</em>
            <em>Payments</em>
            <em>APIs</em>
          </div>
          <hr />
          <p>Hi Harshil,</p>
          <p>
            I built IndiChat with TypeScript, Node.js, and WebRTC and worked at
            ITJobxs. I’d love to learn where merchants lose time during checkout
            setup.
          </p>
          <Send />
        </div>
      </div>

      <div className="steps">
        {[
          [
            FileText,
            "Add your background",
            "Import a PDF or explore the résumé-based demo profile.",
          ],
          [Users, "Shortlist founders", "Compare shared skills and interests."],
          [
            ShieldCheck,
            "Review each email",
            "Test safely in an isolated simulated inbox.",
          ],
        ].map(([Icon, a, b]: any, i) => (
          <div key={i}>
            <Icon />
            <h3>
              {i + 1}. {a}
            </h3>
            <p>{b}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

export function Importer({ onRead }: { onRead: (p: Profile) => boolean }) {
  const [message, set] = useState(
    "Text PDF · 5 MB max · parsed in browser",
  );
  const [busy, wait] = useState(false);
  return (
    <div className="upload">
      <label>
        <Upload /> {busy ? "Reading…" : "Import résumé"}
        <input
          type="file"
          accept="application/pdf,.pdf"
          disabled={busy}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            e.target.value = "";
            wait(true);
            try {
              const profile = await resume(file);
              if (!onRead(profile)) {
                set("Kept your edits.");
                return;
              }
              set(
                "Review extracted details, then complete any missing fields.",
              );
            } catch (err: any) {
              set(
                err.name === "Error"
                  ? err.message
                  : "Cannot read this PDF. Try a text PDF without a password.",
              );
            } finally {
              wait(false);
            }
          }}
        />
      </label>
      <span role="status">{message}</span>
    </div>
  );
}

export function Filters({
  filters,
  change,
}: {
  filters: string[];
  change: (v: string[]) => void;
}) {
  return (
    <div className="filters">
      {(["sector", "city", "stage"] as const).map((k, i) => (
        <select
          key={k}
          aria-label={k}
          value={filters[i]}
          onChange={(e) =>
            change(filters.map((v, n) => (n === i ? e.target.value : v)))
          }
        >
          <option value="">
            {["All industries", "All cities", "All stages"][i]}
          </option>
          {[...new Set(people.map((f) => f[k]))].sort().map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      ))}
      <button
        className={filters[3] ? "chosen" : ""}
        aria-pressed={!!filters[3]}
        onClick={() =>
          change([...filters.slice(0, 3), filters[3] ? "" : "yes"])
        }
      >
        <Bookmark />
        Shortlist
      </button>
    </div>
  );
}

export function Contact({ f, check }: { f: Person; check?: Check }) {
  const c = contact(f);
  return (
    <div className="contact">
      <a href={f.source} target="_blank" rel="noreferrer">
        {f.company}
      </a>
      <span>{c.address}</span>
      <em className={c.published ? "" : "uncertain"}>{c.confidence}</em>
      <span title={check?.checked}>{check?.result || "Unchecked"}</span>
    </div>
  );
}

export function Verification({
  checks,
  setChecks,
}: {
  checks: Record<string, Check>;
  setChecks: (checks: Record<string, Check>) => void;
}) {
  const [working, wait] = useState(false),
    [error, fail] = useState(""),
    [query, search] = useState(""),
    [only, toggle] = useState(false);
  const results = Object.values(checks);
  return (
    <>
      <div className="metrics">
        <div>
          Company domains<b>{new Set(people.map((f) => f.domain)).size}</b>
        </div>
        <div>
          Published contacts
          <b>{people.filter((f) => contact(f).published).length}</b>
        </div>
        <div>
          Domains with MX
          <b>
            {results.length
              ? results.filter((r) => r.result === "MX found").length
              : "—"}
          </b>
        </div>
        <div>
          Verified mailboxes<b>0</b>
        </div>
      </div>
      <div className="line">
        <button
          className="primary"
          disabled={working}
          onClick={async () => {
            wait(true);
            fail("");
            try {
              const r = await fetch("/api/domains", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: "{}",
              });
              if (!r.ok) throw Error();
              setChecks(await r.json());
            } catch {
              fail("DNS check unavailable. Please retry.");
            } finally {
              wait(false);
            }
          }}
        >
          <ShieldCheck />
          {working ? "Checking…" : "Check domains"}
        </button>
        {results.length > 0 && (
          <span>
            Checked {new Date(results[0].checked).toLocaleString()} · cached 5
            min
          </span>
        )}
      </div>
      <p>
        MX records show domain routing only. Guesses use first names and remain
        unverified. Published addresses come from the linked company profiles.
        No mailbox probes or emails are sent.
      </p>
      {error && <p role="alert">{error}</p>}
      <div className="line">
        <input
          type="search"
          placeholder="Search contacts"
          aria-label="Search contacts"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <button
          aria-pressed={only}
          className={only ? "chosen" : ""}
          onClick={() => toggle(!only)}
        >
          Published only
        </button>
      </div>
      <section className="contacts">
        {people
          .filter(
            (f) =>
              (!only || contact(f).published) &&
              [f.company, f.name, contact(f).address]
                .join(" ")
                .toLowerCase()
                .includes(query.toLowerCase().trim()),
          )
          .map((f) => (
            <div key={f.name}>
              <strong>{f.name}</strong>
              <Contact f={f} check={checks[f.domain]} />
            </div>
          ))}
      </section>
    </>
  );
}

export function today() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
}

export function SimulatedInbox({ inbox }: { inbox: InboxMessage[] }) {
  const [selectedId, setSelectedId] = useState<string>("");
  const [showMime, setShowMime] = useState(false);
  if (!inbox.length) return null;
  const active = inbox.find((m) => m.id === selectedId) || null;
  return (
    <details className="due inboxBox">
      <summary>
        <Inbox size={16} /> Simulated Inbox (inbox@relay.test) · {inbox.length}{" "}
        delivered
      </summary>
      <p>
        All test sends, scheduled deliveries, and follow-ups are captured here
        instead of emailing real founders.
      </p>
      <div className="inboxList">
        {inbox.map((m) => (
          <button
            key={m.id}
            type="button"
            className={active?.id === m.id ? "chosen" : ""}
            onClick={() => {
              setSelectedId(active?.id === m.id ? "" : m.id);
              setShowMime(false);
            }}
          >
            <span>
              <span className="inboxSender">{m.founderName}</span> ({m.company}) ·{" "}
              {m.subject}
            </span>
            <small>
              {m.kind} · {new Date(m.sentAt).toLocaleString()}
            </small>
          </button>
        ))}
      </div>
      {active && (
        <div className="preview">
          <div className="line">
            <b>{active.subject}</b>
            <button type="button" onClick={() => setShowMime(!showMime)}>
              {showMime ? "Message view" : "Raw MIME"}
            </button>
          </div>
          <small>
            From: {active.from} · To: {active.to} · Sent:{" "}
            {new Date(active.sentAt).toLocaleString()}
          </small>
          <p>{showMime ? active.mime : active.body}</p>
        </div>
      )}
    </details>
  );
}

export function Analytics({
  state,
  open,
}: {
  state: State;
  open: (name: string) => void;
}) {
  const mails = Object.values(state.mail);
  const sent = mails.filter(
    (m) => m.status !== "Draft" && !m.scheduled,
  ).length;
  const replies = mails.filter((m) => m.status === "Replied").length;
  const due = Object.entries(state.mail)
    .filter(([, m]) => m.reminder)
    .sort((a, b) => a[1].reminder!.localeCompare(b[1].reminder!));
  return (
    <>
      <div className="metrics">
        <div>
          Drafts<b>{mails.filter((m) => m.status === "Draft").length}</b>
        </div>
        <div>
          Test sends<b>{sent}</b>
        </div>
        <div>
          Replies logged<b>{replies}</b>
        </div>
        <div>
          Reply rate
          <b>{sent ? Math.round((replies * 100) / sent) + "%" : "—"}</b>
        </div>
      </div>
      <SimulatedInbox inbox={state.inbox || []} />
      {due.length > 0 && (
        <div className="due">
          <h3>
            <Calendar /> Follow-ups
          </h3>
          {due.map(([name, m]) => (
            <button key={name} onClick={() => open(name)}>
              {name} · {m.reminder! <= today() ? "Due · " : ""}
              {m.reminder}
              <ArrowRight />
            </button>
          ))}
        </div>
      )}
    </>
  );
}

export function Composer({
  form,
  name,
  profile,
  founder,
  tools,
  dirty,
}: {
  form: RefObject<HTMLFormElement | null>;
  name: string;
  profile: Profile;
  founder: ReturnType<typeof import("./data").rank>[number];
  tools: ToolsInfo;
  dirty: () => void;
}) {
  const [tone, setTone] = useState("Warm"),
    [length, size] = useState("Standard"),
    [alternate, flip] = useState(false),
    [busy, wait] = useState(false),
    [note, set] = useState(""),
    [sourceLabel, setSourceLabel] = useState<string>(""),
    [preview, show] = useState<{ subject: string; body: string } | null>(null);
  const [browserAi, setBrowserAi] = useState<{
    status: BrowserAiStatus;
    progress: string;
    error: string;
  }>({ status: "idle", progress: "", error: "" });

  useEffect(() => subscribeBrowserAi(setBrowserAi), []);

  const read = () => ({
    subject: (form.current!.elements.namedItem("subject") as HTMLInputElement)
      .value,
    body: (form.current!.elements.namedItem("body") as HTMLTextAreaElement)
      .value,
  });

  async function request(self = false) {
    const before = read();
    if (
      self &&
      (!form.current!.reportValidity() ||
        !confirm("Send this test only to " + tools.self + "?"))
    )
      return;
    wait(true);
    set("");
    try {
      if (!self && !tools.model && browserAi.status === "ready") {
        const opening = await generateOpeningInBrowser(
          profile,
          founder,
          tone,
          length === "Short",
        );
        if (!form.current) return;
        if (read().body !== before.body || read().subject !== before.subject) {
          set("Kept your newer edits.");
          return;
        }
        const result = rewrite(
          profile,
          founder,
          tone,
          length === "Short",
          !alternate,
          opening || undefined,
        );
        (
          form.current.elements.namedItem("subject") as HTMLInputElement
        ).value = result.subject;
        (
          form.current.elements.namedItem("body") as HTMLTextAreaElement
        ).value = result.body;
        dirty();
        flip(!alternate);
        show(null);
        setSourceLabel(opening ? "AI · Browser SmolLM2" : "Template fallback");
        set(
          opening
            ? "Browser AI (SmolLM2-135M) wrote the opening locally in your browser. Check wording before saving."
            : "Browser AI output did not pass format checks; used deterministic template fallback.",
        );
        return;
      }

      const r = await fetch(self ? "/api/self" : "/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          self
            ? before
            : {
                name,
                tone,
                short: length === "Short",
                alternate: !alternate,
                ai: tools.model,
              },
        ),
        signal: AbortSignal.timeout(90000),
      });
      if (!r.ok) throw Error();
      if (self) {
        set("Sent a copy to your own Gmail account.");
        return;
      }
      const result = await r.json();
      if (!form.current) return;
      if (read().body !== before.body || read().subject !== before.subject) {
        set("Kept your newer edits.");
        return;
      }
      (form.current.elements.namedItem("subject") as HTMLInputElement).value =
        result.subject;
      (form.current.elements.namedItem("body") as HTMLTextAreaElement).value =
        result.body;
      dirty();
      flip(!alternate);
      show(null);
      setSourceLabel(result.usedAI ? "AI · Local Qwen" : "Template fallback");
      set(
        result.usedAI
          ? "Local Qwen2.5 0.5B wrote the opening. Check the wording before saving."
          : "Template fallback used (no server AI model active). Enable Browser AI below or run npm run model locally.",
      );
    } catch {
      set(
        self
          ? "Could not send. Check Gmail settings and wait one minute before retrying."
          : "Generation failed. Your draft is unchanged.",
      );
    } finally {
      wait(false);
    }
  }

  return (
    <div className="composeTools">
      <div className="line">
        <select
          aria-label="Tone"
          value={tone}
          onChange={(e) => setTone(e.target.value)}
        >
          {tones.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <select
          aria-label="Length"
          value={length}
          onChange={(e) => size(e.target.value)}
        >
          <option>Standard</option>
          <option>Short</option>
        </select>
        <button disabled={busy} type="button" onClick={() => request()}>
          <Sparkles />
          {busy
            ? "Working…"
            : tools.model
              ? "Regenerate · Qwen"
              : browserAi.status === "ready"
                ? "Regenerate · Browser AI"
                : "Regenerate · Template"}
        </button>
        <button type="button" onClick={() => show(read())}>
          <Eye />
          Preview
        </button>
      </div>
      {!tools.model && tools.browserAiSupported !== false && (
        <div className="line aiBar">
          {browserAi.status !== "ready" ? (
            <button
              type="button"
              disabled={browserAi.status === "loading"}
              onClick={() => void loadBrowserAi()}
            >
              <Cpu size={15} />
              {browserAi.status === "loading"
                ? browserAi.progress || "Loading Browser AI…"
                : "Enable Browser AI (SmolLM2 · free, on-device)"}
            </button>
          ) : (
            <span className="aiBadge">AI · Browser SmolLM2 active</span>
          )}
          {browserAi.error && <small>{browserAi.error}</small>}
        </div>
      )}
      {sourceLabel && <span className="aiBadge">Source: {sourceLabel}</span>}
      {tools.self && !tools.publicMode && (
        <button type="button" disabled={busy} onClick={() => request(true)}>
          Email myself a test
        </button>
      )}
      {note && <p role="status">{note}</p>}
      {preview && (
        <div className="preview">
          <button type="button" onClick={() => show(null)}>
            Close preview
          </button>
          <b>{preview.subject}</b>
          <p>{preview.body}</p>
        </div>
      )}
    </div>
  );
}

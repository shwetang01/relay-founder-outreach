import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Send,
  Compass,
  UserRound,
  Inbox,
  Search,
  ArrowUpRight,
  X,
  PenLine,
  ShieldCheck,
  ChevronRight,
  Building2,
  CheckCircle2,
  RotateCcw,
  ArrowRight,
  ArrowLeft,
  SlidersHorizontal,
  MailCheck,
  Bookmark,
  LogOut,
} from "lucide-react";
import {
  Welcome,
  Importer,
  Filters,
  Contact,
  Verification,
  Composer,
  Analytics,
  type ToolsInfo,
} from "./features";
import type { Check } from "./intelligence";
import {
  rank,
  draft,
  sample,
  type Profile,
  type State,
  type StudioData,
} from "./data";
import "./style.css";
import { Studio, Research, Writing, Sequence } from "./studio";
import "./theme.css";

function localDate(d: Date) {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 19);
}

function App({ initial }: { initial: State | null }) {
  const [s, set] = useState<State | null>(initial);
  const [welcome, intro] = useState(() => !initial);
  const [filters, change] = useState(["", "", "", ""]);
  const [checks, setChecks] = useState<Record<string, Check>>({});
  const [tools, configure] = useState<ToolsInfo>({
    model: false,
    self: "",
    publicMode: true,
    browserAiSupported: true,
  });
  const form = useRef<HTMLFormElement>(null);
  const profileForm = useRef<HTMLFormElement>(null);

  useEffect(() => {
    fetch("/api/tools")
      .then((r) => r.json())
      .then(configure)
      .catch(() => {});
  }, []);

  const [notice, notify] = useState("");
  const [status, showStatus] = useState("All statuses");
  const [blank, clear] = useState(false);
  const dirty = useRef(false);
  const trigger = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => notify(""), 4500);
    return () => clearTimeout(timer);
  }, [notice]);

  const [page, go] = useState(0),
    [q, search] = useState(""),
    [name, select] = useState(""),
    [edit, compose] = useState(false),
    [busy, wait] = useState(false),
    [error, fail] = useState("");

  async function fetchWorkspaceState(): Promise<State> {
    const r = await fetch("/api/state", {
      signal: AbortSignal.timeout(20000),
    });
    if (!r.ok) throw Error("Could not load workspace.");
    return r.json();
  }

  async function startDemo(targetPage: number) {
    const r = await fetch("/api/auth/demo", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
      signal: AbortSignal.timeout(20000),
    });
    if (!r.ok) throw Error();
    const nextState = await fetchWorkspaceState();
    set(nextState);
    intro(false);
    go(targetPage);
    clear(targetPage === 2);
    search("");
    change(["", "", "", ""]);
    select("");
    fail("");
    notify("Isolated demo workspace ready.");
  }

  async function authenticate(
    mode: "login" | "register",
    payload: { email: string; password: string; name?: string },
  ): Promise<string | null> {
    const r = await fetch(`/api/auth/${mode}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20000),
    });
    if (!r.ok) {
      const data = await r.json().catch(() => null);
      return data?.error || "Authentication failed.";
    }
    const nextState = await fetchWorkspaceState();
    set(nextState);
    intro(false);
    go(0);
    clear(false);
    search("");
    change(["", "", "", ""]);
    select("");
    fail("");
    notify(
      mode === "register"
        ? "Account created. Workspace isolated."
        : "Signed in.",
    );
    return null;
  }

  async function logout() {
    if (!canLeave()) return;
    await fetch("/api/auth/logout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    }).catch(() => {});
    set(null);
    intro(true);
    go(0);
    select("");
    fail("");
    notify("");
  }

  const studioTimer = useRef<number | undefined>(undefined);
  function saveStudio(nextStudio: StudioData) {
    set((prev) => (prev ? { ...prev, studio: nextStudio } : prev));
    window.clearTimeout(studioTimer.current);
    studioTimer.current = window.setTimeout(async () => {
      try {
        const r = await fetch("/api/studio", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ studio: nextStudio }),
        });
        if (r.ok) {
          const updated = await r.json();
          set(updated);
        }
      } catch {}
    }, 250);
  }

  const mailMap = s?.mail || {};
  const queue = Object.entries(mailMap)
    .filter(([, m]) => m.scheduled)
    .sort((a, b) => Date.parse(a[1].scheduled!) - Date.parse(b[1].scheduled!));

  useEffect(() => {
    if (
      !s ||
      (!queue.length && !Object.values(s.mail).some((m) => m.sequence)) ||
      busy
    )
      return;
    let active = true;
    const timer = setInterval(async () => {
      try {
        const r = await fetch("/api/state");
        if (!r.ok) return;
        const next = await r.json();
        if (
          active &&
          (JSON.stringify(next.mail) !== JSON.stringify(s.mail) ||
            (next.inbox?.length ?? 0) !== (s.inbox?.length ?? 0))
        )
          set(next);
      } catch {}
    }, 2500);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [s, busy]);

  function canLeave() {
    if (
      busy ||
      (dirty.current && !window.confirm("Discard your unsaved changes?"))
    )
      return false;
    dirty.current = false;
    fail("");
    return true;
  }

  function close() {
    if (!canLeave()) return;
    select("");
    requestAnimationFrame(() => trigger.current?.focus());
  }

  function navigate(i: number) {
    if (i === page && page === 2 && dirty.current) return;
    if (dirty.current && !canLeave()) return;
    clear(false);
    notify("");
    showStatus("All statuses");
    go(i);
    search("");
    change(["", "", "", ""]);
    window.scrollTo(0, 0);
    select("");
    fail("");
  }

  if (welcome || !s) {
    return (
      <Welcome
        session={s?.session || null}
        onDemo={startDemo}
        onAuth={authenticate}
        onContinue={(i) => {
          intro(false);
          navigate(i);
          if (i === 2) clear(true);
        }}
        onLogout={logout}
      />
    );
  }

  const p = s.profile,
    all = rank(p),
    f = all.find((x) => x.name === name),
    mail = s.mail[name];
  const rows = all.filter(
    (x) =>
      (!page || s.mail[x.name]) &&
      (!filters[0] || x.sector === filters[0]) &&
      (!filters[1] || x.city === filters[1]) &&
      (!filters[2] || x.stage === filters[2]) &&
      (!filters[3] || s.saved?.includes(x.name)) &&
      (!page ||
        status === "All statuses" ||
        s.mail[x.name].status === status) &&
      [x.name, x.company, x.tags, x.school, x.sector, x.city]
        .join(" ")
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  );
  if (page === 1)
    rows.sort((a, b) => s.mail[b.name].date.localeCompare(s.mail[a.name].date));

  async function save(action: string, data: object) {
    if (busy) return;
    if (["draft", "send", "schedule"].includes(action)) {
      const { subject, body } = data as { subject: string; body: string };
      if (!subject.trim() || !body.trim()) {
        fail("Enter both a subject and a message.");
        return;
      }
    }
    wait(true);
    fail("");
    try {
      const r = await fetch("/api/" + action, {
        signal: AbortSignal.timeout(15000),
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, ...data }),
      });
      if (r.status === 401) {
        set(null);
        intro(true);
        return;
      }
      if (!r.ok) throw Error();
      set(await r.json());
      dirty.current = false;
      if (action === "profile") navigate(0);
      else if (["draft", "send", "schedule", "cancel"].includes(action))
        navigate(1);
      notify(
        action === "schedule"
          ? "Local test scheduled."
          : action === "cancel"
            ? "Returned to drafts."
            : action === "profile"
              ? "Profile saved. Matches updated."
              : action === "draft"
                ? "Draft saved for " + name
                : action === "send"
                  ? "Test saved to your simulated inbox."
                  : action === "bookmark"
                    ? "Shortlist updated."
                    : action === "reminder"
                      ? "Follow-up updated."
                      : "Outcome updated.",
      );
    } catch {
      fail("Could not save. Check the fields and try again.");
    } finally {
      wait(false);
    }
  }

  return (
    <>
      <aside>
        <strong>
          <button
            className="home"
            aria-label="Welcome"
            onClick={() => {
              if (canLeave()) intro(true);
            }}
          >
            <Send size={24} fill="currentColor" />
            relay
          </button>
        </strong>
        <nav>
          {[Compass, Inbox, UserRound, MailCheck].map((Icon, i) => (
            <button
              key={i}
              aria-current={page === i ? "page" : undefined}
              disabled={busy}
              className={page === i ? "active" : ""}
              onClick={() => navigate(i)}
            >
              <Icon />
              {["Discover", "Outreach", "My profile", "Email checks"][i]}
              {i === 1 && <small>{Object.keys(s.mail).length}</small>}
            </button>
          ))}
        </nav>
        <Studio
          state={s}
          open={(n) => {
            if (canLeave()) {
              select(n);
              compose(false);
            }
          }}
          onSaveStudio={saveStudio}
          onStateUpdate={set}
          serverModel={tools.model}
        />
        <footer>
          <ShieldCheck />
          {s.session?.isDemo ? "Isolated demo mode" : "Simulated inbox mode"}
        </footer>
        <div className="accountRow">
          <button className="account" onClick={() => navigate(2)}>
            <b>{p.Name[0] || "R"}</b>
            <span>{s.session?.isDemo ? "Demo · " + p.Name : p.Name}</span>
            <ChevronRight />
          </button>
          <button
            type="button"
            className="logoutBtn"
            aria-label="Sign out"
            title="Sign out"
            onClick={() => void logout()}
          >
            <LogOut size={16} />
          </button>
        </div>
      </aside>
      <main>
        <div className="top">
          <span>
            {s.session?.isDemo ? "DEMO WORKSPACE" : "WORKSPACE"} &nbsp; / &nbsp;{" "}
            {["DISCOVER", "OUTREACH", "PROFILE", "EMAIL CHECKS"][page]}
          </span>
          <div className="topActions">
            {page !== 2 ? (
              <button onClick={() => navigate(2)} disabled={busy}>
                <PenLine />
                {JSON.stringify(p) === JSON.stringify(sample)
                  ? "Edit sample profile"
                  : "Edit profile"}
              </button>
            ) : (
              <button disabled={busy} onClick={() => navigate(0)}>
                <ArrowLeft /> Discover
              </button>
            )}
            <button
              type="button"
              className="mobileSignOut"
              disabled={busy}
              onClick={() => void logout()}
            >
              <LogOut size={14} /> Sign out
            </button>
          </div>
        </div>
        <header>
          <h1>
            {
              [
                "Discover founders",
                "Your outreach",
                "Your background",
                "Email checks",
              ][page]
            }
          </h1>
          {
            [
              all.length +
                " founders across " +
                new Set(all.map((x) => x.company)).size +
                " Indian startups, ranked for you.",
              "Track simulated test sends and record outcomes manually.",
              "Use commas to separate schools, companies, skills and interests.",
              "Review contact sources and check whether a company domain routes mail.",
            ][page]
          }
          {!page && (
            <svg viewBox="0 0 290 100">
              <path
                d="M0 80 Q80 16 117 56 C160 106 60 106 103 62 Q136 28 211 45"
                stroke="#769b96"
                strokeDasharray="5 5"
                fill="none"
                strokeWidth="2"
              />
              <path fill="#ed6646" d="M190 31L277 6L228 78L219 48Z" />
              <path fill="#af3826" d="M219 48L267 14L210 43L207 65L222 55Z" />
            </svg>
          )}
        </header>
        {page === 3 ? (
          <Verification checks={checks} setChecks={setChecks} />
        ) : page === 2 ? (
          <form
            ref={profileForm}
            className="profile"
            key={String(blank)}
            onInput={(e) => {
              if ((e.target as HTMLInputElement).type === "file") return;
              dirty.current = true;
              fail("");
            }}
            onSubmit={(e) => {
              e.preventDefault();
              save("profile", {
                profile: Object.fromEntries(new FormData(e.currentTarget)),
              });
            }}
          >
            <div className="profileTop">
              <h3>{blank ? "New profile" : "Profile details"}</h3>
              <button
                type="button"
                onClick={() => {
                  if (!canLeave()) return;
                  clear(!blank);
                  dirty.current = !blank;
                }}
              >
                <RotateCcw />
                {blank ? "Restore saved profile" : "Start fresh"}
              </button>
            </div>
            <Importer
              onRead={(values) => {
                if (
                  dirty.current &&
                  !confirm("Replace these fields with the résumé details?")
                )
                  return false;
                for (const [key, value] of Object.entries(values)) {
                  const input = profileForm.current?.elements.namedItem(key);
                  if (input instanceof HTMLInputElement) input.value = value;
                }
                dirty.current = true;
                return true;
              }}
            />
            {(Object.keys(p) as (keyof Profile)[]).map((k) => (
              <label key={k}>
                {k === "Project"
                  ? "Project · one sentence in your own words"
                  : k === "Goal"
                    ? "Goal · I’m looking for…"
                    : k}
                <input
                  name={k}
                  defaultValue={blank ? "" : p[k]}
                  placeholder={sample[k] || "Past employers, if any"}
                  pattern={
                    ["Name", "Project", "Goal"].includes(k)
                      ? ".*\\S.*"
                      : undefined
                  }
                  required={["Name", "Project", "Goal"].includes(k)}
                  maxLength={350}
                />
              </label>
            ))}
            <p>
              Try Fintech, APIs, Investing, Retail, SaaS or Marketplaces. Saved
              drafts keep their original text.
            </p>
            <button disabled={busy} className="primary">
              {busy ? "Saving…" : "Save and find founders"} <ArrowRight />
            </button>
          </form>
        ) : (
          <>
            {page === 1 && (
              <Analytics
                state={s}
                open={(n) => {
                  select(n);
                  compose(true);
                }}
              />
            )}
            {page === 1 && queue.length > 0 && (
              <div className="due">
                <h3>Scheduled tests · {queue.length}</h3>
                {queue.map(([n, m]) => (
                  <button
                    key={n}
                    onClick={() => {
                      select(n);
                      compose(true);
                    }}
                  >
                    {n} · {new Date(m.scheduled!).toLocaleString()}{" "}
                    <ArrowRight />
                  </button>
                ))}
              </div>
            )}
            <div className="bar">
              <div>
                <Search />
                <input
                  type="search"
                  aria-label="Search founders"
                  placeholder="Search founders or companies"
                  value={q}
                  onChange={(e) => search(e.target.value)}
                />
              </div>
              {page === 1 ? (
                <label className="statusFilter">
                  <SlidersHorizontal />
                  <select
                    aria-label="Filter by outcome"
                    value={status}
                    onChange={(e) => showStatus(e.target.value)}
                  >
                    {[
                      "All statuses",
                      "Draft",
                      "Scheduled",
                      "Test sent",
                      "Follow up",
                      "Replied",
                      "Closed",
                    ].map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </label>
              ) : (
                <Filters filters={filters} change={change} />
              )}
            </div>
            <section className={page ? "outreach" : "discover"}>
              <div className="row head">
                <span>FOUNDER · {rows.length}</span>
                <span>STARTUP</span>
                <span>{page ? "STATUS" : "MATCH SIGNALS"}</span>
                <span>{page ? "UPDATED" : "FIT / 100"}</span>
              </div>
              {rows.map((x) => {
                const m = s.mail[x.name];
                return (
                  <button
                    key={x.name}
                    className="row"
                    onClick={(e) => {
                      trigger.current = e.currentTarget;
                      fail("");
                      notify("");
                      select(x.name);
                      compose(!!page);
                    }}
                  >
                    <div>
                      <b style={{ background: x.color + "17", color: x.color }}>
                        {x.name.split(" ").map((w) => w[0])}
                      </b>
                      <div>
                        {x.name}
                        <small>
                          Founder{s.saved?.includes(x.name) ? " · Saved" : ""}
                          {!page && m ? " · " + m.status : ""}
                        </small>
                      </div>
                    </div>
                    <div>
                      <i style={{ background: x.color }}>{x.company[0]}</i>
                      {x.company}
                    </div>
                    <div>
                      {page ? (
                        <em data-status={m.status}>{m.status}</em>
                      ) : x.reasons.length ? (
                        <>
                          {x.reasons.slice(0, 2).map((t) => (
                            <em key={t}>{t}</em>
                          ))}
                          {x.reasons.length > 2 && (
                            <small className="moreWide">
                              +{x.reasons.length - 2}
                            </small>
                          )}
                          {x.reasons.length > 2 && (
                            <small className="morePhone">
                              +{x.reasons.length - 1}
                            </small>
                          )}
                        </>
                      ) : (
                        <small>No direct overlap</small>
                      )}
                    </div>
                    <div>
                      {page ? (
                        <time
                          dateTime={m.date}
                          title={new Date(m.date).toLocaleString()}
                        >
                          {new Date(m.date).toLocaleDateString("en-GB", {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                          })}
                        </time>
                      ) : (
                        <>
                          <u
                            style={{
                              background:
                                "conic-gradient(#13846f " +
                                x.score +
                                "%,#e5ece9 0)",
                            }}
                          />
                          {x.score}
                        </>
                      )}
                    </div>
                    <ChevronRight />
                  </button>
                );
              })}
              {!rows.length && (
                <div className="empty">
                  {page && !Object.keys(s.mail).length
                    ? "Open a founder in Discover to start your first draft."
                    : "No results. Try another search or sector."}
                  {page && !Object.keys(s.mail).length ? (
                    <button className="primary" onClick={() => navigate(0)}>
                      Discover founders <ArrowRight />
                    </button>
                  ) : (
                    <button
                      onClick={() => {
                        change(["", "", "", ""]);
                        search("");
                        showStatus("All statuses");
                      }}
                    >
                      <RotateCcw />
                      Reset filters
                    </button>
                  )}
                </div>
              )}
            </section>
          </>
        )}
        {error && !f && <p role="alert">{error}</p>}
        {notice && !f && (
          <div className="toast" role="status">
            <CheckCircle2 />
            {notice}
          </div>
        )}
      </main>
      {f && (
        <dialog
          aria-labelledby="founderTitle"
          ref={(el) => {
            if (el && !el.matches(":modal")) {
              el.showModal();
            }
          }}
          onCancel={(e) => {
            e.preventDefault();
            close();
          }}
        >
          <button
            className="close"
            onClick={close}
            disabled={busy}
            aria-label="Close"
          >
            <X />
          </button>
          <small>{edit ? "OUTREACH" : "FOUNDER PROFILE"}</small>
          <h2 id="founderTitle">{f.name}</h2>
          <p>
            Founder · {f.company} · {f.city}
          </p>
          {!edit ? (
            <>
              <div className="line">
                <em>{f.sector}</em>
                <em>
                  {f.stage} · YC {f.cohort}
                </em>
                <button
                  className="chosen"
                  disabled={busy}
                  onClick={() => save("bookmark", {})}
                >
                  <Bookmark />
                  {s.saved?.includes(name)
                    ? "Remove from shortlist"
                    : "Save to shortlist"}
                </button>
              </div>
              <h3>
                <Building2 /> Background
              </h3>
              <p>{f.bio}</p>
              <a
                href={"https://www.ycombinator.com/companies/" + f.id}
                target="_blank"
                rel="noreferrer"
              >
                YC company profile <ArrowUpRight />
              </a>
              <Contact f={f} check={checks[f.domain]} />
              <Research
                f={f}
                ownerId={s.session?.ownerId || "default"}
                studio={s.studio}
                onSaveStudio={saveStudio}
                serverModel={tools.model}
              />
              <h3>Why this match · {f.score}/100</h3>
              <p>
                {f.reasons.join(" · ") ||
                  "No shared signals yet. Explore this founder by sector."}
              </p>
              <div className="breakdown">
                {[
                  ["School", f.schoolPoints, 35],
                  ["Employer", f.companyPoints, 20],
                  ["Topics", f.topicPoints, 45],
                ].map(([title, value, max]) => (
                  <div key={title}>
                    {title}
                    <strong>
                      {value} / {max}
                    </strong>
                  </div>
                ))}
              </div>
              <p>Each matching skill or interest adds 15 points, up to 45.</p>
              <button className="primary" onClick={() => compose(true)}>
                <PenLine />
                {mail ? "Open message" : "Write email"}
              </button>
            </>
          ) : (
            <form
              ref={form}
              key={name}
              onInput={(e) => {
                if (
                  (e.target as HTMLInputElement).name === "body" ||
                  (e.target as HTMLInputElement).name === "subject"
                ) {
                  dirty.current = true;
                  fail("");
                }
              }}
              onSubmit={(e) => {
                e.preventDefault();
                if (mail && mail.status !== "Draft") return;
                save(
                  (
                    (e.nativeEvent as SubmitEvent)
                      .submitter as HTMLButtonElement
                  )?.value || "draft",
                  Object.fromEntries(new FormData(e.currentTarget)),
                );
              }}
            >
              {(!mail || mail.status === "Draft") && (
                <>
                  <Writing
                    f={f}
                    form={form}
                    changed={() => (dirty.current = true)}
                    studio={s.studio}
                    onSaveStudio={saveStudio}
                    serverModel={tools.model}
                  />
                  <Composer
                    form={form}
                    name={name}
                    profile={p}
                    founder={f}
                    tools={tools}
                    dirty={() => {
                      dirty.current = true;
                      fail("");
                    }}
                  />
                </>
              )}
              <label>
                Subject
                <input
                  name="subject"
                  maxLength={200}
                  required
                  readOnly={!!mail && mail.status !== "Draft"}
                  defaultValue={(mail || draft(p, f)).subject}
                />
              </label>
              <label>
                Message
                <textarea
                  name="body"
                  maxLength={5000}
                  required
                  readOnly={!!mail && mail.status !== "Draft"}
                  defaultValue={(mail || draft(p, f)).body}
                />
              </label>
              <p className="safety">
                <ShieldCheck />
                Safe demo mode: test sends save to your Simulated Inbox
                (inbox@relay.test). Real founders are never emailed.
              </p>
              {(!mail || mail.status === "Draft" || mail.scheduled) && (
                <details className="planner" open={!!mail?.scheduled}>
                  <summary>
                    {mail?.scheduled
                      ? "Scheduled · " +
                        new Date(mail.scheduled).toLocaleString()
                      : "Schedule a test"}
                  </summary>
                  <label>
                    Local time ·{" "}
                    {Intl.DateTimeFormat().resolvedOptions().timeZone}
                    <input
                      type="datetime-local"
                      step="1"
                      name="when"
                      defaultValue={
                        mail?.scheduled
                          ? localDate(new Date(mail.scheduled))
                          : ""
                      }
                    />
                  </label>
                  <div className="line">
                    {["In 1 hour", "Tomorrow 9 AM"].map((t, i) => (
                      <button
                        type="button"
                        key={t}
                        onClick={() => {
                          const d = new Date(Date.now() + 3600000);
                          if (i) {
                            d.setTime(Date.now());
                            d.setDate(d.getDate() + 1);
                            d.setHours(9, 0, 0, 0);
                          }
                          (
                            form.current!.elements.namedItem(
                              "when",
                            ) as HTMLInputElement
                          ).value = localDate(d);
                        }}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                  <p>
                    Times are stored in UTC and displayed in your local
                    timezone. On free hosting that sleeps when idle, overdue
                    tests run automatically on wake-up.
                  </p>
                  <div className="line">
                    <button
                      type="button"
                      className="primary"
                      disabled={busy}
                      onClick={() => {
                        const fields = new FormData(form.current!);
                        const d = new Date(String(fields.get("when")));
                        if (!(d.getTime() > Date.now()))
                          return fail("Choose a future date and time.");
                        save("schedule", {
                          ...Object.fromEntries(fields),
                          scheduled: d.toISOString(),
                        });
                      }}
                    >
                      {mail?.scheduled ? "Reschedule" : "Confirm schedule"}
                    </button>
                    {mail?.scheduled && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => save("cancel", {})}
                      >
                        Cancel to draft
                      </button>
                    )}
                  </div>
                </details>
              )}
              {mail?.scheduled ? null : mail && mail.status !== "Draft" ? (
                <>
                  <label>
                    Outcome
                    <select
                      disabled={busy}
                      value={mail.status}
                      onChange={(e) =>
                        save("status", { status: e.target.value })
                      }
                    >
                      {["Test sent", "Replied", "Follow up", "Closed"].map(
                        (t) => (
                          <option key={t}>{t}</option>
                        ),
                      )}
                    </select>
                  </label>
                  {!["Closed", "Replied"].includes(mail.status) && (
                    <Sequence
                      mail={mail}
                      name={name}
                      run={(bodies) => save("sequence", { bodies })}
                    />
                  )}
                  {!["Closed", "Replied"].includes(mail.status) && (
                    <label>
                      Follow-up date · shown in Outreach
                      <input
                        type="date"
                        disabled={busy}
                        value={mail.reminder || ""}
                        onChange={(e) =>
                          save("reminder", { date: e.target.value })
                        }
                      />
                    </label>
                  )}
                </>
              ) : (
                <div className="actions">
                  <button value="draft" disabled={busy}>
                    Save draft
                  </button>
                  <button className="primary" value="send" disabled={busy}>
                    <Send />
                    {busy ? "Saving…" : "Send test"}
                  </button>
                </div>
              )}
            </form>
          )}
          {error && <p role="alert">{error}</p>}
          {notice && <p role="status">{notice}</p>}
        </dialog>
      )}
    </>
  );
}

const root = createRoot(document.getElementById("root")!);

async function fetchJsonWithRetry(url: string, timeoutMs: number) {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
      if (r.status >= 500 && attempt === 0) {
        await new Promise((res) => setTimeout(res, 1500));
        continue;
      }
      return r;
    } catch (e) {
      lastErr = e;
      if (attempt === 0) await new Promise((res) => setTimeout(res, 1000));
    }
  }
  throw lastErr || Error("Network error");
}

async function load() {
  let wakingTimer: number | undefined;
  root.render(
    <div className="empty" role="status">
      Loading your workspace…
    </div>,
  );
  wakingTimer = window.setTimeout(() => {
    root.render(
      <div className="empty" role="status">
        Waking up the server… free hosting instances can take up to 50 seconds
        after inactivity.
      </div>,
    );
  }, 3500);

  try {
    const authRes = await fetchJsonWithRetry("/api/auth/me", 60000);
    if (!authRes.ok) throw Error();
    const authData = await authRes.json();
    if (!authData.authenticated) {
      window.clearTimeout(wakingTimer);
      root.render(<App initial={null} />);
      return;
    }
    const stateRes = await fetchJsonWithRetry("/api/state", 25000);
    if (!stateRes.ok) throw Error();
    const initial = await stateRes.json();
    if (!initial?.profile || !initial?.mail) throw Error();
    window.clearTimeout(wakingTimer);
    root.render(<App initial={initial} />);
  } catch {
    window.clearTimeout(wakingTimer);
    root.render(
      <div className="empty" role="alert">
        Your workspace couldn’t load. Check the server connection.
        <button className="primary" onClick={load}>
          Try again
        </button>
      </div>,
    );
  }
}

load();

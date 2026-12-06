import { useEffect, useRef, useState, type RefObject } from "react";
import Papa from "papaparse";
import {
  people,
  rank,
  type Mail,
  type Person,
  type State,
  type StudioCard,
  type StudioData,
} from "./data";
import { contact } from "./directory";
import {
  coachInBrowser,
  getBrowserAiState,
  subscribeBrowserAi,
  type BrowserAiStatus,
} from "./browserAi";

function stored<T>(key: string, initial: T): [T, (v: T) => void] {
  const [v, set] = useState<T>(() => {
    try {
      return JSON.parse(localStorage.getItem("relay:" + key) || "null") ?? initial;
    } catch {
      return initial;
    }
  });
  return [
    v,
    (x) => {
      try {
        localStorage.setItem("relay:" + key, JSON.stringify(x));
      } catch {}
      set(x);
    },
  ];
}

function download(file: string, content: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([content]));
  a.download = file;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function sanitizeCell(val: unknown, maxLen: number): string {
  const s = String(val ?? "").trim().slice(0, maxLen);
  return /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
}

function Coach({
  context,
  serverModel,
}: {
  context: string;
  serverModel?: boolean;
}) {
  const [mode, choose] = useState("Review email"),
    [input, type] = useState(""),
    [answer, set] = useState(""),
    [source, setSource] = useState("");
  const [browserAiStatus, setBrowserAiStatus] = useState<BrowserAiStatus>(
    () => getBrowserAiState().status,
  );
  useEffect(
    () => subscribeBrowserAi((s) => setBrowserAiStatus(s.status)),
    [],
  );

  return (
    <div>
      <select
        aria-label="Assistant task"
        value={mode}
        onChange={(e) => choose(e.target.value)}
      >
        {[
          "Review email",
          "Suggest three subject lines",
          "Draft follow-up",
          "Draft reply",
          "Summarize company",
          "Prepare interview questions",
          "Recommend career paths",
          "Analyze résumé",
          "Compare meaning and transferable skills",
        ].map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
      <textarea
        placeholder="Paste a reply, research or résumé excerpt (optional)"
        value={input}
        onChange={(e) => type(e.target.value)}
      />
      <button
        type="button"
        className="primary"
        disabled={answer === "Thinking…"}
        onClick={async () => {
          set("Thinking…");
          setSource("");
          const prompt = mode + ". " + context.slice(0, 1200) + " " + input;
          try {
            if (!serverModel && browserAiStatus === "ready") {
              const localAns = await coachInBrowser(prompt);
              if (localAns) {
                set(localAns);
                setSource("AI · Browser SmolLM2");
                return;
              }
            }
            const r = await fetch("/api/coach", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ task: prompt }),
            });
            if (!r.ok) throw Error();
            const data = await r.json();
            set(data.answer);
            setSource(data.usedAI ? "AI · Local Qwen" : "Template fallback");
          } catch {
            set("Could not reach assistant. Please retry.");
          }
        }}
      >
        {serverModel
          ? "Ask Qwen"
          : browserAiStatus === "ready"
            ? "Ask Browser AI"
            : "Get review"}
      </button>
      {source && <small className="aiBadge">Source: {source}</small>}
      <p role="status">{answer}</p>
    </div>
  );
}

export function Research({
  f,
  ownerId,
  studio,
  onSaveStudio,
  serverModel,
}: {
  f: Person;
  ownerId: string;
  studio?: StudioData;
  onSaveStudio?: (next: StudioData) => void;
  serverModel?: boolean;
}) {
  const emptyEvidence = {
    links: "",
    signal: "",
    date: "",
    examples: "",
  };
  const currentStudio: StudioData = studio || {
    cards: [],
    customTemplate: "",
    evidence: {},
  };
  const [localEvidence, setLocalEvidence] = useState(
    () => currentStudio.evidence[f.name] || emptyEvidence,
  );
  useEffect(() => {
    setLocalEvidence(currentStudio.evidence[f.name] || emptyEvidence);
  }, [ownerId, f.name]);

  const e = localEvidence;
  function updateEvidence(next: typeof emptyEvidence) {
    setLocalEvidence(next);
    if (onSaveStudio) {
      onSaveStudio({
        ...currentStudio,
        evidence: { ...currentStudio.evidence, [f.name]: next },
      });
    }
  }

  const patterns = e.examples.split("\n").map((line) => {
    const [first, last, email] = line.trim().toLowerCase().split(/\s+/);
    if (!email?.endsWith("@" + f.domain)) return "";
    const id = email.split("@")[0];
    return id === first
      ? "first"
      : id === first + "." + last
        ? "first.last"
        : id === first[0] + last
          ? "flast"
          : id === first + "_" + last
            ? "first_last"
            : "";
  });
  const [a] = f.name.toLowerCase().split(" "),
    last = f.name.split(" ").pop()!.toLowerCase();
  const pattern = patterns.find(
    (x) =>
      x &&
      new Set(
        e.examples
          .toLowerCase()
          .split("\n")
          .filter((_, i) => patterns[i] === x)
          .map((l) => l.trim().split(/\s+/)[2]),
      ).size >= 2,
  );
  const guess = pattern
    ? (
        {
          first: a,
          "first.last": a + "." + last,
          flast: a[0] + last,
          first_last: a + "_" + last,
        } as Record<string, string>
      )[pattern] +
      "@" +
      f.domain
    : "Insufficient examples";

  return (
    <details className="lab">
      <summary>Research & hiring signals</summary>
      <p>Review public business sources. No mailbox confirmation.</p>
      {[
        "careers hiring",
        "founder blog contact",
        "press release",
        "product launch",
      ].map((q) => (
        <a
          target="_blank"
          rel="noreferrer"
          key={q}
          href={
            "https://www.google.com/search?q=" +
            encodeURIComponent("site:" + f.domain + " " + q)
          }
        >
          {q} ↗
        </a>
      ))}
      {Object.entries(e).map(([key, value], i) => (
        <label key={key}>
          {
            [
              "Evidence URLs",
              "Hiring or launch signal",
              "Observed date",
              "Public examples, one per line · First Last email",
            ][i]
          }
          {i === 3 ? (
            <textarea
              value={value}
              onChange={(x) =>
                updateEvidence({ ...e, examples: x.target.value })
              }
            />
          ) : (
            <input
              type={i === 2 ? "date" : "text"}
              value={value}
              onChange={(x) => updateEvidence({ ...e, [key]: x.target.value })}
            />
          )}
        </label>
      ))}
      <p>Pattern inference · {guess}</p>
      <button
        type="button"
        className="primary"
        onClick={() =>
          download(
            f.id + ".json",
            JSON.stringify(
              {
                founder: f.name,
                source: f.source,
                contact: contact(f),
                ...e,
                guess,
                verified: false,
              },
              null,
              2,
            ),
          )
        }
      >
        Export evidence
      </button>
      <Coach
        context={f.company + " " + f.bio + " " + e.signal}
        serverModel={serverModel}
      />
    </details>
  );
}

export function Sequence({
  mail,
  name,
  run,
}: {
  mail: Mail;
  name: string;
  run: (v: string[]) => void;
}) {
  const [steps, set] = useState([
    "Hi " + name.split(" ")[0] + ", could I share a short example of my work?",
    "One last follow-up. Thank you for considering my note.",
  ]);
  return (
    <details className="lab">
      <summary>Local follow-up sequence</summary>
      <p>
        Day 3 and 7 from activation, weekends roll to Monday. Replied or Closed
        stops both.
      </p>
      {mail.sequence
        ? mail.sequence.steps.map((x) => (
            <p key={x.date}>
              {new Date(x.date).toLocaleString()} ·{" "}
              {x.done ? "Saved" : "Pending"} · {x.body}
            </p>
          ))
        : steps.map((v, i) => (
            <textarea
              key={i}
              value={v}
              onChange={(e) =>
                set(steps.map((t, j) => (i === j ? e.target.value : t)))
              }
            />
          ))}
      <button type="button" className="primary" onClick={() => run(steps)}>
        {!mail.sequence
          ? "Start sequence"
          : mail.sequence.paused
            ? "Resume"
            : "Pause"}
      </button>
    </details>
  );
}

export function Writing({
  f,
  form,
  changed,
  studio,
  onSaveStudio,
  serverModel,
}: {
  f: Person;
  form: RefObject<HTMLFormElement | null>;
  changed: () => void;
  studio?: StudioData;
  onSaveStudio?: (next: StudioData) => void;
  serverModel?: boolean;
}) {
  const currentStudio: StudioData = studio || {
    cards: [],
    customTemplate: "",
    evidence: {},
  };
  const [custom, setCustom] = useState(currentStudio.customTemplate || "");
  const [body, read] = useState("");
  const templates = [
    "Could I contribute as an intern?",
    "Are you hiring founding engineers?",
    "Could you point me to the right team?",
    "Could we connect as alumni?",
    "Would you be open to a short coffee chat?",
    "May I share some product feedback?",
    "Do you work with freelancers?",
    "Could I follow up on my last note?",
    "Thank you for your time.",
  ];
  return (
    <details
      className="lab"
      onToggle={() =>
        read(
          form.current?.querySelector<HTMLTextAreaElement>(
            "textarea[name=body]",
          )?.value || "",
        )
      }
    >
      <summary>Templates & writing review</summary>
      <p>Evidence · {f.bio} Check each claim against your profile.</p>
      <textarea
        placeholder="Custom template with {first} and {company}"
        value={custom}
        onChange={(e) => {
          setCustom(e.target.value);
          onSaveStudio?.({ ...currentStudio, customTemplate: e.target.value });
        }}
      />
      <select
        aria-label="Insert template"
        value=""
        onChange={(e) => {
          const t = form.current!.querySelector<HTMLTextAreaElement>(
            "textarea[name=body]",
          )!;
          t.value +=
            "\n" +
            e.target.value
              .replaceAll("{first}", f.name.split(" ")[0])
              .replaceAll("{company}", f.company);
          changed();
          read(t.value);
        }}
      >
        <option disabled value="">
          Append a template
        </option>
        {[...templates, custom].filter(Boolean).map((x, i) => (
          <option key={i}>{x}</option>
        ))}
      </select>
      <p>
        {body.trim() ? body.trim().split(/\s+/).length : 0} words ·{" "}
        {body.includes(f.company) ? "Company mentioned" : "Add company context"}{" "}
        · {body.includes("?") ? "Question present" : "Add a clear ask"}
      </p>
      <Coach context={f.bio + " " + body} serverModel={serverModel} />
    </details>
  );
}

const lanes = ["Research", "Applied", "Interview", "Offer", "Rejected"];

export function Studio({
  state,
  open,
  onSaveStudio,
  onStateUpdate,
  serverModel,
}: {
  state: State;
  open: (n: string) => void;
  onSaveStudio: (next: StudioData) => void;
  onStateUpdate: (s: State) => void;
  serverModel?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const studioData: StudioData = state.studio || {
    cards: [],
    customTemplate: "",
    evidence: {},
  };
  const cards = studioData.cards || [];
  const [tab, choose] = useState("Find"),
    [query, search] = useState(""),
    [selected, pick] = useState<string[]>([]),
    [dark, theme] = stored("dark", false),
    [cost, price] = useState([1000, 300, 3, 20, 0]),
    [info, tell] = useState("");
  const [count, rate, min, pct, confirmed] = cost,
    total = (count * rate * min * pct) / 6000;
  const [month, move] = useState(new Date());
  const [span, range] = useState(0);
  const list = rank(state.profile);

  function setCards(nextCards: StudioCard[]) {
    onSaveStudio({ ...studioData, cards: nextCards });
  }

  function launch() {
    if (!document.querySelector("dialog[open]")) ref.current?.showModal();
  }
  useEffect(() => {
    document.body.classList.toggle("night", dark);
  }, [dark]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        choose("Find");
        launch();
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  function add(rows: Partial<StudioCard>[]) {
    const map = new Map(cards.map((c) => [c.name.toLowerCase(), c]));
    for (const x of rows.slice(0, 200)) {
      const name = sanitizeCell(x.name || x.company || "", 100);
      if (name && !map.has(name.toLowerCase())) {
        map.set(name.toLowerCase(), {
          name,
          company: sanitizeCell(x.company || "", 100),
          stage: lanes.includes(x.stage || "") ? x.stage! : lanes[0],
          notes: sanitizeCell(x.notes || "", 1000),
          date: sanitizeCell(x.date || "", 20),
        });
      }
    }
    tell(map.size - cards.length + " new cards");
    setCards([...map.values()]);
  }

  function update(c: StudioCard, v: Partial<StudioCard>) {
    setCards(cards.map((x) => (x === c ? { ...x, ...v } : x)));
  }

  const events = Object.entries(state.mail).flatMap(([name, m]) =>
    [
      m.scheduled,
      m.reminder,
      ...(m.sequence?.paused
        ? []
        : m.sequence?.steps.filter((x) => !x.done).map((x) => x.date) || []),
    ]
      .filter(Boolean)
      .map((d) => ({
        name,
        scheduled: d === m.scheduled,
        when: d!.length === 10 ? "Reminder" : new Date(d!).toLocaleTimeString(),
        date: d!.length === 10 ? d! : new Date(d!).toLocaleDateString("sv-SE"),
      })),
  );

  return (
    <>
      <button className="studioLink" onClick={launch}>
        Workspace tools · Ctrl K
      </button>
      <dialog ref={ref} className="studio" aria-label="Workspace tools">
        <button className="close" onClick={() => ref.current?.close()}>
          Close
        </button>
        <h2>Workspace tools</h2>
        <div className="line">
          {[
            "Find",
            "Compare",
            "Pipeline",
            "Calendar",
            "Costs",
            "Coach",
            "CSV",
          ].map((t) => (
            <button
              key={t}
              className={tab === t ? "primary" : ""}
              onClick={() => choose(t)}
            >
              {t}
            </button>
          ))}
          <button onClick={() => theme(!dark)}>
            {dark ? "Light" : "Dark"} mode
          </button>
        </div>
        {tab === "Find" && (
          <>
            <input
              placeholder="Search founders or topics"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            {list
              .filter((x) =>
                [x.name, x.company, x.tags]
                  .join(" ")
                  .toLowerCase()
                  .includes(query.toLowerCase()),
              )
              .map((x) => (
                <div className="line" key={x.name}>
                  <button
                    onClick={() => {
                      ref.current?.close();
                      open(x.name);
                    }}
                  >
                    {x.name} · {x.company}
                  </button>
                  <button onClick={() => add([x])}>
                    {cards.some((c) => c.name === x.name)
                      ? "In pipeline"
                      : "+ Track"}
                  </button>
                </div>
              ))}
          </>
        )}
        {tab === "Compare" && (
          <>
            <select
              value=""
              onChange={(e) =>
                pick([...new Set([...selected, e.target.value])].slice(-3))
              }
            >
              <option value="" disabled>
                Choose up to three founders
              </option>
              {list.map((x) => (
                <option key={x.name}>{x.name}</option>
              ))}
            </select>
            <div className="steps">
              {list
                .filter((x) => selected.includes(x.name))
                .map((x) => (
                  <div key={x.name}>
                    <h3>{x.name}</h3>
                    {x.company} · {x.city}
                    <p>
                      {x.score}/100 · {x.reasons.join(", ")}
                    </p>
                    {contact(x).confidence}
                    <p>
                      {studioData.evidence[x.name]?.signal ||
                        "No signal recorded"}
                    </p>
                    <button
                      onClick={() => pick(selected.filter((n) => n !== x.name))}
                    >
                      Remove
                    </button>
                  </div>
                ))}
            </div>
          </>
        )}
        {tab === "Pipeline" && (
          <>
            <p>
              Add founders from Find or import opportunities from CSV. Drag
              cards between stages.
            </p>
            <div className="board">
              {lanes.map((l) => (
                <div
                  key={l}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    const c = cards.find(
                      (x) => x.name === e.dataTransfer.getData("text"),
                    );
                    if (c) update(c, { stage: l });
                  }}
                >
                  <h3>{l}</h3>
                  {cards
                    .filter((x) => x.stage === l)
                    .map((c) => (
                      <article
                        key={c.name}
                        draggable
                        onDragStart={(e) =>
                          e.dataTransfer.setData("text", c.name)
                        }
                      >
                        {c.name} · {c.company}
                        <p>{state.mail[c.name]?.status}</p>
                        <select
                          value={l}
                          onChange={(e) => update(c, { stage: e.target.value })}
                        >
                          {lanes.map((t) => (
                            <option key={t}>{t}</option>
                          ))}
                        </select>
                        <input
                          type="date"
                          value={c.date}
                          onChange={(e) => update(c, { date: e.target.value })}
                        />
                        <textarea
                          placeholder="Interview notes"
                          value={c.notes}
                          onChange={(e) => update(c, { notes: e.target.value })}
                        />
                      </article>
                    ))}
                </div>
              ))}
            </div>
          </>
        )}
        {tab === "Calendar" && (
          <>
            <div className="line">
              <select
                aria-label="Calendar range"
                value={span}
                onChange={(e) => {
                  range(+e.target.value);
                  move(new Date());
                }}
              >
                <option value={0}>Month</option>
                <option value={7}>Week</option>
                <option value={1}>Day</option>
              </select>
              {[-1, 1].map((i) => (
                <button
                  key={i}
                  onClick={() =>
                    move(
                      span
                        ? new Date(
                            month.getFullYear(),
                            month.getMonth(),
                            month.getDate() + i * span,
                          )
                        : new Date(
                            month.getFullYear(),
                            month.getMonth() + i,
                            1,
                          ),
                    )
                  }
                >
                  {i < 0 ? "Previous" : "Next"}
                </button>
              ))}
              {month.toLocaleDateString("en", {
                month: "long",
                year: "numeric",
              })}
            </div>
            <div className="month">
              {Array.from(
                {
                  length:
                    span ||
                    new Date(
                      month.getFullYear(),
                      month.getMonth() + 1,
                      0,
                    ).getDate(),
                },
                (_, i) => {
                  const d = new Date(
                    month.getFullYear(),
                    month.getMonth(),
                    i + (span ? month.getDate() : 1),
                  );
                  return (
                    <div
                      key={i}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={async (e) => {
                        const [kind, name] = JSON.parse(
                          e.dataTransfer.getData("application/relay") || "[]",
                        );
                        const date = d.toLocaleDateString("sv-SE");
                        if (kind === "card") {
                          const c = cards.find((c) => c.name === name);
                          if (c) update(c, { date });
                        }
                        if (kind === "schedule") {
                          const m = state.mail[name];
                          const when = new Date(m.scheduled!);
                          when.setFullYear(
                            d.getFullYear(),
                            d.getMonth(),
                            d.getDate(),
                          );
                          if (when.getTime() <= Date.now())
                            return alert("Choose a future day.");
                          const r = await fetch("/api/schedule", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                              name,
                              subject: m.subject,
                              body: m.body,
                              scheduled: when.toISOString(),
                            }),
                          });
                          if (r.ok) onStateUpdate(await r.json());
                          else alert("Could not move this test.");
                        }
                      }}
                      style={{
                        gridColumn: i || span ? undefined : d.getDay() + 1,
                      }}
                    >
                      {d.toLocaleDateString("en", {
                        weekday: "short",
                        day: "numeric",
                      })}
                      {[...events, ...cards]
                        .filter((x) => x.date === d.toLocaleDateString("sv-SE"))
                        .map((x, j) => (
                          <p
                            key={j}
                            draggable={"stage" in x || x.scheduled}
                            onDragStart={(e) =>
                              e.dataTransfer.setData(
                                "application/relay",
                                JSON.stringify([
                                  "stage" in x ? "card" : "schedule",
                                  x.name,
                                ]),
                              )
                            }
                          >
                            {x.name} · {"stage" in x ? x.stage : x.when}
                          </p>
                        ))}
                    </div>
                  );
                },
              )}
            </div>
          </>
        )}
        {tab === "Costs" && (
          <>
            <h3>
              ₹{total.toFixed(2)} manual review ·{" "}
              {confirmed
                ? "₹" +
                  (total / confirmed).toFixed(2) +
                  " per confirmed contact"
                : "No confirmed contacts"}
            </h3>
            {[
              "Records",
              "Hourly rate ₹",
              "Minutes per review",
              "Review percentage",
              "Confirmed contacts",
            ].map((l, i) => (
              <label key={l}>
                {l}
                <input
                  type="number"
                  min="0"
                  value={cost[i]}
                  onChange={(e) =>
                    price(
                      cost.map((v, j) =>
                        i === j
                          ? Math.min(
                              i === 3 ? 100 : Infinity,
                              Math.max(0, +e.target.value),
                            )
                          : v,
                      ),
                    )
                  }
                />
              </label>
            ))}
          </>
        )}
        {tab === "Coach" && (
          <Coach
            context={JSON.stringify(state.profile)}
            serverModel={serverModel}
          />
        )}
        {tab === "CSV" && (
          <>
            <p>
              Import pipeline cards with headers name, company, stage, date,
              notes. Duplicates by name are skipped.
            </p>
            <input
              type="file"
              accept=".csv"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                if (f.size > 512 * 1024) {
                  tell("Choose a CSV under 512 KB.");
                  return;
                }
                add(
                  Papa.parse<StudioCard>(await f.text(), {
                    header: true,
                    skipEmptyLines: true,
                  }).data,
                );
              }}
            />
            <p>{info}</p>
            {Object.entries({
              pipeline: cards,
              founders: people.map((x) => ({ ...x, ...contact(x) })),
              outreach: Object.entries(state.mail).map(([name, m]) => ({
                name,
                ...m,
              })),
            }).map(([k, v]) => (
              <button
                key={k}
                disabled={!v.length}
                onClick={() =>
                  download(
                    k + ".csv",
                    Papa.unparse<object>(v, { escapeFormulae: true }),
                  )
                }
              >
                Export {k}
              </button>
            ))}
          </>
        )}
      </dialog>
    </>
  );
}

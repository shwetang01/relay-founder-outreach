import { metadata, extra } from "./directory";
export const sample = {
  "Name": "Shwetang Yadav",
  "Education": "IIIT Bhopal, B.Tech in Information Technology (2023\u20132027)",
  "Companies": "ITJobxs",
  "Skills": "TypeScript, JavaScript, React, Next.js, Node.js, Express.js, MongoDB, PostgreSQL, REST APIs, Socket.io, WebRTC, Python, SQL, RAG, Docker, AWS",
  "Interests": "Full-stack development, AI, Edtech, Fintech, Payments, Real-time systems",
  "Project": "I built IndiChat, a MERN chat app supporting 200+ concurrent users with Socket.io, JWT authentication and WebRTC video calls.",
  "Goal": "a full-stack engineering internship"
};
export type Profile = typeof sample;
const original = [
  [
    "Harshil Mathur",
    "Razorpay",
    "razorpay",
    "Fintech",
    "IIT Roorkee",
    "Payments, Banking, APIs",
    "Co-founded Razorpay after encountering payment barriers for Indian businesses.",
    "making online payments easier for small businesses",
    "where merchants lose time during checkout setup",
    "#235cff",
  ],
  [
    "Shashank Kumar",
    "Razorpay",
    "razorpay",
    "Fintech",
    "IIT Roorkee",
    "Payments, APIs, Banking",
    "Worked on coding projects with Harshil at college before building Razorpay together.",
    "building payment infrastructure for developers",
    "how developers debug failed integrations",
    "#235cff",
  ],
  [
    "Lalit Keshre",
    "Groww",
    "groww",
    "Fintech",
    "",
    "Investing, Consumer tech",
    "Co-founded Groww and leads the company as CEO. The team builds investing tools for retail customers.",
    "simplifying investing in India",
    "how first-time investors learn to place an order",
    "#008b77",
  ],
  [
    "Archit Gupta",
    "ClearTax",
    "cleartax",
    "Fintech",
    "",
    "SaaS, Taxes, Invoicing",
    "Founded ClearTax, whose software covers tax filing, invoices and business credit.",
    "simplifying tax workflows",
    "how teams catch invoice errors before filing",
    "#6144dc",
  ],
  [
    "Vidit Aatrey",
    "Meesho",
    "meesho",
    "Commerce",
    "IIT Delhi",
    "Marketplaces, Consumer tech, Retail",
    "Started with local fashion discovery before moving into social commerce with Sanjeev.",
    "bringing small sellers online",
    "how new sellers get their first order",
    "#bc1775",
  ],
  [
    "Sanjeev Barnwal",
    "Meesho",
    "meesho",
    "Commerce",
    "IIT Delhi",
    "Marketplaces, Retail, E-commerce",
    "Met Vidit at IIT Delhi and co-founded Meesho, initially helping resellers run virtual stores.",
    "building a marketplace for Indian retailers",
    "how sellers manage their first catalogue",
    "#bc1775",
  ],
  [
    "Ishan Bansal",
    "Groww",
    "groww",
    "Fintech",
    "",
    "Investing, Consumer tech",
    "Co-founded Groww, a Bengaluru company focused on making financial products accessible.",
    "expanding access to financial services",
    "how customers compare investment options",
    "#008b77",
  ],
].map(
  ([name, company, id, sector, school, tags, bio, focus, question, color]) => ({
    name,
    company,
    id,
    sector,
    school,
    tags,
    bio,
    focus,
    question,
    color,
    ...metadata(id),
  }),
);
export const people = [...original, ...extra];
export type Person = (typeof people)[number];
const words = (s: string) =>
  s
    .toLowerCase()
    .split(/[,;\n]/)
    .map((x) => x.trim())
    .filter(Boolean);
export function rank(p: Profile) {
  return people
    .map((f) => {
      const tags = [f.sector, ...f.tags.split(", ")];
      const school =
        !!f.school && words(p.Education).includes(f.school.toLowerCase());
      const company = words(p.Companies).includes(f.company.toLowerCase());
      const matches = tags.filter((t) =>
        words(p.Interests + "," + p.Skills).some(
          (word) =>
            word === t.toLowerCase() ||
            (
              {
                "artificial intelligence": "ai",
                ml: "machine learning",
                "payment gateways": "payments",
                "online shopping": "e-commerce",
                "software as a service": "saas",
                "speech recognition": "speech",
                "supply chain": "logistics",
                "financial technology": "fintech",
                "stock markets": "investing",
                "rest api": "apis",
              } as Record<string, string>
            )[word] === t.toLowerCase(),
        ),
      );
      const reasons = [
        ...(school ? [f.school] : []),
        ...(company ? [f.company] : []),
        ...matches,
      ];
      return {
        ...f,
        reasons,
        schoolPoints: school ? 35 : 0,
        companyPoints: company ? 20 : 0,
        topicPoints: 15 * Math.min(3, matches.length),
        score:
          35 * Number(school) +
          20 * Number(company) +
          15 * Math.min(3, matches.length),
      };
    })
    .sort((a, b) => b.score - a.score);
}
export function draft(p: Profile, f: ReturnType<typeof rank>[number]) {
  const hook =
    f.school && f.reasons.includes(f.school)
      ? "We both have a connection to " + f.school + ". "
      : f.reasons.includes(f.company)
        ? "I previously worked at " + f.company + ". "
        : "";
  return {
    subject: f.company + " — " + f.focus,
    body:
      "Hi " +
      f.name.split(" ")[0] +
      ",\n\n" +
      hook +
      "I’m interested in your work on " +
      f.focus +
      " at " +
      f.company +
      ". " +
      p.Project +
      "\n\nI’m looking for " +
      p.Goal.replace(/[.!?]+$/, "") +
      ". Would you have 15 minutes to talk about " +
      f.question +
      " and where I could contribute?\n\nThanks,\n" +
      p.Name,
  };
}
export type Mail = {
  scheduled?: string;
  sequence?: {
    paused: boolean;
    steps: { date: string; body: string; done?: boolean }[];
  };
  reminder?: string;
  subject: string;
  body: string;
  status: string;
  date: string;
};
export type InboxMessage = {
  id: string;
  ownerId: string;
  jobId?: string;
  founderName: string;
  company: string;
  to: string;
  from: string;
  subject: string;
  body: string;
  mime: string;
  kind: "test" | "scheduled" | "followup";
  sentAt: string;
};
export type JobRecord = {
  jobId: string;
  ownerId: string;
  founderName: string;
  kind: "scheduled" | "sequence_step";
  stepIndex?: number;
  subject: string;
  body: string;
  scheduledAt: Date;
  status: "pending" | "processing" | "completed" | "cancelled" | "failed";
  attempts: number;
  maxAttempts: number;
  lastError?: string;
  lockedAt?: Date;
  completedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
};
export type StudioCard = {
  name: string;
  company: string;
  stage: string;
  date: string;
  notes: string;
};
export type StudioData = {
  cards: StudioCard[];
  customTemplate: string;
  evidence: Record<
    string,
    { links: string; signal: string; date: string; examples: string }
  >;
};
export type SessionInfo = {
  authenticated: boolean;
  isDemo: boolean;
  ownerId: string;
  name: string;
  email?: string;
  expiresAt: string;
};
export type State = {
  profile: Profile;
  mail: Record<string, Mail>;
  saved?: string[];
  inbox?: InboxMessage[];
  studio?: StudioData;
  session?: SessionInfo;
};

export const tones = ["Warm", "Direct", "Formal"];
export function rewrite(
  p: Profile,
  f: ReturnType<typeof rank>[number],
  tone: string,
  short: boolean,
  alternate: boolean,
  opening?: string,
) {
  const first = f.name.split(" ")[0];
  const greeting =
    tone === "Formal"
      ? "Dear " + f.name
      : tone === "Direct"
        ? first
        : "Hi " + first;
  const lead =
    opening ||
    (alternate
      ? "What caught my attention at " +
        f.company +
        " was your work on " +
        f.focus +
        "."
      : "Your work on " + f.focus + " at " + f.company + " caught my eye.");
  const shared = f.schoolPoints
    ? "We both have a connection to " + f.school + ". "
    : f.companyPoints
      ? "I previously worked at " + f.company + ". "
      : "";
  const request =
    tone === "Direct"
      ? "Could we talk about "
      : tone === "Formal"
        ? "Would you be available for a short conversation about "
        : "Would you have 15 minutes to chat about ";
  const goal = p.Goal.replace(/[.!?]+$/, "");
  return {
    subject:
      (alternate ? "A question for " : "Exploring ") +
      f.company +
      " — " +
      goal.slice(0, 100),
    body:
      greeting +
      ",\n\n" +
      shared +
      lead +
      "\n\n" +
      (short ? "" : p.Project + " ") +
      "I’m looking for " +
      goal +
      ". " +
      request +
      f.question +
      "?\n\n" +
      (tone === "Formal"
        ? "Kind regards"
        : tone === "Direct"
          ? "Thanks"
          : "Best") +
      ",\n" +
      p.Name,
  };
}

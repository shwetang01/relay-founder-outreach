import type { Person, Profile } from "./data";

export type BrowserAiStatus = "idle" | "loading" | "ready" | "error";

type Listener = (state: {
  status: BrowserAiStatus;
  progress: string;
  error: string;
}) => void;

const MODEL_ID = "HuggingFaceTB/SmolLM2-135M-Instruct";
const TRANSFORMERS_CDN =
  "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.0/dist/transformers.min.js";

let status: BrowserAiStatus = "idle";
let progress = "";
let error = "";
let generatorPromise: Promise<any> | null = null;
const listeners = new Set<Listener>();

function emit() {
  const snapshot = { status, progress, error };
  for (const fn of listeners) fn(snapshot);
}

export function getBrowserAiState() {
  return { status, progress, error, modelId: MODEL_ID };
}

export function subscribeBrowserAi(fn: Listener): () => void {
  listeners.add(fn);
  fn({ status, progress, error });
  return () => listeners.delete(fn);
}

export async function loadBrowserAi(): Promise<boolean> {
  if (status === "ready" && generatorPromise) return true;
  if (generatorPromise) {
    try {
      await generatorPromise;
      return status === "ready";
    } catch {
      return false;
    }
  }
  status = "loading";
  progress = "Initializing WebAssembly/WebGPU runtime…";
  error = "";
  emit();

  generatorPromise = (async () => {
    const mod: any = await import(/* @vite-ignore */ TRANSFORMERS_CDN);
    if (mod.env) {
      mod.env.allowLocalModels = false;
    }
    const device =
      typeof navigator !== "undefined" && "gpu" in navigator ? "webgpu" : "wasm";
    const pipe = await mod.pipeline("text-generation", MODEL_ID, {
      dtype: "q4",
      device,
      progress_callback: (info: any) => {
        if (info?.status === "progress" && typeof info.progress === "number") {
          progress = `Downloading ${info.file || "model"} (${Math.round(info.progress)}%)`;
          emit();
        } else if (info?.status === "ready") {
          progress = "Model ready";
          emit();
        }
      },
    }).catch(async () => {
      // Fallback to WASM if WebGPU adapter initialization fails
      return mod.pipeline("text-generation", MODEL_ID, {
        dtype: "q4",
        device: "wasm",
      });
    });
    status = "ready";
    progress = "Browser AI ready (SmolLM2-135M)";
    emit();
    return pipe;
  })().catch((err: any) => {
    status = "error";
    progress = "";
    error =
      err?.message ||
      "Browser AI unavailable on this device. Using template fallback.";
    generatorPromise = null;
    emit();
    throw err;
  });

  try {
    await generatorPromise;
    return true;
  } catch {
    return false;
  }
}

export async function generateOpeningInBrowser(
  p: Profile,
  f: Person,
  tone: string,
  short: boolean,
): Promise<string | null> {
  if (status !== "ready" || !generatorPromise) return null;
  try {
    const pipe = await generatorPromise;
    const messages = [
      {
        role: "system",
        content:
          "Write only the opening of a student email to a startup founder. No greeting, no subject, no placeholders, no signature. Never claim prior contact or invent facts. Write in first person.",
      },
      {
        role: "user",
        content:
          `Write ${short ? "one concise sentence" : "one or two sentences"} in a ${tone.toLowerCase()} tone expressing interest in ${f.company} and its work on ${f.focus}. Applicant interests: ${p.Interests.slice(0, 140)}. Start with I.`,
      },
    ];
    const out = await pipe(messages, {
      max_new_tokens: 80,
      temperature: 0.65,
      do_sample: true,
    });
    const text =
      out?.[0]?.generated_text?.at?.(-1)?.content ||
      (typeof out?.[0]?.generated_text === "string"
        ? out[0].generated_text
        : "");
    const clean = String(text)
      .trim()
      .replace(/^["“]|["”]$/g, "")
      .split(/\n/)[0]
      .trim();
    return clean.length >= 20 &&
      clean.length <= 420 &&
      /[.!?]$/.test(clean) &&
      !/[\[\]<>@]|dear |subject:|https?:/i.test(clean)
      ? clean
      : null;
  } catch {
    return null;
  }
}

export async function coachInBrowser(task: string): Promise<string | null> {
  if (status !== "ready" || !generatorPromise) return null;
  try {
    const pipe = await generatorPromise;
    const messages = [
      {
        role: "system",
        content:
          "Career coach for software engineering internship outreach. Be concise and factual.",
      },
      { role: "user", content: task.slice(0, 1400) },
    ];
    const out = await pipe(messages, {
      max_new_tokens: 140,
      temperature: 0.6,
      do_sample: true,
    });
    const text = out?.[0]?.generated_text?.at?.(-1)?.content;
    return typeof text === "string" && text.trim() ? text.trim() : null;
  } catch {
    return null;
  }
}

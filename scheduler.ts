import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import nodemailer from "nodemailer";
import { people, type JobRecord } from "./data";
import { DEMO_TTL_MS } from "./auth";
import type { InboxDoc, RelayStore, WorkspaceDoc } from "./db";

export async function buildMimeMessage(params: {
  subject: string;
  body: string;
  founderName: string;
  company: string;
}): Promise<string> {
  const result = await nodemailer
    .createTransport({ streamTransport: true, buffer: true })
    .sendMail({
      from: "me@relay.test",
      to: "inbox@relay.test",
      subject: params.subject,
      text: params.body,
      headers: {
        "X-Relay-Simulated": "true",
        "X-Relay-Target-Founder": params.founderName,
        "X-Relay-Target-Company": params.company,
      },
    });
  return result.message.toString("utf8");
}

export async function deliverSimulatedEmail(params: {
  store: RelayStore;
  ownerId: string;
  isDemo: boolean;
  founderName: string;
  subject: string;
  body: string;
  kind: "test" | "scheduled" | "followup";
  jobId?: string;
  localEmlFolder?: string;
  localEmlSuffix?: string;
}): Promise<boolean> {
  const person = people.find((f) => f.name === params.founderName);
  const company = person?.company || "Unknown";
  const mime = await buildMimeMessage({
    subject: params.subject,
    body: params.body,
    founderName: params.founderName,
    company,
  });

  const now = new Date();
  const inboxDoc: InboxDoc = {
    id: randomUUID(),
    ownerId: params.ownerId,
    ...(params.jobId ? { jobId: params.jobId } : {}),
    founderName: params.founderName,
    company,
    to: "inbox@relay.test",
    from: "me@relay.test",
    subject: params.subject,
    body: params.body,
    mime,
    kind: params.kind,
    sentAt: now.toISOString(),
    ...(params.isDemo
      ? { expiresAt: new Date(now.getTime() + DEMO_TTL_MS) }
      : {}),
  };

  const inserted = await params.store.recordInboxMessage(inboxDoc);
  if (inserted && params.localEmlFolder) {
    const safeName = params.founderName.replace(/[^a-zA-Z0-9 ._-]/g, "_");
    const suffix = params.localEmlSuffix ? `-${params.localEmlSuffix}` : "";
    await writeFile(
      `${params.localEmlFolder}/${safeName}${suffix}.eml`,
      mime,
      "utf8",
    ).catch(() => {});
  }
  return inserted;
}

export async function scheduleTestJob(
  store: RelayStore,
  params: {
    ownerId: string;
    founderName: string;
    subject: string;
    body: string;
    scheduledAt: Date;
  },
): Promise<JobRecord> {
  await store.cancelFounderJobs(
    params.ownerId,
    params.founderName,
    "scheduled",
  );
  const now = new Date();
  const job: JobRecord = {
    jobId: `sched:${params.ownerId}:${params.founderName}:${randomUUID()}`,
    ownerId: params.ownerId,
    founderName: params.founderName,
    kind: "scheduled",
    subject: params.subject,
    body: params.body,
    scheduledAt: params.scheduledAt,
    status: "pending",
    attempts: 0,
    maxAttempts: 3,
    createdAt: now,
    updatedAt: now,
  };
  await store.upsertJob(job);
  return job;
}

export async function scheduleSequenceJobs(
  store: RelayStore,
  params: {
    ownerId: string;
    founderName: string;
    subject: string;
    steps: { date: string; body: string; done?: boolean }[];
  },
): Promise<void> {
  await store.cancelFounderJobs(
    params.ownerId,
    params.founderName,
    "sequence_step",
  );
  const now = new Date();
  for (let i = 0; i < params.steps.length; i++) {
    const step = params.steps[i];
    if (step.done) continue;
    const job: JobRecord = {
      jobId: `seq:${params.ownerId}:${params.founderName}:${i}:${randomUUID()}`,
      ownerId: params.ownerId,
      founderName: params.founderName,
      kind: "sequence_step",
      stepIndex: i,
      subject: `Re: ${params.subject}`,
      body: step.body,
      scheduledAt: new Date(step.date),
      status: "pending",
      attempts: 0,
      maxAttempts: 3,
      createdAt: now,
      updatedAt: now,
    };
    await store.upsertJob(job);
  }
}

async function executeClaimedJob(
  store: RelayStore,
  job: JobRecord,
  localEmlFolder?: string,
): Promise<void> {
  await store.withWorkspaceLock(job.ownerId, async () => {
    const ws: WorkspaceDoc = await store.getOrCreateWorkspace(
      job.ownerId,
      job.ownerId.startsWith("demo_"),
    );
    const mail = ws.mail[job.founderName];

    if (job.kind === "scheduled") {
      if (
        !mail ||
        mail.status !== "Scheduled" ||
        !people.some((p) => p.name === job.founderName)
      ) {
        await store.completeJob(job.jobId);
        return;
      }

      await deliverSimulatedEmail({
        store,
        ownerId: job.ownerId,
        isDemo: ws.isDemo,
        founderName: job.founderName,
        subject: mail.subject,
        body: mail.body,
        kind: "scheduled",
        jobId: job.jobId,
        localEmlFolder,
      });

      ws.mail[job.founderName] = {
        subject: mail.subject,
        body: mail.body,
        status: "Test sent",
        date: new Date().toISOString(),
      };
      await store.saveWorkspace(ws);
      await store.completeJob(job.jobId);
      return;
    }

    // sequence_step
    const stepIdx = job.stepIndex ?? -1;
    if (
      !mail ||
      !mail.sequence ||
      mail.sequence.paused ||
      !["Test sent", "Follow up"].includes(mail.status) ||
      stepIdx < 0 ||
      stepIdx >= mail.sequence.steps.length ||
      mail.sequence.steps[stepIdx].done
    ) {
      await store.completeJob(job.jobId);
      return;
    }

    await deliverSimulatedEmail({
      store,
      ownerId: job.ownerId,
      isDemo: ws.isDemo,
      founderName: job.founderName,
      subject: `Re: ${mail.subject}`,
      body: mail.sequence.steps[stepIdx].body,
      kind: "followup",
      jobId: job.jobId,
      localEmlFolder,
      localEmlSuffix: `follow-${stepIdx}`,
    });

    mail.sequence.steps[stepIdx].done = true;
    mail.date = new Date().toISOString();
    await store.saveWorkspace(ws);
    await store.completeJob(job.jobId);
  });
}

let globalProcessing = false;

export async function processDueJobs(
  store: RelayStore,
  options?: { ownerId?: string; localEmlFolder?: string; maxBatch?: number },
): Promise<number> {
  if (globalProcessing && !options?.ownerId) return 0;
  if (!options?.ownerId) globalProcessing = true;
  let processed = 0;
  const maxBatch = options?.maxBatch ?? 25;
  try {
    for (let i = 0; i < maxBatch; i++) {
      const job = await store.claimNextDueJob(options?.ownerId);
      if (!job) break;
      try {
        await executeClaimedJob(store, job, options?.localEmlFolder);
        processed++;
      } catch (err: any) {
        await store.retryOrFailJob(
          job,
          err?.message || "Job execution error",
        );
      }
    }
  } finally {
    if (!options?.ownerId) globalProcessing = false;
  }
  return processed;
}

import { MongoClient, type Collection, type Db } from "mongodb";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import {
  people,
  sample,
  type InboxMessage,
  type JobRecord,
  type Mail,
  type Profile,
  type StudioData,
} from "./data";
import { contact } from "./directory";

export type UserDoc = {
  userId: string;
  email: string;
  name: string;
  passwordHash: string;
  createdAt: Date;
  updatedAt: Date;
};

export type SessionDoc = {
  tokenHash: string;
  ownerId: string;
  isDemo: boolean;
  name: string;
  email?: string;
  expiresAt: Date;
  createdAt: Date;
};

export type WorkspaceDoc = {
  ownerId: string;
  isDemo: boolean;
  profile: Profile;
  mail: Record<string, Mail>;
  saved: string[];
  studio: StudioData;
  updatedAt: Date;
  expiresAt?: Date;
};

export type InboxDoc = InboxMessage & {
  expiresAt?: Date;
};

type JsonSnapshot = {
  users: UserDoc[];
  sessions: SessionDoc[];
  workspaces: WorkspaceDoc[];
  jobs: JobRecord[];
  inbox: InboxDoc[];
};

const EMPTY_STUDIO: StudioData = {
  cards: [],
  customTemplate: "",
  evidence: {},
};

export function defaultWorkspace(
  ownerId: string,
  isDemo: boolean,
  expiresAt?: Date,
): WorkspaceDoc {
  return {
    ownerId,
    isDemo,
    profile: structuredClone(sample),
    mail: {},
    saved: [],
    studio: structuredClone(EMPTY_STUDIO),
    updatedAt: new Date(),
    ...(expiresAt ? { expiresAt } : {}),
  };
}

export class RelayStore {
  private client: MongoClient | null = null;
  private database: Db | null = null;
  private usersCol: Collection<UserDoc> | null = null;
  private sessionsCol: Collection<SessionDoc> | null = null;
  private workspacesCol: Collection<WorkspaceDoc> | null = null;
  private jobsCol: Collection<JobRecord> | null = null;
  private inboxCol: Collection<InboxDoc> | null = null;
  private foundersCol: Collection<Record<string, unknown>> | null = null;

  private jsonPath = "";
  private jsonData: JsonSnapshot = {
    users: [],
    sessions: [],
    workspaces: [],
    jobs: [],
    inbox: [],
  };
  private jsonWriteChain = Promise.resolve();
  private workspaceLocks = new Map<string, Promise<unknown>>();
  private seededCount = 0;

  async init(options: {
    mongoUri?: string;
    dbName: string;
    folder: string;
  }): Promise<void> {
    this.jsonPath = `${options.folder}/store.json`;
    await mkdir(options.folder, { recursive: true });

    if (options.mongoUri) {
      this.client = new MongoClient(options.mongoUri, {
        serverSelectionTimeoutMS: 8000,
        maxPoolSize: 15,
      });
      await this.client.connect();
      this.database = this.client.db(options.dbName);
      await this.database.command({ ping: 1 });

      this.usersCol = this.database.collection<UserDoc>("users");
      this.sessionsCol = this.database.collection<SessionDoc>("sessions");
      this.workspacesCol = this.database.collection<WorkspaceDoc>("workspaces");
      this.jobsCol = this.database.collection<JobRecord>("jobs");
      this.inboxCol = this.database.collection<InboxDoc>("inbox");
      this.foundersCol = this.database.collection("founders");

      await this.ensureIndexes();
      await this.seedFounders();
      return;
    }

    try {
      const raw = await readFile(this.jsonPath, "utf8");
      const parsed = JSON.parse(raw) as Partial<JsonSnapshot>;
      this.jsonData = {
        users: (parsed.users ?? []).map((u) => ({
          ...u,
          createdAt: new Date(u.createdAt),
          updatedAt: new Date(u.updatedAt),
        })),
        sessions: (parsed.sessions ?? []).map((s) => ({
          ...s,
          createdAt: new Date(s.createdAt),
          expiresAt: new Date(s.expiresAt),
        })),
        workspaces: (parsed.workspaces ?? []).map((w) => ({
          ...w,
          updatedAt: new Date(w.updatedAt),
          ...(w.expiresAt ? { expiresAt: new Date(w.expiresAt) } : {}),
        })),
        jobs: (parsed.jobs ?? []).map((j) => ({
          ...j,
          scheduledAt: new Date(j.scheduledAt),
          createdAt: new Date(j.createdAt),
          updatedAt: new Date(j.updatedAt),
          ...(j.lockedAt ? { lockedAt: new Date(j.lockedAt) } : {}),
          ...(j.completedAt ? { completedAt: new Date(j.completedAt) } : {}),
        })),
        inbox: (parsed.inbox ?? []).map((m) => ({
          ...m,
          ...(m.expiresAt ? { expiresAt: new Date(m.expiresAt) } : {}),
        })),
      };
    } catch (e: any) {
      if (e?.code !== "ENOENT") throw e;
    }
    this.seededCount = people.length;
  }

  private async ensureIndexes(): Promise<void> {
    if (!this.database) return;
    await Promise.all([
      this.foundersCol!.createIndex({ name: 1 }, { unique: true }),
      this.foundersCol!.createIndex({ domain: 1 }),
      this.usersCol!.createIndex({ email: 1 }, { unique: true }),
      this.usersCol!.createIndex({ userId: 1 }, { unique: true }),
      this.sessionsCol!.createIndex({ tokenHash: 1 }, { unique: true }),
      this.sessionsCol!.createIndex(
        { expiresAt: 1 },
        { expireAfterSeconds: 0 },
      ),
      this.workspacesCol!.createIndex({ ownerId: 1 }, { unique: true }),
      this.workspacesCol!.createIndex(
        { expiresAt: 1 },
        { expireAfterSeconds: 0 },
      ),
      this.jobsCol!.createIndex({ jobId: 1 }, { unique: true }),
      this.jobsCol!.createIndex({ status: 1, scheduledAt: 1 }),
      this.jobsCol!.createIndex({ ownerId: 1, founderName: 1 }),
      this.inboxCol!.createIndex({ ownerId: 1, sentAt: -1 }),
      this.inboxCol!.createIndex(
        { jobId: 1 },
        { unique: true, sparse: true },
      ),
      this.inboxCol!.createIndex(
        { expiresAt: 1 },
        { expireAfterSeconds: 0 },
      ),
    ]);
  }

  private async seedFounders(): Promise<void> {
    if (!this.foundersCol) return;
    const ops = people.map((person) => {
      const c = contact(person);
      return {
        updateOne: {
          filter: { name: person.name },
          update: {
            $set: {
              ...person,
              contactAddress: c.address,
              contactConfidence: c.confidence,
              contactPublished: c.published,
              seededAt: new Date(),
            },
          },
          upsert: true,
        },
      };
    });
    if (ops.length) {
      await this.foundersCol.bulkWrite(ops, { ordered: false });
    }
    this.seededCount = await this.foundersCol.countDocuments();
  }

  private async flushJson(): Promise<void> {
    if (this.database) return;
    const payload = JSON.stringify(this.jsonData);
    this.jsonWriteChain = this.jsonWriteChain.then(async () => {
      const tmp = `${this.jsonPath}.${process.pid}.tmp`;
      await writeFile(tmp, payload, "utf8");
      await rename(tmp, this.jsonPath);
    });
    await this.jsonWriteChain;
  }

  private pruneExpiredJson(): void {
    const now = Date.now();
    this.jsonData.sessions = this.jsonData.sessions.filter(
      (s) => s.expiresAt.getTime() > now,
    );
    const expiredDemoOwners = new Set(
      this.jsonData.workspaces
        .filter((w) => w.expiresAt && w.expiresAt.getTime() <= now)
        .map((w) => w.ownerId),
    );
    if (expiredDemoOwners.size > 0) {
      this.jsonData.workspaces = this.jsonData.workspaces.filter(
        (w) => !expiredDemoOwners.has(w.ownerId),
      );
      this.jsonData.jobs = this.jsonData.jobs.filter(
        (j) => !expiredDemoOwners.has(j.ownerId),
      );
      this.jsonData.inbox = this.jsonData.inbox.filter(
        (m) => !expiredDemoOwners.has(m.ownerId),
      );
    }
  }

  isMongo(): boolean {
    return !!this.database;
  }

  async getHealth(): Promise<{
    storage: "mongodb" | "json";
    ok: boolean;
    foundersCount: number;
  }> {
    if (this.database) {
      try {
        await this.database.command({ ping: 1 });
        return {
          storage: "mongodb",
          ok: true,
          foundersCount: this.seededCount,
        };
      } catch {
        return {
          storage: "mongodb",
          ok: false,
          foundersCount: this.seededCount,
        };
      }
    }
    return {
      storage: "json",
      ok: true,
      foundersCount: this.seededCount,
    };
  }

  async close(): Promise<void> {
    await this.jsonWriteChain.catch(() => {});
    if (this.client) {
      await this.client.close();
      this.client = null;
      this.database = null;
    }
  }

  // Serializes mutations per workspace so concurrent requests cannot race
  withWorkspaceLock<T>(ownerId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.workspaceLocks.get(ownerId) ?? Promise.resolve();
    const next = prev.catch(() => {}).then(fn);
    const tail = next.then(
      () => {},
      () => {},
    );
    this.workspaceLocks.set(ownerId, tail);
    tail.finally(() => {
      if (this.workspaceLocks.get(ownerId) === tail) {
        this.workspaceLocks.delete(ownerId);
      }
    });
    return next;
  }

  async findUserByEmail(email: string): Promise<UserDoc | null> {
    const normalized = email.trim().toLowerCase();
    if (this.usersCol) {
      return this.usersCol.findOne({ email: normalized });
    }
    return (
      this.jsonData.users.find((u) => u.email === normalized) ?? null
    );
  }

  async createUser(user: UserDoc): Promise<void> {
    if (this.usersCol) {
      await this.usersCol.insertOne(user);
      return;
    }
    if (this.jsonData.users.some((u) => u.email === user.email)) {
      const err: any = new Error("Duplicate email");
      err.code = 11000;
      throw err;
    }
    this.jsonData.users.push(user);
    await this.flushJson();
  }

  async createSession(session: SessionDoc): Promise<void> {
    if (this.sessionsCol) {
      await this.sessionsCol.insertOne(session);
      return;
    }
    this.pruneExpiredJson();
    this.jsonData.sessions.push(session);
    await this.flushJson();
  }

  async findSession(tokenHash: string): Promise<SessionDoc | null> {
    if (this.sessionsCol) {
      const doc = await this.sessionsCol.findOne({
        tokenHash,
        expiresAt: { $gt: new Date() },
      });
      return doc;
    }
    this.pruneExpiredJson();
    return (
      this.jsonData.sessions.find(
        (s) => s.tokenHash === tokenHash && s.expiresAt.getTime() > Date.now(),
      ) ?? null
    );
  }

  async deleteSession(tokenHash: string): Promise<void> {
    if (this.sessionsCol) {
      await this.sessionsCol.deleteOne({ tokenHash });
      return;
    }
    this.jsonData.sessions = this.jsonData.sessions.filter(
      (s) => s.tokenHash !== tokenHash,
    );
    await this.flushJson();
  }

  async getOrCreateWorkspace(
    ownerId: string,
    isDemo: boolean,
    expiresAt?: Date,
  ): Promise<WorkspaceDoc> {
    if (this.workspacesCol) {
      const existing = await this.workspacesCol.findOne({ ownerId });
      if (existing) {
        return {
          ...existing,
          saved: existing.saved ?? [],
          studio: existing.studio ?? structuredClone(EMPTY_STUDIO),
        };
      }
      const created = defaultWorkspace(ownerId, isDemo, expiresAt);
      await this.workspacesCol.updateOne(
        { ownerId },
        { $setOnInsert: created },
        { upsert: true },
      );
      return (await this.workspacesCol.findOne({ ownerId })) ?? created;
    }

    this.pruneExpiredJson();
    const existing = this.jsonData.workspaces.find(
      (w) => w.ownerId === ownerId,
    );
    if (existing) return structuredClone(existing);
    const created = defaultWorkspace(ownerId, isDemo, expiresAt);
    this.jsonData.workspaces.push(structuredClone(created));
    await this.flushJson();
    return created;
  }

  async saveWorkspace(doc: WorkspaceDoc): Promise<void> {
    const updated: WorkspaceDoc = {
      ...doc,
      updatedAt: new Date(),
    };
    if (this.workspacesCol) {
      await this.workspacesCol.replaceOne({ ownerId: doc.ownerId }, updated, {
        upsert: true,
      });
      return;
    }
    const idx = this.jsonData.workspaces.findIndex(
      (w) => w.ownerId === doc.ownerId,
    );
    if (idx >= 0) this.jsonData.workspaces[idx] = structuredClone(updated);
    else this.jsonData.workspaces.push(structuredClone(updated));
    await this.flushJson();
  }

  async upsertJob(job: JobRecord): Promise<void> {
    if (this.jobsCol) {
      await this.jobsCol.replaceOne({ jobId: job.jobId }, job, {
        upsert: true,
      });
      return;
    }
    const idx = this.jsonData.jobs.findIndex((j) => j.jobId === job.jobId);
    if (idx >= 0) this.jsonData.jobs[idx] = { ...job };
    else this.jsonData.jobs.push({ ...job });
    await this.flushJson();
  }

  async cancelFounderJobs(
    ownerId: string,
    founderName: string,
    kind?: "scheduled" | "sequence_step",
  ): Promise<void> {
    const now = new Date();
    if (this.jobsCol) {
      await this.jobsCol.updateMany(
        {
          ownerId,
          founderName,
          ...(kind ? { kind } : {}),
          status: { $in: ["pending", "processing"] },
        },
        { $set: { status: "cancelled", updatedAt: now } },
      );
      return;
    }
    let changed = false;
    for (const j of this.jsonData.jobs) {
      if (
        j.ownerId === ownerId &&
        j.founderName === founderName &&
        (!kind || j.kind === kind) &&
        (j.status === "pending" || j.status === "processing")
      ) {
        j.status = "cancelled";
        j.updatedAt = now;
        changed = true;
      }
    }
    if (changed) await this.flushJson();
  }

  async claimNextDueJob(ownerId?: string): Promise<JobRecord | null> {
    const now = new Date();
    const staleBefore = new Date(now.getTime() - 60_000);
    if (this.jobsCol) {
      const filter: Record<string, unknown> = {
        ...(ownerId ? { ownerId } : {}),
        $or: [
          { status: "pending", scheduledAt: { $lte: now } },
          { status: "processing", lockedAt: { $lte: staleBefore } },
        ],
      };
      return this.jobsCol.findOneAndUpdate(
        filter,
        {
          $set: { status: "processing", lockedAt: now, updatedAt: now },
          $inc: { attempts: 1 },
        },
        {
          sort: { scheduledAt: 1 },
          returnDocument: "after",
        },
      );
    }

    const candidates = this.jsonData.jobs
      .filter(
        (j) =>
          (!ownerId || j.ownerId === ownerId) &&
          ((j.status === "pending" && j.scheduledAt.getTime() <= now.getTime()) ||
            (j.status === "processing" &&
              j.lockedAt &&
              j.lockedAt.getTime() <= staleBefore.getTime())),
      )
      .sort((a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime());

    const job = candidates[0];
    if (!job) return null;
    job.status = "processing";
    job.lockedAt = now;
    job.updatedAt = now;
    job.attempts += 1;
    await this.flushJson();
    return { ...job };
  }

  async completeJob(jobId: string): Promise<void> {
    const now = new Date();
    if (this.jobsCol) {
      await this.jobsCol.updateOne(
        { jobId },
        {
          $set: {
            status: "completed",
            completedAt: now,
            updatedAt: now,
          },
          $unset: { lockedAt: "" },
        },
      );
      return;
    }
    const job = this.jsonData.jobs.find((j) => j.jobId === jobId);
    if (job) {
      job.status = "completed";
      job.completedAt = now;
      job.updatedAt = now;
      delete job.lockedAt;
      await this.flushJson();
    }
  }

  async retryOrFailJob(job: JobRecord, errorMessage: string): Promise<void> {
    const now = new Date();
    const shouldRetry = job.attempts < job.maxAttempts;
    const nextAt = new Date(now.getTime() + 5000 * Math.max(1, job.attempts));
    if (this.jobsCol) {
      await this.jobsCol.updateOne(
        { jobId: job.jobId },
        {
          $set: {
            status: shouldRetry ? "pending" : "failed",
            scheduledAt: shouldRetry ? nextAt : job.scheduledAt,
            lastError: errorMessage.slice(0, 500),
            updatedAt: now,
          },
          $unset: { lockedAt: "" },
        },
      );
      return;
    }
    const found = this.jsonData.jobs.find((j) => j.jobId === job.jobId);
    if (found) {
      found.status = shouldRetry ? "pending" : "failed";
      if (shouldRetry) found.scheduledAt = nextAt;
      found.lastError = errorMessage.slice(0, 500);
      found.updatedAt = now;
      delete found.lockedAt;
      await this.flushJson();
    }
  }

  async recordInboxMessage(msg: InboxDoc): Promise<boolean> {
    if (this.inboxCol) {
      try {
        await this.inboxCol.insertOne(msg);
        return true;
      } catch (e: any) {
        if (e?.code === 11000) return false;
        throw e;
      }
    }
    if (
      msg.jobId &&
      this.jsonData.inbox.some((existing) => existing.jobId === msg.jobId)
    ) {
      return false;
    }
    this.jsonData.inbox.unshift({ ...msg });
    if (this.jsonData.inbox.length > 5000) {
      this.jsonData.inbox = this.jsonData.inbox.slice(0, 5000);
    }
    await this.flushJson();
    return true;
  }

  async listInbox(ownerId: string, limit = 100): Promise<InboxMessage[]> {
    if (this.inboxCol) {
      const docs = await this.inboxCol
        .find({ ownerId }, { projection: { _id: 0, expiresAt: 0 } })
        .sort({ sentAt: -1 })
        .limit(limit)
        .toArray();
      return docs as InboxMessage[];
    }
    return this.jsonData.inbox
      .filter((m) => m.ownerId === ownerId)
      .sort((a, b) => b.sentAt.localeCompare(a.sentAt))
      .slice(0, limit)
      .map(({ expiresAt: _expires, ...rest }) => rest);
  }
}

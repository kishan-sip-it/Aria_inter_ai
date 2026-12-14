import fs from 'fs';
import path from 'path';
import { neon, NeonQueryFunction } from '@neondatabase/serverless';
import { InterviewSession, ConversationMessage } from './types';

// Storage backend:
// - DATABASE_URL set (e.g. on Vercel with Neon) -> Postgres
// - otherwise -> local JSON file at data/interviews.json (local dev)

function databaseUrl(): string | undefined {
  return process.env.DATABASE_URL || undefined;
}

// ─── Postgres backend ───────────────────────────────────────────────

let sqlClient: NeonQueryFunction<false, false> | null = null;
let schemaReady: Promise<void> | null = null;

function sql(): NeonQueryFunction<false, false> {
  if (!sqlClient) sqlClient = neon(databaseUrl() as string);
  return sqlClient;
}

function ensureSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = (async () => {
      const q = sql();
      await q`CREATE TABLE IF NOT EXISTS interviews (
        id TEXT PRIMARY KEY,
        original_session_id TEXT,
        data JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`;
      await q`CREATE INDEX IF NOT EXISTS interviews_original_session_id_idx ON interviews (original_session_id)`;
      await q`CREATE TABLE IF NOT EXISTS conversation_messages (
        id BIGSERIAL PRIMARY KEY,
        session_id TEXT NOT NULL,
        message JSONB NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`;
      await q`CREATE INDEX IF NOT EXISTS conversation_messages_session_id_idx ON conversation_messages (session_id, id)`;
    })().catch((err) => {
      schemaReady = null;
      throw err;
    });
  }
  return schemaReady;
}

// ─── JSON file backend ──────────────────────────────────────────────

const DATA_DIR = path.join(__dirname, '../../data');
const DB_FILE = path.join(DATA_DIR, 'interviews.json');

interface DbStore {
  interviews: Record<string, InterviewSession>;
  conversations: Record<string, ConversationMessage[]>;
}

let store: DbStore | null = null;

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function load(): DbStore {
  ensureDataDir();
  if (!fs.existsSync(DB_FILE)) {
    return { interviews: {}, conversations: {} };
  }
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf-8');
    return JSON.parse(raw);
  } catch {
    return { interviews: {}, conversations: {} };
  }
}

function fileStore(): DbStore {
  if (!store) store = load();
  return store;
}

function save(): void {
  ensureDataDir();
  fs.writeFileSync(DB_FILE, JSON.stringify(fileStore(), null, 2), 'utf-8');
}

// ─── Public API ─────────────────────────────────────────────────────

/** Checks the storage backend is reachable (used by /api/health). */
export async function dbPing(): Promise<'postgres' | 'file'> {
  if (databaseUrl()) {
    await ensureSchema();
    await sql()`SELECT 1`;
    return 'postgres';
  }
  fileStore();
  return 'file';
}

export async function dbGet(id: string): Promise<InterviewSession | null> {
  if (databaseUrl()) {
    await ensureSchema();
    const rows = await sql()`SELECT data FROM interviews WHERE id = ${id}`;
    return rows.length ? (rows[0].data as InterviewSession) : null;
  }
  if (!fileStore().interviews[id]) {
    store = load();
  }
  return fileStore().interviews[id] || null;
}

export async function dbSet(session: InterviewSession): Promise<void> {
  if (databaseUrl()) {
    await ensureSchema();
    await sql()`INSERT INTO interviews (id, original_session_id, data, updated_at)
      VALUES (${session.id}, ${session.originalSessionId ?? null}, ${JSON.stringify(session)}::jsonb, now())
      ON CONFLICT (id) DO UPDATE SET
        original_session_id = EXCLUDED.original_session_id,
        data = EXCLUDED.data,
        updated_at = now()`;
    return;
  }
  fileStore().interviews[session.id] = session;
  save();
}

export async function dbGetConversation(id: string): Promise<ConversationMessage[]> {
  if (databaseUrl()) {
    await ensureSchema();
    const rows = await sql()`SELECT message FROM conversation_messages WHERE session_id = ${id} ORDER BY id`;
    return rows.map((r) => r.message as ConversationMessage);
  }
  return fileStore().conversations[id] || [];
}

export async function dbAppendConversation(id: string, msg: ConversationMessage): Promise<void> {
  if (databaseUrl()) {
    await ensureSchema();
    await sql()`INSERT INTO conversation_messages (session_id, message) VALUES (${id}, ${JSON.stringify(msg)}::jsonb)`;
    return;
  }
  const s = fileStore();
  if (!s.conversations[id]) s.conversations[id] = [];
  s.conversations[id].push(msg);
  save();
}

/** All sessions in one retry family: the root session and its retries. */
export async function dbFindFamily(rootId: string): Promise<InterviewSession[]> {
  if (databaseUrl()) {
    await ensureSchema();
    const rows = await sql()`SELECT data FROM interviews WHERE id = ${rootId} OR original_session_id = ${rootId}`;
    return rows.map((r) => r.data as InterviewSession);
  }
  return Object.values(fileStore().interviews).filter(
    (s) => s.id === rootId || s.originalSessionId === rootId,
  );
}

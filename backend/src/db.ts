import fs from 'fs';
import path from 'path';
import { InterviewSession, ConversationMessage } from './types';

const DATA_DIR = path.join(__dirname, '../../data');
const DB_FILE = path.join(DATA_DIR, 'interviews.json');

interface DbStore {
  interviews: Record<string, InterviewSession>;
  conversations: Record<string, ConversationMessage[]>;
}

let store: DbStore = { interviews: {}, conversations: {} };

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

function save(): void {
  ensureDataDir();
  fs.writeFileSync(DB_FILE, JSON.stringify(store, null, 2), 'utf-8');
}

// Initialize store on module load
store = load();

export function dbGet(id: string): InterviewSession | null {
  if (!store.interviews[id]) {
    store = load();
  }
  return store.interviews[id] || null;
}

export function dbSet(session: InterviewSession): void {
  store.interviews[session.id] = session;
  save();
}

export function dbGetConversation(id: string): ConversationMessage[] {
  return store.conversations[id] || [];
}

export function dbAppendConversation(id: string, msg: ConversationMessage): void {
  if (!store.conversations[id]) store.conversations[id] = [];
  store.conversations[id].push(msg);
  save();
}

export function dbFind(predicate: (s: InterviewSession) => boolean): InterviewSession[] {
  return Object.values(store.interviews).filter(predicate);
}

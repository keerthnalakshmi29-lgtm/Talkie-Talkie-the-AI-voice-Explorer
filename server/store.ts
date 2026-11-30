import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export interface StoredUser {
  id: string;
  fullName: string;
  email: string;
  city: string;
  passwordHash: string;
  salt: string;
  role: 'user' | 'admin';
  createdAt: string;
  lastActiveAt: string;
}

export interface SearchLogEntry {
  id: string;
  userId: string;
  category: string;
  city: string;
  inputMode: 'voice' | 'text';
  resultCount: number;
  createdAt: string;
}

export interface FeatureUsageStats {
  voiceConversations: number;
  placeDiscovery: number;
  placeDetailsViews: number;
  mapRoutesViewed: number;
  externalMapsOpened: number;
}

export interface AggregatedErrorEntry {
  source: string;
  message: string;
  count: number;
  lastOccurredAt: string;
}

export interface AdminSetupState {
  adminClaimedHash: string | null;
  adminSalt: string | null;
}

export interface DatabaseSchema {
  users: StoredUser[];
  searchLogs: SearchLogEntry[];
  featureUsage: FeatureUsageStats;
  errorLogs: AggregatedErrorEntry[];
  adminSetup: AdminSetupState;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'talkie_db.json');

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function getDefaultDb(): DatabaseSchema {
  return {
    users: [],
    searchLogs: [],
    featureUsage: {
      voiceConversations: 0,
      placeDiscovery: 0,
      placeDetailsViews: 0,
      mapRoutesViewed: 0,
      externalMapsOpened: 0,
    },
    errorLogs: [],
    adminSetup: {
      adminClaimedHash: null,
      adminSalt: null,
    },
  };
}

let memoryCache: DatabaseSchema | null = null;

export function loadDb(): DatabaseSchema {
  if (memoryCache) {
    return memoryCache;
  }
  ensureDataDir();
  if (!fs.existsSync(DB_PATH)) {
    const initial = getDefaultDb();
    saveDb(initial);
    memoryCache = initial;
    return initial;
  }
  try {
    const raw = fs.readFileSync(DB_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<DatabaseSchema>;
    const defaults = getDefaultDb();
    memoryCache = {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      searchLogs: Array.isArray(parsed.searchLogs)
        ? parsed.searchLogs.map((s) => ({
            ...s,
            inputMode: s.inputMode === 'voice' ? 'voice' : 'text',
          }))
        : [],
      featureUsage: { ...defaults.featureUsage, ...(parsed.featureUsage || {}) },
      errorLogs: Array.isArray(parsed.errorLogs) ? parsed.errorLogs : [],
      adminSetup: { ...defaults.adminSetup, ...(parsed.adminSetup || {}) },
    };
    return memoryCache;
  } catch {
    const initial = getDefaultDb();
    saveDb(initial);
    memoryCache = initial;
    return initial;
  }
}

export function saveDb(db: DatabaseSchema): void {
  ensureDataDir();
  memoryCache = db;
  const tmpPath = path.join(
    DATA_DIR,
    `talkie_db.${crypto.randomBytes(6).toString('hex')}.tmp`
  );
  fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmpPath, DB_PATH);
}

export function recordAggregateError(source: string, rawMessage: string): void {
  const cleanSource = source.slice(0, 40);
  const cleanMessage = rawMessage
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
    .slice(0, 140);

  const db = loadDb();
  const existing = db.errorLogs.find(
    (e) => e.source === cleanSource && e.message === cleanMessage
  );
  const now = new Date().toISOString();
  if (existing) {
    existing.count += 1;
    existing.lastOccurredAt = now;
  } else {
    db.errorLogs.unshift({
      source: cleanSource,
      message: cleanMessage,
      count: 1,
      lastOccurredAt: now,
    });
    if (db.errorLogs.length > 30) {
      db.errorLogs = db.errorLogs.slice(0, 30);
    }
  }
  saveDb(db);
}

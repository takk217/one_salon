import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

/**
 * SQLite の接続とテーブル。
 * カルテやスタッフの記録は、モックと同じ「1件＝1つのJSON」の形で docs テーブルに入れています。
 * あとで Postgres などに移すときは、このファイルと src/lib/docs.ts を差し替えます。
 */

const SCHEMA_VERSION = 4;

const MIGRATIONS: Record<number, string> = {
  1: `
    CREATE TABLE salons (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL
    );
    CREATE TABLE users (
      id TEXT PRIMARY KEY,
      salon_id TEXT NOT NULL REFERENCES salons(id) ON DELETE CASCADE,
      email TEXT NOT NULL UNIQUE,
      role TEXT NOT NULL CHECK (role IN ('owner', 'staff')),
      created_at INTEGER NOT NULL,
      last_login_at INTEGER
    );
    CREATE TABLE login_codes (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      link_hash TEXT NOT NULL UNIQUE,
      attempts INTEGER NOT NULL DEFAULT 0,
      expires_at INTEGER NOT NULL,
      used_at INTEGER,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX login_codes_email ON login_codes(email, created_at);
    CREATE TABLE sessions (
      id_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE docs (
      salon_id TEXT NOT NULL REFERENCES salons(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      id TEXT NOT NULL,
      data TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      updated_by TEXT,
      PRIMARY KEY (salon_id, kind, id)
    );
    CREATE TABLE ai_usage (
      user_id TEXT NOT NULL,
      day TEXT NOT NULL,
      count INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, day)
    );
  `,
  // 2: サポートまわり（問い合わせ・エラーなどの記録・設定値）
  2: `
    CREATE TABLE kv (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE inquiries (
      id TEXT PRIMARY KEY,
      salon_id TEXT REFERENCES salons(id) ON DELETE SET NULL,
      user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      email TEXT NOT NULL,
      salon_name TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL,
      body TEXT NOT NULL,
      page TEXT,
      help_log TEXT,
      client TEXT,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done')),
      reply TEXT,
      replied_at INTEGER,
      ai_priority TEXT,
      ai_summary TEXT,
      ai_reply TEXT,
      digested_at INTEGER,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX inquiries_status ON inquiries(status, created_at);
    CREATE INDEX inquiries_user ON inquiries(user_id, created_at);
    CREATE TABLE events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      at INTEGER NOT NULL,
      level TEXT NOT NULL CHECK (level IN ('info', 'warn', 'error')),
      source TEXT NOT NULL,
      code TEXT NOT NULL,
      message TEXT,
      detail TEXT,
      path TEXT,
      salon_id TEXT,
      user_id TEXT
    );
    CREATE INDEX events_at ON events(at);
  `,
  // 3: ユーザー名（画面の上に出す呼び名）
  3: `
    ALTER TABLE users ADD COLUMN name TEXT NOT NULL DEFAULT '';
  `,
  // 4: 1人が複数のお店に入れるように（オーナー → お店）。役割はお店ごと。
  //    users.salon_id は「最後に開いたお店」、sessions.salon_id は「その端末で開いているお店」。
  4: `
    CREATE TABLE memberships (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      salon_id TEXT NOT NULL REFERENCES salons(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('owner', 'staff')),
      created_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, salon_id)
    );
    CREATE INDEX memberships_salon ON memberships(salon_id);
    INSERT INTO memberships (user_id, salon_id, role, created_at) SELECT id, salon_id, role, created_at FROM users;
    ALTER TABLE sessions ADD COLUMN salon_id TEXT;
  `
};

type G = typeof globalThis & { __salonDb?: Database.Database };

export function getDb(): Database.Database {
  const g = globalThis as G;
  if (g.__salonDb) return g.__salonDb;
  const file = path.resolve(/*turbopackIgnore: true*/ process.env.DATABASE_PATH || "./data/salon.db");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  migrate(db);
  g.__salonDb = db;
  return db;
}

function migrate(db: Database.Database) {
  const current = Number(db.pragma("user_version", { simple: true }) || 0);
  for (let v = current + 1; v <= SCHEMA_VERSION; v++) {
    const sql = MIGRATIONS[v];
    db.transaction(() => {
      db.exec(sql);
      db.pragma(`user_version = ${v}`);
    })();
  }
}

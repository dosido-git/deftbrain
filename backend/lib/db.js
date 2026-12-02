// Postgres for partner admin data (owner, 2026-11-30): admin sign-ins and
// partners' own edits to their pages and materials. Everything else on the
// site stays file-based. Railway provides DATABASE_URL (the backend service
// references the Postgres service's variable); without it, db() returns null
// and the admin features answer 503 while public pages use DeftBrain defaults.
//
// Tests pass their own client (an in-process PGlite) through setDb(), so the
// same SQL runs in tests and in production.
let client = null;
let ready = null;

function db() {
  if (client) return client;
  if (!process.env.DATABASE_URL) return null;
  const { Pool } = require('pg');
  // Railway's internal network has no TLS; its public proxy needs it.
  const internal = /\.railway\.internal[:/]/.test(process.env.DATABASE_URL);
  client = new Pool({ connectionString: process.env.DATABASE_URL, max: 5, ssl: internal ? false : { rejectUnauthorized: false } });
  client.on('error', err => console.error('[db] idle client error:', err.message));
  return client;
}

function setDb(c) { client = c; ready = null; }

// Tables are created on first use; every statement is idempotent.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS partner_admins (
  id SERIAL PRIMARY KEY,
  partner_id TEXT NOT NULL,
  email TEXT NOT NULL,
  totp_secret TEXT,
  totp_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login TIMESTAMPTZ,
  UNIQUE (partner_id, email)
);
CREATE TABLE IF NOT EXISTS admin_codes (
  id SERIAL PRIMARY KEY,
  admin_id INTEGER NOT NULL REFERENCES partner_admins(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS admin_tickets (
  token_hash TEXT PRIMARY KEY,
  admin_id INTEGER NOT NULL REFERENCES partner_admins(id) ON DELETE CASCADE,
  pending_secret TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS admin_sessions (
  token_hash TEXT PRIMARY KEY,
  admin_id INTEGER NOT NULL REFERENCES partner_admins(id) ON DELETE CASCADE,
  partner_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS partner_content (
  partner_id TEXT NOT NULL,
  item TEXT NOT NULL,
  data JSONB NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (partner_id, item)
);
CREATE TABLE IF NOT EXISTS partner_content_history (
  id SERIAL PRIMARY KEY,
  partner_id TEXT NOT NULL,
  item TEXT NOT NULL,
  data JSONB,
  version INTEGER NOT NULL,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS partner_content_history_item ON partner_content_history (partner_id, item, version);
CREATE TABLE IF NOT EXISTS admin_passkeys (
  id SERIAL PRIMARY KEY,
  admin_id INTEGER NOT NULL REFERENCES partner_admins(id) ON DELETE CASCADE,
  cred_id TEXT NOT NULL UNIQUE,
  public_key TEXT NOT NULL,
  counter BIGINT NOT NULL DEFAULT 0,
  transports TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used TIMESTAMPTZ
);
ALTER TABLE admin_tickets ADD COLUMN IF NOT EXISTS challenge TEXT;
ALTER TABLE admin_sessions ADD COLUMN IF NOT EXISTS challenge TEXT;
ALTER TABLE admin_sessions ADD COLUMN IF NOT EXISTS pending_secret TEXT;
CREATE TABLE IF NOT EXISTS admin_challenges (
  challenge TEXT PRIMARY KEY,
  expires_at TIMESTAMPTZ NOT NULL
);
`;

async function q(text, params) {
  const c = db();
  if (!c) { const e = new Error('no database'); e.code = 'NO_DB'; throw e; }
  if (!ready) ready = (c.exec ? c.exec(SCHEMA) : c.query(SCHEMA)).catch(err => { ready = null; throw err; });
  await ready;
  return c.query(text, params);
}

module.exports = { db, setDb, q };

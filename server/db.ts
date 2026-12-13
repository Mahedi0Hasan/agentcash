// Database: Drizzle ORM over libSQL (Turso in production, local file in dev).
//
// Set TURSO_DATABASE_URL + TURSO_AUTH_TOKEN on Vercel so the hisab persists.
// Without them it falls back to a local file database (file:local.db) so
// local dev runs with zero setup. On Vercel without Turso env vars the file
// goes to /tmp (ephemeral — data will not survive), so set the env vars.
//
// Tables are created idempotently on first use, so a fresh Turso database
// works without running migrations by hand. The app starts empty — no
// seeded rows; this is a real money ledger.

import { createClient } from "@libsql/client";
import { drizzle, type LibSQLDatabase } from "drizzle-orm/libsql";
import * as schema from "./schema";

export type Db = LibSQLDatabase<typeof schema>;

const CREATE_TABLES = [
  `CREATE TABLE IF NOT EXISTS day_sheets (
     date TEXT PRIMARY KEY,
     opening_paisa INTEGER NOT NULL DEFAULT 0,
     counted_cash_paisa INTEGER,
     updated_at INTEGER NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS transactions (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     date TEXT NOT NULL,
     type TEXT NOT NULL,
     amount_paisa INTEGER NOT NULL,
     note TEXT NOT NULL DEFAULT '',
     created_at INTEGER NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS opening_closing (
     date TEXT PRIMARY KEY,
     opening_paisa INTEGER,
     agent_give_paisa INTEGER,
     agent_took_paisa INTEGER,
     updated_at INTEGER NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS grand_balance (
     date TEXT PRIMARY KEY,
     input_grand_paisa INTEGER,
     locked INTEGER NOT NULL DEFAULT 0,
     mother_paisa INTEGER,
     cash_register_paisa INTEGER,
     office_commission_paisa INTEGER,
     updated_at INTEGER NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS cash_register (
     date TEXT PRIMARY KEY,
     input_paisa INTEGER,
     updated_at INTEGER NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS cash_register_lines (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     date TEXT NOT NULL,
     name TEXT NOT NULL DEFAULT '',
     amount_paisa INTEGER NOT NULL DEFAULT 0,
     sort INTEGER NOT NULL DEFAULT 0
   )`,
  `CREATE TABLE IF NOT EXISTS note_counts (
     date TEXT NOT NULL,
     denomination INTEGER NOT NULL,
     count INTEGER NOT NULL DEFAULT 0,
     PRIMARY KEY (date, denomination)
   )`,
];

let dbPromise: Promise<Db> | null = null;

export function getDb(): Promise<Db> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const url = process.env.TURSO_DATABASE_URL;
      const authToken = process.env.TURSO_AUTH_TOKEN;
      let client;
      if (url) {
        client = createClient({ url, authToken });
      } else if (process.env.VERCEL) {
        console.warn(
          "TURSO_DATABASE_URL is not set — using an ephemeral /tmp file database. " +
            "Hisab data will NOT persist. Set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN.",
        );
        client = createClient({ url: "file:/tmp/agent-cash-local.db" });
      } else {
        client = createClient({ url: "file:local.db" });
      }
      for (const sql of CREATE_TABLES) {
        await client.execute(sql);
      }
      return drizzle(client, { schema });
    })();
  }
  return dbPromise;
}

// Drizzle schema for Agent Banking Hisab.
//
// One day-sheet per local calendar date (YYYY-MM-DD). Amounts are integer
// paisa (1 taka = 100 paisa) to avoid float error. Nullable amount columns
// mean "not entered yet" so the agent can point out missing fields.
// The app starts completely empty — no seeded rows; this is a real money
// ledger and only ever shows figures the user entered.

import { integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

/** হিসাব page: opening balance + counted cash for the day. */
export const daySheets = sqliteTable("day_sheets", {
  date: text("date").primaryKey(),
  openingPaisa: integer("opening_paisa").notNull().default(0),
  countedCashPaisa: integer("counted_cash_paisa"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

/** হিসাব page ledger entries: deposit / withdrawal / commission / expense. */
export const transactions = sqliteTable("transactions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  date: text("date").notNull(),
  type: text("type", {
    enum: ["deposit", "withdrawal", "commission", "expense"],
  }).notNull(),
  amountPaisa: integer("amount_paisa").notNull(),
  note: text("note").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

/** Opening – Closing page form. Closing = Opening + Agent give − Agent took. */
export const openingClosing = sqliteTable("opening_closing", {
  date: text("date").primaryKey(),
  openingPaisa: integer("opening_paisa"),
  agentGivePaisa: integer("agent_give_paisa"),
  agentTookPaisa: integer("agent_took_paisa"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

/**
 * Grand Balance মেলানো page.
 * Balance = Mother Balance + Cash Register
 * Total Balance = Balance − Office commission
 * Difference Grand Balance = Input Grand Balance − Total Balance
 * `locked` guards Input Grand Balance (enforced server-side).
 */
export const grandBalance = sqliteTable("grand_balance", {
  date: text("date").primaryKey(),
  inputGrandPaisa: integer("input_grand_paisa"),
  locked: integer("locked").notNull().default(0),
  motherPaisa: integer("mother_paisa"),
  cashRegisterPaisa: integer("cash_register_paisa"),
  officeCommissionPaisa: integer("office_commission_paisa"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

/** Cash Register page header: CASH = Input Cash Register − sum of lines. */
export const cashRegister = sqliteTable("cash_register", {
  date: text("date").primaryKey(),
  inputPaisa: integer("input_paisa"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

/** Cash Register named lines: Name = Amount. */
export const cashRegisterLines = sqliteTable("cash_register_lines", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  date: text("date").notNull(),
  name: text("name").notNull().default(""),
  amountPaisa: integer("amount_paisa").notNull().default(0),
  sort: integer("sort").notNull().default(0),
});

/** নোট গণনা: count per denomination (taka), matched against CASH. */
export const noteCounts = sqliteTable(
  "note_counts",
  {
    date: text("date").notNull(),
    denomination: integer("denomination").notNull(),
    count: integer("count").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.date, t.denomination] })],
);

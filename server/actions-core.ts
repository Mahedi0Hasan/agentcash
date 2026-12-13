// Action handlers for Agent Banking Hisab, as plain async functions over
// the Drizzle/libSQL database. api/actions.ts exposes them over HTTP;
// api/pdf.ts serves the PDF download. Bengali daily cash ledger for
// Eastern Bank PLC agent banking: হিসাব ledger, Opening – Closing form,
// Grand Balance reconciliation (Input Grand Balance lock enforced here,
// server-side), Cash Register with named lines and নোট গণনা, a Bengali
// voice/text agent on every page, and a server-generated PDF of the day.
// Amounts are integer paisa everywhere; the app starts empty.

import { z } from "zod";
import { eq } from "drizzle-orm";
import * as schema from "./schema";
import type { Db } from "./db";
import { DENOMINATIONS, loadDay } from "./hisab";
import { buildDayPdf } from "./pdf";
import { runAgentCommand } from "./agent";
import type { AgentResult, DayData } from "../shared/types";

const MAX_PAISA = 10_000_000_000_000;
const dateArg = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "তারিখ ঠিক নেই");
const paisa = z.number().int().min(-MAX_PAISA).max(MAX_PAISA);
const paisaOrNull = paisa.nullable();

const grandArgs = z.object({
  date: dateArg,
  inputGrandPaisa: paisaOrNull,
  motherPaisa: paisaOrNull,
  cashRegisterPaisa: paisaOrNull,
  officeCommissionPaisa: paisaOrNull,
});

export interface GrandInput {
  inputGrandPaisa: number | null;
  motherPaisa: number | null;
  cashRegisterPaisa: number | null;
  officeCommissionPaisa: number | null;
}

/** Save Grand Balance, enforcing the Input Grand Balance lock server-side. */
export async function saveGrand(db: Db, date: string, input: GrandInput) {
  const [existing] = await db
    .select()
    .from(schema.grandBalance)
    .where(eq(schema.grandBalance.date, date));
  if (
    existing &&
    existing.locked === 1 &&
    existing.inputGrandPaisa !== input.inputGrandPaisa
  ) {
    throw new Error("Input Grand Balance লক করা আছে — আগে আনলক করো।");
  }
  await db
    .insert(schema.grandBalance)
    .values({ date, ...input, locked: existing?.locked ?? 0, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: schema.grandBalance.date,
      set: { ...input, updatedAt: new Date() },
    });
}

export const actions = {
  async getDay(db: Db, rawArgs: unknown): Promise<DayData> {
    const args = z.object({ date: dateArg }).parse(rawArgs);
    return loadDay(db, args.date);
  },

  async saveLedger(db: Db, rawArgs: unknown): Promise<{ ok: boolean }> {
    const args = z
      .object({ date: dateArg, openingPaisa: paisa, countedCashPaisa: paisaOrNull })
      .parse(rawArgs);
    await db
      .insert(schema.daySheets)
      .values({
        date: args.date,
        openingPaisa: args.openingPaisa,
        countedCashPaisa: args.countedCashPaisa,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: schema.daySheets.date,
        set: {
          openingPaisa: args.openingPaisa,
          countedCashPaisa: args.countedCashPaisa,
          updatedAt: new Date(),
        },
      });
    return { ok: true };
  },

  async addTransaction(db: Db, rawArgs: unknown): Promise<{ id: number }> {
    const args = z
      .object({
        date: dateArg,
        type: z.enum(["deposit", "withdrawal", "commission", "expense"]),
        amountPaisa: z.number().int().positive().max(MAX_PAISA),
        note: z.string().trim().max(200).default(""),
      })
      .parse(rawArgs);
    const [row] = await db
      .insert(schema.transactions)
      .values({
        date: args.date,
        type: args.type,
        amountPaisa: args.amountPaisa,
        note: args.note,
      })
      .returning({ id: schema.transactions.id });
    return { id: row?.id ?? 0 };
  },

  async deleteTransaction(db: Db, rawArgs: unknown): Promise<{ ok: boolean }> {
    const args = z.object({ id: z.number().int().positive() }).parse(rawArgs);
    await db.delete(schema.transactions).where(eq(schema.transactions.id, args.id));
    return { ok: true };
  },

  async saveOpeningClosing(db: Db, rawArgs: unknown): Promise<{ ok: boolean }> {
    const args = z
      .object({
        date: dateArg,
        openingPaisa: paisaOrNull,
        agentGivePaisa: paisaOrNull,
        agentTookPaisa: paisaOrNull,
      })
      .parse(rawArgs);
    const values = {
      openingPaisa: args.openingPaisa,
      agentGivePaisa: args.agentGivePaisa,
      agentTookPaisa: args.agentTookPaisa,
      updatedAt: new Date(),
    };
    await db
      .insert(schema.openingClosing)
      .values({ date: args.date, ...values })
      .onConflictDoUpdate({ target: schema.openingClosing.date, set: values });
    return { ok: true };
  },

  async saveGrandBalance(db: Db, rawArgs: unknown): Promise<{ ok: boolean }> {
    const args = grandArgs.parse(rawArgs);
    await saveGrand(db, args.date, args);
    return { ok: true };
  },

  async setGrandLock(db: Db, rawArgs: unknown): Promise<{ ok: boolean }> {
    const args = z.object({ date: dateArg, locked: z.boolean() }).parse(rawArgs);
    await db
      .insert(schema.grandBalance)
      .values({ date: args.date, locked: args.locked ? 1 : 0, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: schema.grandBalance.date,
        set: { locked: args.locked ? 1 : 0, updatedAt: new Date() },
      });
    return { ok: true };
  },

  async nextToCashRegister(db: Db, rawArgs: unknown): Promise<DayData> {
    const args = grandArgs.parse(rawArgs);
    await saveGrand(db, args.date, args);
    await db
      .insert(schema.cashRegister)
      .values({ date: args.date, inputPaisa: args.cashRegisterPaisa, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: schema.cashRegister.date,
        set: { inputPaisa: args.cashRegisterPaisa, updatedAt: new Date() },
      });
    return loadDay(db, args.date);
  },

  async saveCashRegister(db: Db, rawArgs: unknown): Promise<{ ok: boolean }> {
    const args = z
      .object({
        date: dateArg,
        inputPaisa: paisaOrNull,
        lines: z
          .array(z.object({ name: z.string().trim().max(100), amountPaisa: paisa }))
          .max(100),
        notes: z
          .array(
            z.object({
              denomination: z.number().int().positive(),
              count: z.number().int().min(0).max(1_000_000),
            }),
          )
          .max(20),
      })
      .parse(rawArgs);
    await db
      .insert(schema.cashRegister)
      .values({ date: args.date, inputPaisa: args.inputPaisa, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: schema.cashRegister.date,
        set: { inputPaisa: args.inputPaisa, updatedAt: new Date() },
      });
    await db
      .delete(schema.cashRegisterLines)
      .where(eq(schema.cashRegisterLines.date, args.date));
    for (const [i, l] of args.lines.entries()) {
      await db.insert(schema.cashRegisterLines).values({
        date: args.date,
        name: l.name,
        amountPaisa: l.amountPaisa,
        sort: i,
      });
    }
    for (const d of DENOMINATIONS) {
      const found = args.notes.find((n) => n.denomination === d);
      const count = found?.count ?? 0;
      await db
        .insert(schema.noteCounts)
        .values({ date: args.date, denomination: d, count })
        .onConflictDoUpdate({
          target: [schema.noteCounts.date, schema.noteCounts.denomination],
          set: { count },
        });
    }
    return { ok: true };
  },

  async agentCommand(db: Db, rawArgs: unknown): Promise<AgentResult> {
    const args = z
      .object({
        date: dateArg,
        page: z.enum(["hisab", "openingClosing", "grandBalance", "cashRegister"]),
        text: z.string().trim().min(1).max(1000),
      })
      .parse(rawArgs);
    return runAgentCommand(db, args.date, args.page, args.text);
  },
};

export type ActionName = keyof typeof actions;

/** Build the day's PDF bytes (served by api/pdf.ts as a file download). */
export async function generateDayPdf(
  db: Db,
  date: string,
): Promise<{ bytes: Uint8Array; fileName: string }> {
  const parsedDate = dateArg.parse(date);
  const day = await loadDay(db, parsedDate);
  const bytes = await buildDayPdf(day);
  const header = String.fromCharCode(...bytes.slice(0, 4));
  if (header !== "%PDF") throw new Error("PDF তৈরি হয়নি — আবার চেষ্টা করো।");
  return { bytes, fileName: `hisab-${parsedDate}.pdf` };
}

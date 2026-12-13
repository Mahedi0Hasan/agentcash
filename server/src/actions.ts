// Actions for Agent Banking Hisab. Bengali daily cash ledger for Eastern Bank
// PLC agent banking: হিসাব ledger, Opening – Closing form, Grand Balance
// reconciliation (Input Grand Balance lock enforced here, server-side),
// Cash Register with named lines and নোট গণনা, a Bengali voice/text agent on
// every page, and a server-generated PDF of the selected day.
// Amounts are integer paisa everywhere; the app starts empty.

import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { eq } from "drizzle-orm";
import * as schema from "./schema";
import { DENOMINATIONS, loadDay } from "./hisab";
import { buildDayPdf } from "./pdf";
import { runAgentCommand } from "./agent";

const MAX_PAISA = 10_000_000_000_000;
const dateArg = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "তারিখ ঠিক নেই");
const paisa = z.number().int().min(-MAX_PAISA).max(MAX_PAISA);
const paisaOrNull = paisa.nullable();

const dayResponse = z.object({
  date: z.string(),
  ledger: z.object({
    openingPaisa: z.number(),
    countedCashPaisa: z.number().nullable(),
    transactions: z.array(
      z.object({
        id: z.number(),
        type: z.enum(["deposit", "withdrawal", "commission", "expense"]),
        amountPaisa: z.number(),
        note: z.string(),
      }),
    ),
    totalDepositPaisa: z.number(),
    totalWithdrawalPaisa: z.number(),
    totalCommissionPaisa: z.number(),
    totalExpensePaisa: z.number(),
    closingPaisa: z.number(),
  }),
  openingClosing: z.object({
    openingPaisa: z.number().nullable(),
    agentGivePaisa: z.number().nullable(),
    agentTookPaisa: z.number().nullable(),
    closingPaisa: z.number().nullable(),
  }),
  grandBalance: z.object({
    inputGrandPaisa: z.number().nullable(),
    locked: z.boolean(),
    motherPaisa: z.number().nullable(),
    cashRegisterPaisa: z.number().nullable(),
    officeCommissionPaisa: z.number().nullable(),
    balancePaisa: z.number().nullable(),
    totalBalancePaisa: z.number().nullable(),
    differencePaisa: z.number().nullable(),
  }),
  cashRegister: z.object({
    inputPaisa: z.number().nullable(),
    lines: z.array(
      z.object({ id: z.number(), name: z.string(), amountPaisa: z.number() }),
    ),
    linesTotalPaisa: z.number(),
    cashPaisa: z.number().nullable(),
    notes: z.array(z.object({ denomination: z.number(), count: z.number() })),
    notesTotalPaisa: z.number(),
    hasNotes: z.boolean(),
  }),
});

const okResponse = z.object({ ok: z.boolean() });

async function upsertDaySheet(
  ctx: Ctx,
  date: string,
  openingPaisa: number,
  countedCashPaisa: number | null,
) {
  const db = ctx.db<typeof schema>();
  await db
    .insert(schema.daySheets)
    .values({ date, openingPaisa, countedCashPaisa, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: schema.daySheets.date,
      set: { openingPaisa, countedCashPaisa, updatedAt: new Date() },
    });
}

export interface GrandInput {
  inputGrandPaisa: number | null;
  motherPaisa: number | null;
  cashRegisterPaisa: number | null;
  officeCommissionPaisa: number | null;
}

/** Save Grand Balance, enforcing the Input Grand Balance lock server-side. */
export async function saveGrand(ctx: Ctx, date: string, input: GrandInput) {
  const db = ctx.db<typeof schema>();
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

const grandArgs = {
  date: dateArg,
  inputGrandPaisa: paisaOrNull,
  motherPaisa: paisaOrNull,
  cashRegisterPaisa: paisaOrNull,
  officeCommissionPaisa: paisaOrNull,
};

export const Actions = {
  getDay: defineAction({
    description:
      "Loads one date's whole hisab: ledger with transactions and closing balance, Opening – Closing form, Grand Balance reconciliation, and Cash Register with named lines and note counts. Empty figures mean nothing was entered for that date yet.",
    request: z.object({ date: dateArg }),
    response: dayResponse,
    async handler(ctx, args) {
      return loadDay(ctx, args.date);
    },
  }),

  saveLedger: defineAction({
    description:
      "Saves the হিসাব page opening balance and counted cash (গোনা নগদ) for a date. Amounts in paisa; countedCashPaisa null clears it.",
    request: z.object({
      date: dateArg,
      openingPaisa: paisa,
      countedCashPaisa: paisaOrNull,
    }),
    response: okResponse,
    async handler(ctx, args) {
      await upsertDaySheet(ctx, args.date, args.openingPaisa, args.countedCashPaisa);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  addTransaction: defineAction({
    description:
      "Adds one ledger transaction (deposit জমা / withdrawal উত্তোলন / commission কমিশন / expense খরচ) to a date. Amount in paisa, positive.",
    request: z.object({
      date: dateArg,
      type: z.enum(["deposit", "withdrawal", "commission", "expense"]),
      amountPaisa: z.number().int().positive().max(MAX_PAISA),
      note: z.string().trim().max(200).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [row] = await db
        .insert(schema.transactions)
        .values({
          date: args.date,
          type: args.type,
          amountPaisa: args.amountPaisa,
          note: args.note,
        })
        .returning({ id: schema.transactions.id });
      ctx.invalidateQueries();
      return { id: row?.id ?? 0 };
    },
  }),

  deleteTransaction: defineAction({
    description: "Deletes one ledger transaction by id.",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.transactions).where(eq(schema.transactions.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  saveOpeningClosing: defineAction({
    description:
      "Saves the Opening – Closing form for a date (Opening Balance, Agent give cash, Agent took cash; Closing = Opening + Agent give − Agent took). Amounts in paisa, null = not entered.",
    request: z.object({
      date: dateArg,
      openingPaisa: paisaOrNull,
      agentGivePaisa: paisaOrNull,
      agentTookPaisa: paisaOrNull,
    }),
    response: okResponse,
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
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
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  saveGrandBalance: defineAction({
    description:
      "Saves the Grand Balance form for a date (Input Grand Balance, Mother Balance, Cash Register, Office commission). Fails if Input Grand Balance is locked and its value would change. Amounts in paisa, null = not entered.",
    request: z.object(grandArgs),
    response: okResponse,
    async handler(ctx, args) {
      await saveGrand(ctx, args.date, args);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setGrandLock: defineAction({
    description: "Locks or unlocks Input Grand Balance for a date.",
    request: z.object({ date: dateArg, locked: z.boolean() }),
    response: okResponse,
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db
        .insert(schema.grandBalance)
        .values({ date: args.date, locked: args.locked ? 1 : 0, updatedAt: new Date() })
        .onConflictDoUpdate({
          target: schema.grandBalance.date,
          set: { locked: args.locked ? 1 : 0, updatedAt: new Date() },
        });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  nextToCashRegister: defineAction({
    description:
      "Grand Balance page Next button: saves the Grand Balance form, carries its Cash Register amount into the Cash Register page's Input Cash Register for the same date (keeping that page's named lines and note counts), and returns the updated day.",
    request: z.object(grandArgs),
    response: dayResponse,
    async handler(ctx, args) {
      await saveGrand(ctx, args.date, args);
      const db = ctx.db<typeof schema>();
      await db
        .insert(schema.cashRegister)
        .values({ date: args.date, inputPaisa: args.cashRegisterPaisa, updatedAt: new Date() })
        .onConflictDoUpdate({
          target: schema.cashRegister.date,
          set: { inputPaisa: args.cashRegisterPaisa, updatedAt: new Date() },
        });
      ctx.invalidateQueries();
      return loadDay(ctx, args.date);
    },
  }),

  saveCashRegister: defineAction({
    description:
      "Saves the Cash Register page for a date: Input Cash Register, the named Name = Amount lines, and নোট গণনা counts per denomination. CASH = Input − sum of lines. Amounts in paisa.",
    request: z.object({
      date: dateArg,
      inputPaisa: paisaOrNull,
      lines: z
        .array(
          z.object({
            name: z.string().trim().max(100),
            amountPaisa: paisa,
          }),
        )
        .max(100),
      notes: z
        .array(
          z.object({
            denomination: z.number().int().positive(),
            count: z.number().int().min(0).max(1_000_000),
          }),
        )
        .max(20),
    }),
    response: okResponse,
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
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
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  agentCommand: defineAction({
    description:
      "The Bengali voice/text accounting agent: parses a spoken or typed command (Bengali, Roman Bengali or English) for the open page, applies it to that date's hisab, checks for mistakes, and returns a Bengali reply to show and speak aloud.",
    request: z.object({
      date: dateArg,
      page: z.enum(["hisab", "openingClosing", "grandBalance", "cashRegister"]),
      text: z.string().trim().min(1).max(1000),
    }),
    response: z.object({
      reply: z.string(),
      spokenReply: z.string(),
      warnings: z.array(z.string()),
      applied: z.array(z.string()),
    }),
    async handler(ctx, args) {
      const result = await runAgentCommand(ctx, args.date, args.page, args.text);
      ctx.invalidateQueries();
      return result;
    },
  }),

  generateDayPdf: defineAction({
    description:
      "Generates the selected day's whole hisab as a formatted A4 PDF on the server (date, হিসাব, Opening – Closing, Grand Balance, Cash Register, নোট গণনা), stores it as a file, and returns its URL plus the PDF content as base64 (pdfBase64) so the assistant can deliver the file directly in chat when the phone cannot open the link.",
    request: z.object({ date: dateArg }),
    response: z.object({
      url: z.string(),
      fileName: z.string(),
      sizeBytes: z.number(),
      pdfBase64: z.string(),
    }),
    async handler(ctx, args) {
      const day = await loadDay(ctx, args.date);
      const bytes = await buildDayPdf(day);
      const header = String.fromCharCode(...bytes.slice(0, 4));
      if (header !== "%PDF") throw new Error("PDF তৈরি হয়নি — আবার চেষ্টা করো।");
      const fileName = `hisab-${args.date}.pdf`;
      const key = `pdf/hisab-${args.date}-${Date.now()}.pdf`;
      await ctx.blobs.put(key, bytes, { contentType: "application/pdf" });
      // Keep only the newest PDF per date.
      const existing = await ctx.blobs.list(`pdf/hisab-${args.date}-`);
      for (const item of existing) {
        if (item.key !== key) await ctx.blobs.delete(item.key).catch(() => undefined);
      }
      const url = await ctx.blobs.getUrl(key);
      let bin = "";
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
      }
      return { url, fileName, sizeBytes: bytes.length, pdfBase64: btoa(bin) };
    },
  }),
} satisfies ActionsModule;


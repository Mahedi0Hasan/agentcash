// Bengali voice/text accounting agent. A server action parses the spoken or
// typed command with ctx.inference into ledger operations, applies them to
// the same day-sheet tables the forms use, then checks deterministically for
// mistakes and builds the reply from the stored totals (amounts spoken in
// Bengali number words). The conversation itself is session-only.

import { z, type Ctx } from "@hatch/space-sdk";
import { asc, eq } from "drizzle-orm";
import * as schema from "./schema";
import {
DENOMINATIONS,
TX_LABELS,
daySummary,
loadDay,
mistakeChecks,
bnWords,
spokenTaka,
taka,
type DayData,
} from "./hisab";

export type AgentPage = "hisab" | "openingClosing" | "grandBalance" | "cashRegister";

const PAGE_NAMES: Record<AgentPage, string> = {
  hisab: "হিসাব (ledger: Opening Balance, জমা/উত্তোলন/কমিশন/খরচ লেনদেন, গোনা নগদ)",
  openingClosing: "Opening – Closing (Opening Balance, Agent give cash, Agent took cash)",
  grandBalance:
    "Grand Balance মেলানো (Input Grand Balance with lock, Mother Balance, Cash Register, Office commission)",
  cashRegister:
    "Cash Register (Input Cash Register, named Name = Amount lines, নোট গণনা note counts)",
};

const opsSchema = z.object({
  ops: z
    .array(
      z.object({
        op: z.enum([
          "add_transaction",
          "set_ledger_opening",
          "set_counted_cash",
          "set_oc_opening",
          "set_agent_give",
          "set_agent_took",
          "set_input_grand",
          "set_mother",
          "set_grand_cash_register",
          "set_office_commission",
          "lock_grand",
          "unlock_grand",
          "set_input_cash_register",
          "add_cash_line",
          "remove_cash_line",
          "clear_cash_lines",
          "set_note_count",
          "add_note_count",
          "clear_notes",
          "query",
          "unknown",
        ]),
        amountTaka: z.number().nullable(),
        count: z.number().int().nullable(),
        denomination: z.number().int().nullable(),
        name: z.string().nullable(),
        note: z.string().nullable(),
        txType: z.enum(["deposit", "withdrawal", "commission", "expense"]).nullable(),
      }),
    )
    .max(20),
  unclear: z.boolean(),
});

type Op = z.infer<typeof opsSchema>["ops"][number];

function stateForPrompt(day: DayData): string {
  const f = (v: number | null) => (v == null ? "not entered" : `${v / 100} taka`);
  return [
    `Ledger: opening ${day.ledger.openingPaisa / 100} taka, closing ${day.ledger.closingPaisa / 100} taka, counted cash ${f(day.ledger.countedCashPaisa)}, ${day.ledger.transactions.length} transactions.`,
    `Opening-Closing form: opening ${f(day.openingClosing.openingPaisa)}, agent give ${f(day.openingClosing.agentGivePaisa)}, agent took ${f(day.openingClosing.agentTookPaisa)}, closing ${f(day.openingClosing.closingPaisa)}.`,
    `Grand Balance: input grand ${f(day.grandBalance.inputGrandPaisa)} (${day.grandBalance.locked ? "LOCKED" : "unlocked"}), mother ${f(day.grandBalance.motherPaisa)}, cash register ${f(day.grandBalance.cashRegisterPaisa)}, office commission ${f(day.grandBalance.officeCommissionPaisa)}, difference ${f(day.grandBalance.differencePaisa)}.`,
    `Cash Register: input ${f(day.cashRegister.inputPaisa)}, lines [${day.cashRegister.lines.map((l) => `${l.name || "(no name)"}=${l.amountPaisa / 100}`).join(", ")}], CASH ${f(day.cashRegister.cashPaisa)}, notes total ${day.cashRegister.notesTotalPaisa / 100} taka.`,
  ].join("\n");
}

function buildPrompt(page: AgentPage, day: DayData, text: string): string {
  return `You parse commands for a Bangladeshi agent-banking cash ledger app. The user speaks or types Bengali (Bengali script or Roman Bangla) or English, e.g. "জমা দশ হাজার" (deposit 10000), "Agent give cash পঞ্চাশ হাজার", "Mother Balance এক লাখ", "এক হাজার টাকার নোট ত্রিশটা" (30 notes of 1000 taka).

The user is currently on the ${PAGE_NAMES[page]} page for date ${day.date}. Ambiguous words take the current page's meaning (e.g. "opening" on the Opening – Closing page means set_oc_opening; on the হিসাব page it means set_ledger_opening; "cash register" amount on the Grand Balance page means set_grand_cash_register, on the Cash Register page set_input_cash_register). Explicit commands for other pages still work.

Current figures:
${stateForPrompt(day)}

Rules:
- amountTaka is the amount in taka as a plain number (লাখ/lakh = 100000, হাজার/hajar = 1000, কোটি = 10000000, শো = 100). Bengali digits and number words both occur.
- add_transaction needs txType: জমা/deposit, উত্তোলন/withdrawal (তোলা, উঠানো), কমিশন/commission, খরচ/expense. Put any extra description in note.
- Note counting: denomination is one of 1000/500/200/100/50/20/10/5/2/1 and count is how many notes. "ত্রিশটা" after a denomination is a count, not an amount. set_note_count replaces the count; add_note_count adds to it ("আরো ...টা").
- add_cash_line needs name and amountTaka (e.g. "রহিম পাঁচ হাজার" on the Cash Register page, or "রহিম = ৫০০০"). remove_cash_line needs name. clear_cash_lines removes all lines.
- lock_grand / unlock_grand for "লক করো" / "আনলক করো" about Input Grand Balance.
- query when the user only asks about the figures ("কত হলো?", "closing কত?") with nothing to change.
- unknown when it is not an accounting command at all. Set unclear=true when you cannot tell what amount or field is meant.
- One command may contain several operations; return them in order.

User command: ${text}`;
}

const toPaisa = (takaAmount: number) => Math.round(takaAmount * 100);

export async function runAgentCommand(
  ctx: Ctx,
  date: string,
  page: AgentPage,
  text: string,
): Promise<{ reply: string; spokenReply: string; warnings: string[]; applied: string[] }> {
  const db = ctx.db<typeof schema>();
  const before = await loadDay(ctx, date);

  let parsed: z.infer<typeof opsSchema>;
  try {
    parsed = await ctx.inference.complete(buildPrompt(page, before, text), {
      schema: opsSchema,
    });
  } catch {
    const reply = "দুঃখিত, কমান্ডটা বুঝতে পারিনি। আবার বলো — যেমন: ‘জমা দশ হাজার’।";
    return { reply, spokenReply: reply, warnings: [], applied: [] };
  }

  const applied: string[] = [];
  const appliedSpoken: string[] = [];
  const problems: string[] = [];
  const say = (display: string, spoken: string) => {
    applied.push(display);
    appliedSpoken.push(spoken);
  };
  const amountOf = (op: Op): number | null =>
    op.amountTaka == null || !Number.isFinite(op.amountTaka) ? null : toPaisa(op.amountTaka);

  for (const op of parsed.ops) {
    const amt = amountOf(op);
    switch (op.op) {
      case "add_transaction": {
        if (amt == null || amt <= 0 || !op.txType) {
          problems.push("লেনদেনের পরিমাণ বা ধরন বোঝা যায়নি।");
          break;
        }
        await db.insert(schema.transactions).values({
          date,
          type: op.txType,
          amountPaisa: amt,
          note: (op.note ?? "").trim().slice(0, 200),
        });
        say(
          `${TX_LABELS[op.txType]} ${taka(amt)} যোগ হয়েছে।`,
          `${TX_LABELS[op.txType]} ${spokenTaka(amt)} যোগ হয়েছে।`,
        );
        break;
      }
      case "set_ledger_opening":
      case "set_counted_cash": {
        if (amt == null) {
          problems.push("পরিমাণটা বোঝা যায়নি।");
          break;
        }
        const day = await loadDay(ctx, date);
        const opening = op.op === "set_ledger_opening" ? amt : day.ledger.openingPaisa;
        const counted = op.op === "set_counted_cash" ? amt : day.ledger.countedCashPaisa;
        await db
          .insert(schema.daySheets)
          .values({ date, openingPaisa: opening, countedCashPaisa: counted, updatedAt: new Date() })
          .onConflictDoUpdate({
            target: schema.daySheets.date,
            set: { openingPaisa: opening, countedCashPaisa: counted, updatedAt: new Date() },
          });
        const label = op.op === "set_ledger_opening" ? "Opening Balance" : "গোনা নগদ";
        say(`${label} ${taka(amt)} বসানো হয়েছে।`, `${label} ${spokenTaka(amt)} বসানো হয়েছে।`);
        break;
      }
      case "set_oc_opening":
      case "set_agent_give":
      case "set_agent_took": {
        if (amt == null) {
          problems.push("পরিমাণটা বোঝা যায়নি।");
          break;
        }
        const day = await loadDay(ctx, date);
        const values = {
          openingPaisa: op.op === "set_oc_opening" ? amt : day.openingClosing.openingPaisa,
          agentGivePaisa: op.op === "set_agent_give" ? amt : day.openingClosing.agentGivePaisa,
          agentTookPaisa: op.op === "set_agent_took" ? amt : day.openingClosing.agentTookPaisa,
          updatedAt: new Date(),
        };
        await db
          .insert(schema.openingClosing)
          .values({ date, ...values })
          .onConflictDoUpdate({ target: schema.openingClosing.date, set: values });
        const label =
          op.op === "set_oc_opening"
            ? "Opening Balance"
            : op.op === "set_agent_give"
              ? "Agent give cash"
              : "Agent took cash";
        say(`${label} ${taka(amt)} বসানো হয়েছে।`, `${label} ${spokenTaka(amt)} বসানো হয়েছে।`);
        break;
      }
      case "set_input_grand":
      case "set_mother":
      case "set_grand_cash_register":
      case "set_office_commission":
      case "lock_grand":
      case "unlock_grand": {
        const day = await loadDay(ctx, date);
        const gb = day.grandBalance;
        if (op.op === "lock_grand" || op.op === "unlock_grand") {
          const locked = op.op === "lock_grand" ? 1 : 0;
          await db
            .insert(schema.grandBalance)
            .values({ date, locked, updatedAt: new Date() })
            .onConflictDoUpdate({
              target: schema.grandBalance.date,
              set: { locked, updatedAt: new Date() },
            });
          say(
            locked ? "Input Grand Balance লক করা হয়েছে।" : "Input Grand Balance আনলক করা হয়েছে।",
            locked ? "Input Grand Balance লক করা হয়েছে।" : "Input Grand Balance আনলক করা হয়েছে।",
          );
          break;
        }
        if (amt == null) {
          problems.push("পরিমাণটা বোঝা যায়নি।");
          break;
        }
        if (op.op === "set_input_grand" && gb.locked && gb.inputGrandPaisa !== amt) {
          problems.push("Input Grand Balance লক করা আছে — আগে আনলক করতে হবে।");
          break;
        }
        const values = {
          inputGrandPaisa: op.op === "set_input_grand" ? amt : gb.inputGrandPaisa,
          motherPaisa: op.op === "set_mother" ? amt : gb.motherPaisa,
          cashRegisterPaisa: op.op === "set_grand_cash_register" ? amt : gb.cashRegisterPaisa,
          officeCommissionPaisa:
            op.op === "set_office_commission" ? amt : gb.officeCommissionPaisa,
          updatedAt: new Date(),
        };
        await db
          .insert(schema.grandBalance)
          .values({ date, ...values, locked: gb.locked ? 1 : 0 })
          .onConflictDoUpdate({ target: schema.grandBalance.date, set: values });
        const label =
          op.op === "set_input_grand"
            ? "Input Grand Balance"
            : op.op === "set_mother"
              ? "Mother Balance"
              : op.op === "set_grand_cash_register"
                ? "Cash Register"
                : "Office commission";
        say(`${label} ${taka(amt)} বসানো হয়েছে।`, `${label} ${spokenTaka(amt)} বসানো হয়েছে।`);
        break;
      }
      case "set_input_cash_register": {
        if (amt == null) {
          problems.push("পরিমাণটা বোঝা যায়নি।");
          break;
        }
        await db
          .insert(schema.cashRegister)
          .values({ date, inputPaisa: amt, updatedAt: new Date() })
          .onConflictDoUpdate({
            target: schema.cashRegister.date,
            set: { inputPaisa: amt, updatedAt: new Date() },
          });
        say(
          `Input Cash Register ${taka(amt)} বসানো হয়েছে।`,
          `Input Cash Register ${spokenTaka(amt)} বসানো হয়েছে।`,
        );
        break;
      }
      case "add_cash_line": {
        if (amt == null) {
          problems.push("লাইনের পরিমাণটা বোঝা যায়নি।");
          break;
        }
        const name = (op.name ?? "").trim().slice(0, 100);
        const existing = await db
          .select()
          .from(schema.cashRegisterLines)
          .where(eq(schema.cashRegisterLines.date, date))
          .orderBy(asc(schema.cashRegisterLines.sort));
        await db.insert(schema.cashRegisterLines).values({
          date,
          name,
          amountPaisa: amt,
          sort: existing.length,
        });
        say(
          `Cash Register-এ ${name || "নাম ছাড়া"} = ${taka(amt)} লাইন যোগ হয়েছে।`,
          `Cash Register-এ ${name || "নাম ছাড়া"} ${spokenTaka(amt)} লাইন যোগ হয়েছে।`,
        );
        break;
      }
      case "remove_cash_line": {
        const name = (op.name ?? "").trim();
        const existing = await db
          .select()
          .from(schema.cashRegisterLines)
          .where(eq(schema.cashRegisterLines.date, date));
        const target = name
          ? existing.find((l) => l.name.toLowerCase().includes(name.toLowerCase()))
          : existing[existing.length - 1];
        if (!target) {
          problems.push(name ? `‘${name}’ নামের কোনো লাইন নেই।` : "মুছার মতো লাইন নেই।");
          break;
        }
        await db
          .delete(schema.cashRegisterLines)
          .where(eq(schema.cashRegisterLines.id, target.id));
        say(
          `‘${target.name || "নাম ছাড়া"}’ লাইনটা মুছে ফেলা হয়েছে।`,
          `‘${target.name || "নাম ছাড়া"}’ লাইনটা মুছে ফেলা হয়েছে।`,
        );
        break;
      }
      case "clear_cash_lines": {
        await db
          .delete(schema.cashRegisterLines)
          .where(eq(schema.cashRegisterLines.date, date));
        say("Cash Register-এর সব লাইন মুছে ফেলা হয়েছে।", "Cash Register-এর সব লাইন মুছে ফেলা হয়েছে।");
        break;
      }
      case "set_note_count":
      case "add_note_count": {
        const denom = op.denomination;
        if (denom == null || !(DENOMINATIONS as readonly number[]).includes(denom) || op.count == null) {
          problems.push("নোটের ধরন বা সংখ্যা বোঝা যায়নি।");
          break;
        }
        const day = await loadDay(ctx, date);
        const current = day.cashRegister.notes.find((n) => n.denomination === denom)?.count ?? 0;
        const next = op.op === "set_note_count" ? op.count : current + op.count;
        const clamped = Math.max(0, Math.min(1_000_000, next));
        await db
          .insert(schema.noteCounts)
          .values({ date, denomination: denom, count: clamped })
          .onConflictDoUpdate({
            target: [schema.noteCounts.date, schema.noteCounts.denomination],
            set: { count: clamped },
          });
        say(
          `${taka(denom * 100)} নোট ${clamped}টি বসানো হয়েছে।`,
          `${spokenTaka(denom * 100)} নোট ${bnWords(clamped)}টি বসানো হয়েছে।`,
        );
        break;
      }
      case "clear_notes": {
        await db.delete(schema.noteCounts).where(eq(schema.noteCounts.date, date));
        say("নোট গণনা মুছে ফেলা হয়েছে।", "নোট গণনা মুছে ফেলা হয়েছে।");
        break;
      }
      case "query":
        break;
      case "unknown":
        problems.push("এটা হিসাবের কমান্ড মনে হচ্ছে না।");
        break;
    }
  }

  const after = await loadDay(ctx, date);
  const warnings = [...problems, ...mistakeChecks(after)];

  if (applied.length === 0 && parsed.unclear && problems.length === 0) {
    problems.push("কমান্ডটা পরিষ্কার বোঝা যায়নি — পরিমাণসহ আবার বলো।");
    warnings.unshift(problems[0] ?? "");
  }

  const summary = daySummary(after);
  const spokenSummary = summary.replace(/৳(\d{1,3}(?:,\d{2,3})*(?:\.\d+)?|\d+(?:\.\d+)?)/g, (_m, num: string) => {
    const value = Number(num.replace(/,/g, ""));
    return spokenTaka(Math.round(value * 100));
  });
  const spokenWarnings = warnings.map((w) =>
    w.replace(/৳(\d{1,3}(?:,\d{2,3})*(?:\.\d+)?|\d+(?:\.\d+)?)/g, (_m, num: string) =>
      spokenTaka(Math.round(Number(num.replace(/,/g, "")) * 100)),
    ),
  );

  const replyParts = [...applied];
  if (applied.length === 0 && problems.length === 0) replyParts.push(summary);
  else if (applied.length > 0) replyParts.push(summary);
  const reply = replyParts.join(" ");

  const spokenParts = [...appliedSpoken, spokenSummary, ...spokenWarnings];
  const spokenReply = spokenParts.filter(Boolean).join(" ");

  return { reply, spokenReply, warnings, applied };
}


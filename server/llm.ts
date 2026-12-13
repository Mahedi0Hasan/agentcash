// Optional LLM command parsing for the voice/text agent.
//
// Only used when ANTHROPIC_API_KEY or OPENAI_API_KEY is set in the
// environment. Without a key (or on any error) server/agent.ts falls back
// to the deterministic parser in server/parser.ts, so the app fully works
// with no key and no cost.

import { z } from "zod";
import type { AgentOp, ParsedCommand } from "./parser";
import type { AgentPage, DayData } from "../shared/types";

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

const PAGE_NAMES: Record<AgentPage, string> = {
  hisab: "হিসাব (ledger: Opening Balance, জমা/উত্তোলন/কমিশন/খরচ লেনদেন, গোনা নগদ)",
  openingClosing: "Opening – Closing (Opening Balance, Agent give cash, Agent took cash)",
  grandBalance:
    "Grand Balance মেলানো (Input Grand Balance with lock, Mother Balance, Cash Register, Office commission)",
  cashRegister:
    "Cash Register (Input Cash Register, named Name = Amount lines, নোট গণনা note counts)",
};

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
- Every op object must have all fields: op, amountTaka, count, denomination, name, note, txType (null when not applicable).

Reply with ONLY a JSON object: {"ops":[...],"unclear":false}

User command: ${text}`;
}

function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("no JSON in LLM reply");
  return JSON.parse(text.slice(start, end + 1));
}

async function parseWithAnthropic(
  apiKey: string,
  prompt: string,
): Promise<ParsedCommand> {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: process.env.ANTHROPIC_MODEL || "claude-3-5-haiku-latest",
      max_tokens: 1024,
      messages: [{ role: "user", content: prompt }],
    }),
  });
  if (!res.ok) throw new Error(`Anthropic API ${res.status}`);
  const data = (await res.json()) as {
    content?: { type: string; text?: string }[];
  };
  const text = (data.content ?? [])
    .filter((b) => b.type === "text")
    .map((b) => b.text ?? "")
    .join("");
  const parsed = opsSchema.parse(extractJson(text));
  return { ops: parsed.ops as AgentOp[], unclear: parsed.unclear };
}

async function parseWithOpenAi(
  apiKey: string,
  prompt: string,
): Promise<ParsedCommand> {
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: process.env.OPENAI_MODEL || "gpt-4o-mini",
      response_format: { type: "json_object" },
      messages: [{ role: "user", content: prompt }],
    }),
  });
  if (!res.ok) throw new Error(`OpenAI API ${res.status}`);
  const data = (await res.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  const text = data.choices?.[0]?.message?.content ?? "";
  const parsed = opsSchema.parse(extractJson(text));
  return { ops: parsed.ops as AgentOp[], unclear: parsed.unclear };
}

/**
 * Try LLM parsing when a key is configured. Returns null when no key is
 * set or the call fails — the caller then uses the rule-based parser.
 */
export async function parseWithLlm(
  page: AgentPage,
  day: DayData,
  text: string,
): Promise<ParsedCommand | null> {
  const anthropicKey = process.env.ANTHROPIC_API_KEY;
  const openaiKey = process.env.OPENAI_API_KEY;
  if (!anthropicKey && !openaiKey) return null;
  try {
    const prompt = buildPrompt(page, day, text);
    return anthropicKey
      ? await parseWithAnthropic(anthropicKey, prompt)
      : await parseWithOpenAi(openaiKey as string, prompt);
  } catch (err) {
    console.warn("LLM agent parsing failed, using rule-based parser:", err);
    return null;
  }
}

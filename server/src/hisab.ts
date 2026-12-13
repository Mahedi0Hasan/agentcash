// Shared hisab logic: money formatting, Bengali number words, day loading,
// derived totals and deterministic mistake checks. Amounts are integer paisa.

import { asc, eq } from "drizzle-orm";
import type { Ctx } from "@hatch/space-sdk";
import * as schema from "./schema";

export const DENOMINATIONS = [1000, 500, 200, 100, 50, 20, 10, 5, 2, 1] as const;

export type TxType = "deposit" | "withdrawal" | "commission" | "expense";

export const TX_LABELS: Record<TxType, string> = {
  deposit: "জমা",
  withdrawal: "উত্তোলন",
  commission: "কমিশন",
  expense: "খরচ",
};

/** Bangladeshi lakh grouping: 1234567 -> "12,34,567". Paisa shown if non-zero. */
export function formatTaka(paisa: number): string {
  const sign = paisa < 0 ? "-" : "";
  const abs = Math.abs(Math.round(paisa));
  const taka = Math.floor(abs / 100);
  const poysha = abs % 100;
  const s = String(taka);
  let grouped: string;
  if (s.length <= 3) {
    grouped = s;
  } else {
    const last3 = s.slice(-3);
    let rest = s.slice(0, -3);
    const parts: string[] = [];
    while (rest.length > 2) {
      parts.unshift(rest.slice(-2));
      rest = rest.slice(0, -2);
    }
    if (rest) parts.unshift(rest);
    grouped = [...parts, last3].join(",");
  }
  return poysha ? `${sign}${grouped}.${String(poysha).padStart(2, "0")}` : `${sign}${grouped}`;
}

export function taka(paisa: number): string {
  return `৳${formatTaka(paisa)}`;
}

const BN_ONES = [
  "শূন্য", "এক", "দুই", "তিন", "চার", "পাঁচ", "ছয়", "সাত", "আট", "নয়", "দশ",
  "এগারো", "বারো", "তেরো", "চৌদ্দ", "পনেরো", "ষোলো", "সতেরো", "আঠারো", "ঊনিশ", "বিশ",
  "একুশ", "বাইশ", "তেইশ", "চব্বিশ", "পঁচিশ", "ছাব্বিশ", "সাতাশ", "আটাশ", "ঊনত্রিশ", "ত্রিশ",
  "একত্রিশ", "বত্রিশ", "তেত্রিশ", "চৌত্রিশ", "পঁয়ত্রিশ", "ছত্রিশ", "সাঁইত্রিশ", "আটত্রিশ", "ঊনচল্লিশ", "চল্লিশ",
  "একচল্লিশ", "বিয়াল্লিশ", "তেতাল্লিশ", "চুয়াল্লিশ", "পঁয়তাল্লিশ", "ছেচল্লিশ", "সাতচল্লিশ", "আটচল্লিশ", "ঊনপঞ্চাশ", "পঞ্চাশ",
  "একান্ন", "বাহান্ন", "তিপ্পান্ন", "চুয়ান্ন", "পঞ্চান্ন", "ছাপ্পান্ন", "সাতান্ন", "আটান্ন", "ঊনষাট", "ষাট",
  "একষট্টি", "বাষট্টি", "তেষট্টি", "চৌষট্টি", "পঁয়ষট্টি", "ছেষট্টি", "সাতষট্টি", "আটষট্টি", "ঊনসত্তর", "সত্তর",
  "একাত্তর", "বাহাত্তর", "তিয়াত্তর", "চুয়াত্তর", "পঁচাত্তর", "ছিয়াত্তর", "সাতাত্তর", "আটাত্তর", "ঊনআশি", "আশি",
  "একাশি", "বিরাশি", "তিরাশি", "চুরাশি", "পঁচাশি", "ছিয়াশি", "সাতাশি", "আটাশি", "ঊননব্বই", "নব্বই",
  "একানব্বই", "বিরানব্বই", "তিরানব্বই", "চুরানব্বই", "পঁচানব্বই", "ছিয়ানব্বই", "সাতানব্বই", "আটানব্বই", "নিরানব্বই",
];

/** Bengali number words for a whole-taka amount (for spoken replies). */
export function bnWords(n: number): string {
  if (!Number.isFinite(n)) return "";
  if (n < 0) return `ঋণাত্মক ${bnWords(-n)}`;
  n = Math.floor(n);
  if (n === 0) return BN_ONES[0] ?? "শূন্য";
  const parts: string[] = [];
  const crore = Math.floor(n / 10_000_000);
  if (crore) parts.push(`${bnWords(crore)} কোটি`);
  const lakh = Math.floor((n % 10_000_000) / 100_000);
  if (lakh) parts.push(`${BN_ONES[lakh]} লাখ`);
  const hajar = Math.floor((n % 100_000) / 1_000);
  if (hajar) parts.push(`${BN_ONES[hajar]} হাজার`);
  const sho = Math.floor((n % 1_000) / 100);
  if (sho) parts.push(`${BN_ONES[sho]}শো`);
  const rest = n % 100;
  if (rest) parts.push(BN_ONES[rest] ?? String(rest));
  return parts.join(" ");
}

/** Spoken form of a paisa amount: "দশ হাজার টাকা" (+ পয়সা when present). */
export function spokenTaka(paisa: number): string {
  const sign = paisa < 0 ? "ঋণাত্মক " : "";
  const abs = Math.abs(Math.round(paisa));
  const t = Math.floor(abs / 100);
  const p = abs % 100;
  let out = `${sign}${bnWords(t)} টাকা`;
  if (p) out += ` ${bnWords(p)} পয়সা`;
  return out;
}

export interface DayData {
  date: string;
  ledger: {
    openingPaisa: number;
    countedCashPaisa: number | null;
    transactions: { id: number; type: TxType; amountPaisa: number; note: string }[];
    totalDepositPaisa: number;
    totalWithdrawalPaisa: number;
    totalCommissionPaisa: number;
    totalExpensePaisa: number;
    closingPaisa: number;
  };
  openingClosing: {
    openingPaisa: number | null;
    agentGivePaisa: number | null;
    agentTookPaisa: number | null;
    closingPaisa: number | null;
  };
  grandBalance: {
    inputGrandPaisa: number | null;
    locked: boolean;
    motherPaisa: number | null;
    cashRegisterPaisa: number | null;
    officeCommissionPaisa: number | null;
    balancePaisa: number | null;
    totalBalancePaisa: number | null;
    differencePaisa: number | null;
  };
  cashRegister: {
    inputPaisa: number | null;
    lines: { id: number; name: string; amountPaisa: number }[];
    linesTotalPaisa: number;
    cashPaisa: number | null;
    notes: { denomination: number; count: number }[];
    notesTotalPaisa: number;
    hasNotes: boolean;
  };
}

export async function loadDay(ctx: Ctx, date: string): Promise<DayData> {
  const db = ctx.db<typeof schema>();
  const [sheet] = await db.select().from(schema.daySheets).where(eq(schema.daySheets.date, date));
  const txs = await db
    .select()
    .from(schema.transactions)
    .where(eq(schema.transactions.date, date))
    .orderBy(asc(schema.transactions.id));
  const [oc] = await db
    .select()
    .from(schema.openingClosing)
    .where(eq(schema.openingClosing.date, date));
  const [gb] = await db
    .select()
    .from(schema.grandBalance)
    .where(eq(schema.grandBalance.date, date));
  const [cr] = await db
    .select()
    .from(schema.cashRegister)
    .where(eq(schema.cashRegister.date, date));
  const lines = await db
    .select()
    .from(schema.cashRegisterLines)
    .where(eq(schema.cashRegisterLines.date, date))
    .orderBy(asc(schema.cashRegisterLines.sort), asc(schema.cashRegisterLines.id));
  const notes = await db
    .select()
    .from(schema.noteCounts)
    .where(eq(schema.noteCounts.date, date));

  const opening = sheet?.openingPaisa ?? 0;
  const sum = (t: TxType) =>
    txs.filter((x) => x.type === t).reduce((a, x) => a + x.amountPaisa, 0);
  const totalDeposit = sum("deposit");
  const totalWithdrawal = sum("withdrawal");
  const totalCommission = sum("commission");
  const totalExpense = sum("expense");
  const closing = opening + totalDeposit - totalWithdrawal + totalCommission - totalExpense;

  const ocClosing =
    oc && oc.openingPaisa != null && oc.agentGivePaisa != null && oc.agentTookPaisa != null
      ? oc.openingPaisa + oc.agentGivePaisa - oc.agentTookPaisa
      : null;

  const balance =
    gb && gb.motherPaisa != null && gb.cashRegisterPaisa != null
      ? gb.motherPaisa + gb.cashRegisterPaisa
      : null;
  const totalBalance =
    balance != null && gb?.officeCommissionPaisa != null
      ? balance - gb.officeCommissionPaisa
      : null;
  const difference =
    totalBalance != null && gb?.inputGrandPaisa != null
      ? gb.inputGrandPaisa - totalBalance
      : null;

  const linesTotal = lines.reduce((a, l) => a + l.amountPaisa, 0);
  const cash = cr?.inputPaisa != null ? cr.inputPaisa - linesTotal : null;
  const noteMap = new Map(notes.map((n) => [n.denomination, n.count]));
  const noteList = DENOMINATIONS.map((d) => ({
    denomination: d,
    count: noteMap.get(d) ?? 0,
  }));
  const notesTotal = noteList.reduce((a, n) => a + n.denomination * n.count * 100, 0);

  return {
    date,
    ledger: {
      openingPaisa: opening,
      countedCashPaisa: sheet?.countedCashPaisa ?? null,
      transactions: txs.map((t) => ({
        id: t.id,
        type: t.type,
        amountPaisa: t.amountPaisa,
        note: t.note,
      })),
      totalDepositPaisa: totalDeposit,
      totalWithdrawalPaisa: totalWithdrawal,
      totalCommissionPaisa: totalCommission,
      totalExpensePaisa: totalExpense,
      closingPaisa: closing,
    },
    openingClosing: {
      openingPaisa: oc?.openingPaisa ?? null,
      agentGivePaisa: oc?.agentGivePaisa ?? null,
      agentTookPaisa: oc?.agentTookPaisa ?? null,
      closingPaisa: ocClosing,
    },
    grandBalance: {
      inputGrandPaisa: gb?.inputGrandPaisa ?? null,
      locked: (gb?.locked ?? 0) === 1,
      motherPaisa: gb?.motherPaisa ?? null,
      cashRegisterPaisa: gb?.cashRegisterPaisa ?? null,
      officeCommissionPaisa: gb?.officeCommissionPaisa ?? null,
      balancePaisa: balance,
      totalBalancePaisa: totalBalance,
      differencePaisa: difference,
    },
    cashRegister: {
      inputPaisa: cr?.inputPaisa ?? null,
      lines: lines.map((l) => ({ id: l.id, name: l.name, amountPaisa: l.amountPaisa })),
      linesTotalPaisa: linesTotal,
      cashPaisa: cash,
      notes: noteList,
      notesTotalPaisa: notesTotal,
      hasNotes: noteList.some((n) => n.count > 0),
    },
  };
}

/**
 * Deterministic mistake checks over the whole day. Returns Bengali warnings
 * (display form, with digits) — only for sections the user has started, so a
 * fresh empty day stays quiet.
 */
export function mistakeChecks(day: DayData): string[] {
  const warnings: string[] = [];
  const gb = day.grandBalance;
  const gbStarted =
    gb.inputGrandPaisa != null ||
    gb.motherPaisa != null ||
    gb.cashRegisterPaisa != null ||
    gb.officeCommissionPaisa != null;
  if (gbStarted) {
    const missing: string[] = [];
    if (gb.inputGrandPaisa == null) missing.push("Input Grand Balance");
    if (gb.motherPaisa == null) missing.push("Mother Balance");
    if (gb.cashRegisterPaisa == null) missing.push("Cash Register");
    if (gb.officeCommissionPaisa == null) missing.push("Office commission");
    if (missing.length) warnings.push(`Grand Balance-এ ${missing.join(", ")} দেওয়া হয়নি।`);
    if (gb.differencePaisa != null && gb.differencePaisa !== 0) {
      warnings.push(
        `Difference Grand Balance মিলেনি — পার্থক্য ${taka(gb.differencePaisa)}।`,
      );
    }
  }

  const cr = day.cashRegister;
  if (cr.cashPaisa != null && cr.cashPaisa < 0) {
    warnings.push(`Cash Register-এর CASH ঋণাত্মক (${taka(cr.cashPaisa)}) — লাইনগুলোর যোগ Input-এর চেয়ে বেশি।`);
  }
  if (cr.hasNotes && cr.cashPaisa != null && cr.notesTotalPaisa !== cr.cashPaisa) {
    const diff = cr.notesTotalPaisa - cr.cashPaisa;
    warnings.push(
      `নোট গণনা CASH-এর সাথে মিলেনি — নোট মোট ${taka(cr.notesTotalPaisa)}, CASH ${taka(cr.cashPaisa)} (${diff > 0 ? "বেশি" : "কম"} ${taka(Math.abs(diff))})।`,
    );
  }

  const oc = day.openingClosing;
  const ocStarted =
    oc.openingPaisa != null || oc.agentGivePaisa != null || oc.agentTookPaisa != null;
  if (ocStarted) {
    const missing: string[] = [];
    if (oc.openingPaisa == null) missing.push("Opening Balance");
    if (oc.agentGivePaisa == null) missing.push("Agent give cash");
    if (oc.agentTookPaisa == null) missing.push("Agent took cash");
    if (missing.length) warnings.push(`Opening – Closing-এ ${missing.join(", ")} দেওয়া হয়নি।`);
    if (oc.closingPaisa != null && oc.closingPaisa < 0) {
      warnings.push(`Closing Balance ঋণাত্মক (${taka(oc.closingPaisa)}) — Agent took cash বেশি হয়ে গেছে।`);
    }
  }

  const led = day.ledger;
  if (led.countedCashPaisa != null && led.countedCashPaisa !== led.closingPaisa) {
    const diff = led.countedCashPaisa - led.closingPaisa;
    warnings.push(
      `গোনা নগদ Closing Balance-এর সাথে মিলেনি — গোনা ${taka(led.countedCashPaisa)}, Closing ${taka(led.closingPaisa)} (${diff > 0 ? "বেশি" : "কম"} ${taka(Math.abs(diff))})।`,
    );
  }
  if (led.closingPaisa < 0 && led.transactions.length > 0) {
    warnings.push(`হিসাবের Closing Balance ঋণাত্মক (${taka(led.closingPaisa)})।`);
  }
  return warnings;
}

/** Short Bengali status summary of the day (display form). */
export function daySummary(day: DayData): string {
  const parts: string[] = [];
  parts.push(`হিসাব Closing Balance ${taka(day.ledger.closingPaisa)}`);
  if (day.openingClosing.closingPaisa != null) {
    parts.push(`Opening – Closing-এর Closing ${taka(day.openingClosing.closingPaisa)}`);
  }
  if (day.grandBalance.differencePaisa != null) {
    parts.push(
      day.grandBalance.differencePaisa === 0
        ? "Grand Balance মিলেছে"
        : `Difference Grand Balance ${taka(day.grandBalance.differencePaisa)}`,
    );
  }
  if (day.cashRegister.cashPaisa != null) {
    parts.push(`Cash Register CASH ${taka(day.cashRegister.cashPaisa)}`);
  }
  if (day.cashRegister.hasNotes) {
    parts.push(`নোট মোট ${taka(day.cashRegister.notesTotalPaisa)}`);
  }
  return parts.join("। ") + "।";
}

// Deterministic Bengali / Roman-Bengali / English command parser for the
// voice/text agent. This replaces the Muse space runtime's ctx.inference:
// it understands the documented commands (জমা/উত্তোলন/কমিশন/খরচ, Agent
// give/take cash, Mother Balance, Cash Register, Office commission, Input
// Grand Balance lock/unlock, named Name = Amount lines, note counts) with
// amounts in Bengali digits, Bengali number words, Roman Bangla number
// words, or plain digits. No API key needed. If ANTHROPIC_API_KEY or
// OPENAI_API_KEY is set, server/llm.ts is tried first and this parser is
// the fallback (see server/agent.ts).

import type { AgentPage, TxType } from "../shared/types";

export interface AgentOp {
  op:
    | "add_transaction"
    | "set_ledger_opening"
    | "set_counted_cash"
    | "set_oc_opening"
    | "set_agent_give"
    | "set_agent_took"
    | "set_input_grand"
    | "set_mother"
    | "set_grand_cash_register"
    | "set_office_commission"
    | "lock_grand"
    | "unlock_grand"
    | "set_input_cash_register"
    | "add_cash_line"
    | "remove_cash_line"
    | "clear_cash_lines"
    | "set_note_count"
    | "add_note_count"
    | "clear_notes"
    | "query"
    | "unknown";
  amountTaka: number | null;
  count: number | null;
  denomination: number | null;
  name: string | null;
  note: string | null;
  txType: TxType | null;
}

export interface ParsedCommand {
  ops: AgentOp[];
  unclear: boolean;
}

function makeOp(partial: Partial<AgentOp> & { op: AgentOp["op"] }): AgentOp {
  return {
    amountTaka: null,
    count: null,
    denomination: null,
    name: null,
    note: null,
    txType: null,
    ...partial,
  };
}

/* ---------- number words ---------- */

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

// Spelling variants people actually type/say (চন্দ্রবিন্দু dropped, ঊ→উ, etc.)
const BN_VARIANTS: Record<string, number> = {
  "ছয়": 6, "নয়": 9, "উনিশ": 19, "পচিশ": 25, "ছাব্বিস": 26, "উনত্রিশ": 29,
  "পয়ত্রিশ": 35, "সাইত্রিশ": 37, "উনচল্লিশ": 39, "বিয়াল্লিস": 42, "পয়তাল্লিশ": 45,
  "উনপঞ্চাশ": 49, "তিপান্ন": 53, "উনষাট": 59, "পয়ষট্টি": 65, "উনসত্তর": 69,
  "পচাত্তর": 75, "উনআশি": 79, "পচাশি": 85, "উননব্বই": 89, "পচানব্বই": 95,
  "শত": 100, // handled as multiplier too; harmless as a word value
};

const ROMAN_ONES: Record<string, number> = {
  shunno: 0, ek: 1, dui: 2, tin: 3, char: 4, pach: 5, panch: 5, choy: 6, choi: 6,
  sat: 7, shat: 7, aat: 8, at: 8, noy: 9, noi: 9, dosh: 10, dos: 10, egaro: 11,
  baro: 12, tero: 13, chouddo: 14, ponero: 15, sholo: 16, sotero: 17, atharo: 18,
  unish: 19, bish: 20, ekush: 21, baish: 22, teish: 23, chobbish: 24, pochish: 25,
  chabbish: 26, satash: 27, atash: 28, untrish: 29, trish: 30, ektrish: 31,
  botrish: 32, tetrish: 33, choutrish: 34, poytrish: 35, chottrish: 36,
  shaitrish: 37, attrish: 38, unchollish: 39, chollish: 40, ekchollish: 41,
  biyallish: 42, tetallish: 43, chuallish: 44, poytallish: 45, chechollish: 46,
  satchollish: 47, atchollish: 48, unponchash: 49, ponchash: 50, ekanno: 51,
  bahanno: 52, tippanno: 53, chuanno: 54, ponchanno: 55, chhappanno: 56,
  satanno: 57, atanno: 58, unshat: 59, eksotti: 61, bashotti: 62,
  teshotti: 63, choushotti: 64, poyshotti: 65, chheshotti: 66, satshotti: 67,
  atshotti: 68, unsottor: 69, sottor: 70, ekattor: 71, bahattor: 72,
  tiyattor: 73, chuattor: 74, pochattor: 75, chhiyattor: 76,
  satattor: 77, atattor: 78, unashi: 79, ashi: 80, ekashi: 81, birashi: 82,
  tirashi: 83, churashi: 84, pochashi: 85, chhiyashi: 86, satashi: 87,
  atashi: 88, unnobboi: 89, nobboi: 90, ekanobboi: 91, biranobboi: 92,
  tiranobboi: 93, churanobboi: 94, pochanobboi: 95, chhiyanobboi: 96,
  satanobboi: 97, atanobboi: 98, niranobboi: 99,
  // English
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
  eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
  nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60,
  seventy: 70, eighty: 80, ninety: 90,
};
ROMAN_ONES["shatti"] = 60;

const WORD_VALUES = new Map<string, number>();
BN_ONES.forEach((w, i) => WORD_VALUES.set(w, i));
for (const [w, v] of Object.entries(BN_VARIANTS)) WORD_VALUES.set(w, v);
for (const [w, v] of Object.entries(ROMAN_ONES)) WORD_VALUES.set(w, v);
// Attached hundred forms: একশো, পাঁচশো, pachsho...
const HUNDRED_WORDS: Record<string, number> = {
  "একশো": 100, "দুইশো": 200, "তিনশো": 300, "চারশো": 400, "পাঁচশো": 500,
  "ছয়শো": 600, "সাতশো": 700, "আটশো": 800, "নয়শো": 900,
  "একশত": 100, "দুইশত": 200, "তিনশত": 300, "চারশত": 400, "পাঁচশত": 500,
  "ছয়শত": 600, "সাতশত": 700, "আটশত": 800, "নয়শত": 900,
  eksho: 100, duisho: 200, tinsho: 300, charsho: 400, pachsho: 500,
  choysho: 600, satsho: 700, atsho: 800, noysho: 900,
};
for (const [w, v] of Object.entries(HUNDRED_WORDS)) WORD_VALUES.set(w, v);

const MULTIPLIERS = new Map<string, number>([
  ["কোটি", 10_000_000], ["koti", 10_000_000], ["crore", 10_000_000],
  ["লাখ", 100_000], ["লক্ষ", 100_000], ["lakh", 100_000], ["lac", 100_000],
  ["হাজার", 1_000], ["hajar", 1_000], ["hazar", 1_000], ["thousand", 1_000],
  ["শো", 100], ["শত", 100], ["sho", 100], ["shoto", 100], ["hundred", 100],
]);

const FRACTIONS = new Map<string, number>([
  ["দেড়", 1.5], ["derh", 1.5], ["আড়াই", 2.5], ["arai", 2.5],
]);

const BN_DIGITS = "০১২৩৪৫৬৭৮৯";

export function normalizeText(s: string): string {
  return s
    .replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)))
    .toLowerCase()
    .replace(/[।?!,;:()"“”‘’]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

interface NumberExpr {
  value: number;
  start: number; // token index
  end: number; // exclusive
  countSuffix: boolean; // ended with টা/টি (a count, e.g. ত্রিশটা)
}

function stripCountSuffix(token: string): { base: string; count: boolean } {
  for (const suf of ["টা", "টি", "খানা", "ta", "ti"]) {
    if (token.length > suf.length && token.endsWith(suf)) {
      const base = token.slice(0, -suf.length);
      if (WORD_VALUES.has(base) || /^\d+(\.\d+)?$/.test(base)) {
        return { base, count: true };
      }
    }
  }
  return { base: token, count: false };
}

/** Split an attached multiplier, e.g. দশহাজার -> [দশ, হাজার], 5lakh -> [5, lakh]. */
function splitAttached(token: string): string[] {
  for (const m of ["হাজার", "লাখ", "কোটি", "hajar", "hazar", "lakh", "koti"]) {
    if (token.length > m.length && token.endsWith(m)) {
      const head = token.slice(0, -m.length);
      if (WORD_VALUES.has(head) || /^\d+(\.\d+)?$/.test(head)) return [head, m];
    }
  }
  return [token];
}

function isNumberToken(token: string): boolean {
  const { base } = stripCountSuffix(token);
  return (
    /^\d[\d,]*(\.\d+)?$/.test(base) ||
    WORD_VALUES.has(base) ||
    MULTIPLIERS.has(base) ||
    FRACTIONS.has(base) ||
    base === "সাড়ে" ||
    base === "share" ||
    base === "পৌনে"
  );
}

/** Find every number expression (digits or words) in the token list. */
export function findNumbers(tokens: string[]): NumberExpr[] {
  const out: NumberExpr[] = [];
  let i = 0;
  while (i < tokens.length) {
    if (!isNumberToken(tokens[i] ?? "")) {
      i++;
      continue;
    }
    const start = i;
    let total = 0;
    let current = 0;
    let hasCurrent = false;
    let pendingHalf = 0; // সাড়ে X -> X + 0.5
    let countSuffix = false;
    while (i < tokens.length && isNumberToken(tokens[i] ?? "")) {
      const raw = tokens[i] ?? "";
      const { base, count } = stripCountSuffix(raw);
      if (count) countSuffix = true;
      if (base === "সাড়ে" || base === "share") {
        pendingHalf = 0.5;
        i++;
        continue;
      }
      if (base === "পৌনে") {
        pendingHalf = -0.25;
        i++;
        continue;
      }
      const mult = MULTIPLIERS.get(base);
      if (mult != null) {
        if (mult >= 1000) {
          total += (hasCurrent ? current : 1) * mult;
          current = 0;
          hasCurrent = false;
        } else {
          current = (hasCurrent ? current : 1) * mult;
          hasCurrent = true;
        }
        i++;
        continue;
      }
      const frac = FRACTIONS.get(base);
      if (frac != null) {
        current += frac;
        hasCurrent = true;
        i++;
        continue;
      }
      let value: number | null = null;
      if (/^\d[\d,]*(\.\d+)?$/.test(base)) value = Number(base.replace(/,/g, ""));
      else if (WORD_VALUES.has(base)) value = WORD_VALUES.get(base) ?? null;
      if (value == null) break;
      current += value + pendingHalf;
      pendingHalf = 0;
      hasCurrent = true;
      i++;
    }
    if (i > start) {
      out.push({ value: total + current, start, end: i, countSuffix });
    } else {
      i++;
    }
  }
  return out;
}

/* ---------- keyword helpers ---------- */

const FILLER = new Set([
  "টাকা", "taka", "tk", "করো", "কর", "দাও", "দে", "বসাও", "বসা", "যোগ", "হলো",
  "হয়েছে", "আছে", "করে", "koro", "dao", "bosao", "jog", "the", "a", "an",
  "please", "প্লিজ", "টা", "টি", "এর", "তে", "এ", "হবে", "করতে", "দিতে",
]);

function leftoverName(tokens: string[], used: Set<number>): string {
  return tokens
    .filter((t, i) => !used.has(i) && !FILLER.has(t))
    .join(" ")
    .trim();
}

function hasAny(text: string, words: string[]): boolean {
  return words.some((w) => text.includes(w));
}

const DENOMINATIONS = [1000, 500, 200, 100, 50, 20, 10, 5, 2, 1];

/** Parse one segment (no আর/এবং/comma) into at most one op. */
function parseSegment(rawSegment: string, page: AgentPage): AgentOp | null {
  const text = normalizeText(rawSegment);
  if (!text) return null;
  const tokens = text.split(" ").flatMap(splitAttached);
  const numbers = findNumbers(tokens);
  const amount = numbers.find((n) => !n.countSuffix) ?? numbers[0] ?? null;
  const amt = amount ? amount.value : null;

  // Lock / unlock Input Grand Balance.
  if (hasAny(text, ["আনলক", "unlock"])) return makeOp({ op: "unlock_grand" });
  if (hasAny(text, ["লক করো", "লক করে", "লক দাও", "lock koro", "lock kore", "lock dao", "lock it"])) {
    return makeOp({ op: "lock_grand" });
  }

  // Clear notes / lines.
  const clearWords = ["মুছে", "মুছো", "বাদ দাও", "বাদ করো", "clear", "শূন্য করো", "ফাঁকা করো"];
  if (hasAny(text, ["নোট", "note"]) && hasAny(text, clearWords) && !hasAny(text, ["লাইন", "line"])) {
    return makeOp({ op: "clear_notes" });
  }
  if (hasAny(text, ["সব লাইন", "লাইনগুলো", "সবগুলো লাইন", "all line"]) && hasAny(text, clearWords)) {
    return makeOp({ op: "clear_cash_lines" });
  }

  // Note counting: denomination + count, e.g. এক হাজার টাকার নোট ত্রিশটা.
  if (hasAny(text, ["নোট", "note"])) {
    const denomExpr = numbers.find(
      (n) => DENOMINATIONS.includes(n.value) && !n.countSuffix,
    );
    const countExpr =
      numbers.find((n) => n.countSuffix && n !== denomExpr) ??
      numbers.find((n) => n !== denomExpr && Number.isInteger(n.value) && n.value > 0);
    if (denomExpr && countExpr) {
      const add = hasAny(text, ["আরো", "আরও", "aro", "আরেক"]);
      return makeOp({
        op: add ? "add_note_count" : "set_note_count",
        denomination: denomExpr.value,
        count: Math.round(countExpr.value),
      });
    }
  }

  // Remove a named cash line.
  if (hasAny(text, ["লাইন", "line"]) && hasAny(text, ["মুছে", "বাদ", "remove", "delete", "কেটে"])) {
    const used = new Set<number>();
    tokens.forEach((t, i) => {
      if (["লাইন", "line", "মুছে", "মুছো", "বাদ", "দাও", "remove", "delete", "কেটে", "ফেলো", "করো"].includes(t)) used.add(i);
    });
    const name = leftoverName(tokens, used);
    return makeOp({ op: "remove_cash_line", name: name || null });
  }

  const setOp = (op: AgentOp["op"]): AgentOp | null =>
    amt == null ? null : makeOp({ op, amountTaka: amt });

  // Field sets, most specific first.
  if (hasAny(text, ["অফিস কমিশন", "office commission", "office er commission", "office komishon"])) {
    return setOp("set_office_commission");
  }
  if (hasAny(text, ["mother", "মাদার"])) return setOp("set_mother");
  if (
    hasAny(text, ["input grand", "ইনপুট গ্র্যান্ড", "grand balance", "গ্র্যান্ড ব্যালান্স", "গ্র্যান্ড ব্যালেন্স", "grand"])
  ) {
    if (amt != null) return setOp("set_input_grand");
  }
  if (hasAny(text, ["agent give", "এজেন্ট দিল", "এজেন্ট দিয়েছে", "এজেন্ট দিছে", "give cash", "agent dilo", "agent diyeche"])) {
    return setOp("set_agent_give");
  }
  if (hasAny(text, ["agent took", "এজেন্ট নিল", "এজেন্ট নিয়েছে", "এজেন্ট নিছে", "took cash", "agent nilo", "agent niyeche"])) {
    return setOp("set_agent_took");
  }
  if (hasAny(text, ["গোনা নগদ", "গুনে", "গোনা", "counted", "count cash", "gona nogod"])) {
    return setOp("set_counted_cash");
  }
  if (hasAny(text, ["input cash register", "ইনপুট ক্যাশ"])) {
    return setOp("set_input_cash_register");
  }
  if (hasAny(text, ["cash register", "ক্যাশ রেজিস্টার", "ক্যাশ রেজিষ্টার"])) {
    return setOp(page === "cashRegister" ? "set_input_cash_register" : "set_grand_cash_register");
  }
  if (hasAny(text, ["opening", "ওপেনিং"])) {
    return setOp(page === "hisab" ? "set_ledger_opening" : "set_oc_opening");
  }

  // Ledger transactions.
  const txRules: { type: TxType; words: string[] }[] = [
    { type: "deposit", words: ["জমা", "joma", "deposit"] },
    { type: "withdrawal", words: ["উত্তোলন", "উঠানো", "উঠাইছি", "তোলা", "তুলেছি", "uttolon", "tola", "withdraw"] },
    { type: "commission", words: ["কমিশন", "komishon", "commission"] },
    { type: "expense", words: ["খরচ", "khoroch", "khoroc", "expense"] },
  ];
  for (const rule of txRules) {
    if (hasAny(text, rule.words)) {
      if (amt == null) return null; // e.g. "জমা কত হলো" -> query below
      const used = new Set<number>();
      if (amount) for (let i = amount.start; i < amount.end; i++) used.add(i);
      tokens.forEach((t, i) => {
        if (rule.words.some((w) => t.includes(w))) used.add(i);
      });
      const note = leftoverName(tokens, used);
      return makeOp({
        op: "add_transaction",
        txType: rule.type,
        amountTaka: amt,
        note: note || null,
      });
    }
  }

  // Named cash line: "রহিম = ৫০০০" anywhere, or "রহিম পাঁচ হাজার" on the
  // Cash Register page.
  if (amt != null && amount) {
    const used = new Set<number>();
    for (let i = amount.start; i < amount.end; i++) used.add(i);
    tokens.forEach((t, i) => {
      if (t === "=" || t === "লাইন" || t === "line") used.add(i);
    });
    const name = leftoverName(tokens, used).replace(/=$/, "").trim();
    if (text.includes("=") || page === "cashRegister") {
      if (name) return makeOp({ op: "add_cash_line", name, amountTaka: amt });
      if (text.includes("=")) return makeOp({ op: "add_cash_line", name: null, amountTaka: amt });
    }
  }

  // Query: asking about figures, nothing to change.
  if (
    hasAny(text, [
      "কত", "কী অবস্থা", "কি অবস্থা", "দেখাও", "জানাও", "মিলেছে", "মিললো",
      "closing", "ক্লোজিং", "balance", "ব্যালান্স", "hisab", "হিসাব", "koto",
      "how much", "status",
    ])
  ) {
    return makeOp({ op: "query" });
  }

  return null;
}

/**
 * Parse a full command (possibly several operations joined by আর / এবং /
 * commas). Returns ops in order; unclear=true when nothing was understood.
 */
export function parseCommand(text: string, page: AgentPage): ParsedCommand {
  const segments = text
    .split(/[,،;]|\s+আর\s+|\s+এবং\s+|\s+তারপর\s+|\s+and\s+/i)
    .map((s) => s.trim())
    .filter(Boolean);
  const ops: AgentOp[] = [];
  for (const segment of segments.length ? segments : [text]) {
    const op = parseSegment(segment, page);
    if (op) ops.push(op);
  }
  if (ops.length === 0) {
    return { ops: [makeOp({ op: "unknown" })], unclear: true };
  }
  // A lone query among real ops adds nothing; keep order otherwise.
  const real = ops.filter((o) => o.op !== "query");
  return { ops: real.length ? real : ops, unclear: false };
}

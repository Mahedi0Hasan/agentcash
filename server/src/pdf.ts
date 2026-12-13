// Server-side PDF of one day's whole hisab (pdf-lib + @pdf-lib/fontkit,
// embedded subsetted Noto Sans Bengali + Noto Sans, SIL OFL 1.1).
// Built on the server because the phone's in-app webview blocks blob
// downloads and file sharing from client-drawn PDFs.

import "regenerator-runtime/runtime";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import {
BENGALI_BOLD_B64,
BENGALI_REGULAR_B64,
LATIN_BOLD_B64,
LATIN_REGULAR_B64,
} from "./pdfFonts";
import { DENOMINATIONS, TX_LABELS, formatTaka, type DayData } from "./hisab";

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

interface Fonts {
  bn: PDFFont;
  bnBold: PDFFont;
  lat: PDFFont;
  latBold: PDFFont;
}

const isBengali = (ch: string) => {
  const c = ch.codePointAt(0) ?? 0;
  return c >= 0x0980 && c <= 0x09fe;
};

/** Split into Bengali / Latin runs; spaces stay with the previous run. */
function runs(text: string): { text: string; bn: boolean }[] {
  const out: { text: string; bn: boolean }[] = [];
  for (const ch of text) {
    if (ch === " " && out.length > 0) {
      const last = out[out.length - 1];
      if (last) last.text += ch;
      continue;
    }
    const bn = isBengali(ch);
    const last = out[out.length - 1];
    if (last && last.bn === bn) last.text += ch;
    else out.push({ text: ch, bn });
  }
  return out;
}

function textWidth(fonts: Fonts, text: string, size: number, bold: boolean): number {
  return runs(text).reduce((w, r) => {
    const f = r.bn ? (bold ? fonts.bnBold : fonts.bn) : bold ? fonts.latBold : fonts.lat;
    return w + f.widthOfTextAtSize(r.text, size);
  }, 0);
}

function drawText(
  page: PDFPage,
  fonts: Fonts,
  text: string,
  x: number,
  y: number,
  size: number,
  bold: boolean,
  color = rgb(0.11, 0.14, 0.13),
): void {
  let cx = x;
  for (const r of runs(text)) {
    const f = r.bn ? (bold ? fonts.bnBold : fonts.bn) : bold ? fonts.latBold : fonts.lat;
    page.drawText(r.text, { x: cx, y, size, font: f, color });
    cx += f.widthOfTextAtSize(r.text, size);
  }
}

const BN_MONTHS = [
  "জানুয়ারি", "ফেব্রুয়ারি", "মার্চ", "এপ্রিল", "মে", "জুন",
  "জুলাই", "আগস্ট", "সেপ্টেম্বর", "অক্টোবর", "নভেম্বর", "ডিসেম্বর",
];
const BN_DAYS = ["রবিবার", "সোমবার", "মঙ্গলবার", "বুধবার", "বৃহস্পতিবার", "শুক্রবার", "শনিবার"];

export function bengaliDate(date: string): string {
  const d = new Date(`${date}T00:00:00`);
  const day = BN_DAYS[d.getDay()] ?? "";
  const month = BN_MONTHS[d.getMonth()] ?? "";
  return `${day}, ${d.getDate()} ${month} ${d.getFullYear()}`;
}

export async function buildDayPdf(day: DayData): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const fonts: Fonts = {
    bn: await doc.embedFont(b64ToBytes(BENGALI_REGULAR_B64), { subset: true }),
    bnBold: await doc.embedFont(b64ToBytes(BENGALI_BOLD_B64), { subset: true }),
    lat: await doc.embedFont(b64ToBytes(LATIN_REGULAR_B64), { subset: true }),
    latBold: await doc.embedFont(b64ToBytes(LATIN_BOLD_B64), { subset: true }),
  };

  const W = 595.28;
  const H = 841.89;
  const M = 48;
  const RIGHT = W - M;
  const accent = rgb(0.043, 0.431, 0.31);
  const dim = rgb(0.42, 0.45, 0.44);
  const rule = rgb(0.85, 0.87, 0.86);
  const red = rgb(0.7, 0.15, 0.12);

  let page = doc.addPage([W, H]);
  let y = H - M;

  const ensure = (need: number) => {
    if (y - need < M) {
      page = doc.addPage([W, H]);
      y = H - M;
    }
  };
  const line = (color = rule, thickness = 0.7) => {
    page.drawLine({ start: { x: M, y }, end: { x: RIGHT, y }, thickness, color });
  };
  const heading = (text: string) => {
    ensure(44);
    y -= 26;
    drawText(page, fonts, text, M, y, 14, true, accent);
    y -= 8;
    line(accent, 1.1);
    y -= 20;
  };
  const row = (
    label: string,
    paisa: number | null,
    opts: { bold?: boolean; color?: ReturnType<typeof rgb>; suffix?: string } = {},
  ) => {
    ensure(22);
    const size = opts.bold ? 12 : 11.5;
    drawText(page, fonts, label, M, y, size, opts.bold ?? false, opts.color);
    const val = paisa == null ? "—" : `৳${formatTaka(paisa)}${opts.suffix ?? ""}`;
    const w = textWidth(fonts, val, size, opts.bold ?? false);
    drawText(page, fonts, val, RIGHT - w, y, size, opts.bold ?? false, opts.color);
    y -= 20;
  };
  const note = (text: string, color = dim) => {
    ensure(20);
    drawText(page, fonts, text, M, y, 11, false, color);
    y -= 18;
  };

  // Header
  drawText(page, fonts, "Agent Banking Hisab", M, y - 6, 20, true);
  y -= 32;
  drawText(page, fonts, `তারিখ: ${bengaliDate(day.date)} (${day.date})`, M, y, 12, false, dim);
  y -= 14;
  line(accent, 1.6);

  // হিসাব ledger
  heading("হিসাব");
  row("Opening Balance", day.ledger.openingPaisa);
  if (day.ledger.transactions.length === 0) {
    note("আজ কোনো লেনদেন নেই।");
  } else {
    let running = day.ledger.openingPaisa;
    for (const t of day.ledger.transactions) {
      const signed =
        t.type === "deposit" || t.type === "commission" ? t.amountPaisa : -t.amountPaisa;
      running += signed;
      const label = t.note ? `${TX_LABELS[t.type]} — ${t.note}` : TX_LABELS[t.type];
      ensure(22);
      drawText(page, fonts, label, M + 12, y, 11.5, false);
      const val = `${signed >= 0 ? "+" : "-"} ৳${formatTaka(Math.abs(signed))}`;
      drawText(page, fonts, val, RIGHT - 130 - textWidth(fonts, val, 11.5, false), y, 11.5, false);
      const run = `৳${formatTaka(running)}`;
      drawText(page, fonts, run, RIGHT - textWidth(fonts, run, 11.5, false), y, 11.5, false, dim);
      y -= 20;
    }
  }
  row("মোট জমা", day.ledger.totalDepositPaisa);
  row("মোট উত্তোলন", day.ledger.totalWithdrawalPaisa);
  row("মোট কমিশন", day.ledger.totalCommissionPaisa);
  row("মোট খরচ", day.ledger.totalExpensePaisa);
  y -= 2;
  line();
  y -= 20;
  row("Closing Balance", day.ledger.closingPaisa, { bold: true, color: accent });
  if (day.ledger.countedCashPaisa != null) {
    row("গোনা নগদ", day.ledger.countedCashPaisa);
    const diff = day.ledger.countedCashPaisa - day.ledger.closingPaisa;
    if (diff === 0) note("গোনা নগদ Closing Balance-এর সাথে মিলেছে।", accent);
    else row(diff > 0 ? "বেশি" : "কম", Math.abs(diff), { color: red });
  }

  // Opening – Closing
  heading("Opening – Closing Balance");
  row("Opening Balance", day.openingClosing.openingPaisa);
  row("Agent give cash (+)", day.openingClosing.agentGivePaisa);
  row("Agent took cash (-)", day.openingClosing.agentTookPaisa);
  y -= 2;
  line();
  y -= 20;
  row("Closing Balance", day.openingClosing.closingPaisa, {
    bold: true,
    color:
      day.openingClosing.closingPaisa != null && day.openingClosing.closingPaisa < 0
        ? red
        : accent,
  });

  // Grand Balance
  heading("Grand Balance মেলানো");
  row("Input Grand Balance", day.grandBalance.inputGrandPaisa, {
    suffix: day.grandBalance.locked ? " (লক)" : "",
  });
  row("Mother Balance", day.grandBalance.motherPaisa);
  row("Cash Register (+)", day.grandBalance.cashRegisterPaisa);
  row("Balance", day.grandBalance.balancePaisa, { bold: true });
  row("Office commission (-)", day.grandBalance.officeCommissionPaisa);
  row("Total Balance", day.grandBalance.totalBalancePaisa, { bold: true });
  y -= 2;
  line();
  y -= 20;
  const diff = day.grandBalance.differencePaisa;
  row("Difference Grand Balance", diff, {
    bold: true,
    color: diff == null ? undefined : diff === 0 ? accent : red,
    suffix: diff === 0 ? " — মিলেছে" : "",
  });

  // Cash Register + নোট গণনা
  heading("Cash Register");
  row("Input Cash Register", day.cashRegister.inputPaisa);
  for (const l of day.cashRegister.lines) {
    row(l.name ? `${l.name} (-)` : "(নাম ছাড়া) (-)", l.amountPaisa);
  }
  y -= 2;
  line();
  y -= 20;
  row("CASH", day.cashRegister.cashPaisa, {
    bold: true,
    color:
      day.cashRegister.cashPaisa != null && day.cashRegister.cashPaisa < 0 ? red : accent,
  });

  heading("নোট গণনা");
  if (!day.cashRegister.hasNotes) {
    note("নোট গণনা করা হয়নি।");
  } else {
    for (const d of DENOMINATIONS) {
      const n = day.cashRegister.notes.find((x) => x.denomination === d);
      const count = n?.count ?? 0;
      if (count === 0) continue;
      row(`৳${formatTaka(d * 100)} × ${count}টি`, d * count * 100);
    }
    y -= 2;
    line();
    y -= 20;
    row("মোট নোটের টাকা", day.cashRegister.notesTotalPaisa, { bold: true });
    if (day.cashRegister.cashPaisa != null) {
      const nd = day.cashRegister.notesTotalPaisa - day.cashRegister.cashPaisa;
      if (nd === 0) note("নোট গণনা CASH-এর সাথে মিলেছে।", accent);
      else row(nd > 0 ? "CASH-এর চেয়ে বেশি" : "CASH-এর চেয়ে কম", Math.abs(nd), { color: red });
    }
  }

  doc.setTitle(`Agent Banking Hisab — ${day.date}`);
  doc.setCreator("Agent Banking Hisab");
  return doc.save();
}

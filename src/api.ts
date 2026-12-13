// Typed API client for the Vercel serverless routes.
// JSON actions go to POST /api/actions; the PDF comes from GET /api/pdf
// as a blob so the preview, share sheet and download all use the same file.

import type { AgentPage, AgentResult, DayData, TxType } from "../shared/types";

export type { AgentPage, AgentResult, DayData, TxType };

async function call<T>(action: string, args: unknown): Promise<T> {
  const res = await fetch("/api/actions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, args }),
  });
  const data = (await res.json().catch(() => null)) as
    | { result?: T; error?: string }
    | null;
  if (!res.ok || !data || data.error) {
    throw new Error(data?.error ?? "কাজটা হয়নি — আবার চেষ্টা করো।");
  }
  return data.result as T;
}

export interface GrandArgs {
  date: string;
  inputGrandPaisa: number | null;
  motherPaisa: number | null;
  cashRegisterPaisa: number | null;
  officeCommissionPaisa: number | null;
}

export const api = {
  getDay: (args: { date: string }) => call<DayData>("getDay", args),

  saveLedger: (args: {
    date: string;
    openingPaisa: number;
    countedCashPaisa: number | null;
  }) => call<{ ok: boolean }>("saveLedger", args),

  addTransaction: (args: {
    date: string;
    type: TxType;
    amountPaisa: number;
    note: string;
  }) => call<{ id: number }>("addTransaction", args),

  deleteTransaction: (args: { id: number }) =>
    call<{ ok: boolean }>("deleteTransaction", args),

  saveOpeningClosing: (args: {
    date: string;
    openingPaisa: number | null;
    agentGivePaisa: number | null;
    agentTookPaisa: number | null;
  }) => call<{ ok: boolean }>("saveOpeningClosing", args),

  saveGrandBalance: (args: GrandArgs) =>
    call<{ ok: boolean }>("saveGrandBalance", args),

  setGrandLock: (args: { date: string; locked: boolean }) =>
    call<{ ok: boolean }>("setGrandLock", args),

  nextToCashRegister: (args: GrandArgs) => call<DayData>("nextToCashRegister", args),

  saveCashRegister: (args: {
    date: string;
    inputPaisa: number | null;
    lines: { name: string; amountPaisa: number }[];
    notes: { denomination: number; count: number }[];
  }) => call<{ ok: boolean }>("saveCashRegister", args),

  agentCommand: (args: { date: string; page: AgentPage; text: string }) =>
    call<AgentResult>("agentCommand", args),

  /** Fetch the day's PDF as a File (for preview, share sheet, download). */
  async generateDayPdf(args: { date: string }): Promise<{ file: File; fileName: string }> {
    const res = await fetch(`/api/pdf?date=${encodeURIComponent(args.date)}`);
    if (!res.ok) {
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      throw new Error(data?.error ?? "PDF তৈরি হয়নি — আবার চেষ্টা করো।");
    }
    const blob = await res.blob();
    const fileName = `hisab-${args.date}.pdf`;
    return { file: new File([blob], fileName, { type: "application/pdf" }), fileName };
  },
};

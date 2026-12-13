// Shared types between the React client and the Vercel API routes.
// Amounts are integer paisa everywhere (1 taka = 100 paisa).

export type TxType = "deposit" | "withdrawal" | "commission" | "expense";

export type AgentPage = "hisab" | "openingClosing" | "grandBalance" | "cashRegister";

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

export interface AgentResult {
  reply: string;
  spokenReply: string;
  warnings: string[];
  applied: string[];
}

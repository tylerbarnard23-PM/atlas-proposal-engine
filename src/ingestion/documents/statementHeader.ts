import { detectAccountType } from "../normalizers/detectAccountType";
import type { AccountType } from "@/domain/types";

/**
 * Statement-first onboarding: the labelled header lines of a statement, as printed. Only a line that starts with its
 * label counts ("Account: …", "Account Number: …", "Client: …"); nothing is inferred from prose or file names. The
 * account number is kept masked: its last four digits only.
 */
export interface StatementHeader {
  accountName?: string;
  accountType?: AccountType;
  accountNumberMasked?: string;
  clientName?: string;
}

const ACCOUNT_NUMBER = /^\s*Account\s+(?:Number|No\.?|#)\s*:?\s*(.+?)\s*$/i;
const ACCOUNT_NAME = /^\s*Account(?:\s+Name)?\s*:\s*(.+?)\s*$/i;
const CLIENT = /^\s*Client(?:\s+Name)?\s*:\s*(.+?)\s*$/i;

/** "XXXX-4417" → "•••• 4417". Fewer than four digits: not recorded. */
export function maskAccountNumber(raw: string): string | undefined {
  const digits = raw.replace(/\D/g, "");
  return digits.length >= 4 ? `•••• ${digits.slice(-4)}` : undefined;
}

export function statementHeaderOf(lines: string[]): StatementHeader {
  const header: StatementHeader = {};
  for (const line of lines) {
    const number = ACCOUNT_NUMBER.exec(line);
    if (number) {
      header.accountNumberMasked ??= maskAccountNumber(number[1]);
      continue;
    }
    const name = ACCOUNT_NAME.exec(line);
    if (name && !header.accountName) header.accountName = name[1];
    const client = CLIENT.exec(line);
    if (client && !header.clientName) header.clientName = client[1];
  }
  if (header.accountName) header.accountType = detectAccountType(header.accountName);
  return header;
}

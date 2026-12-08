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

/** One account's part of a document: its header lines and everything up to the next account's header. */
export interface AccountSection {
  /** Index of the section's first header line, and one past its last line, in the document's lines. */
  start: number;
  end: number;
  header: StatementHeader;
}

/**
 * A consolidated statement's account sections, in order (the review of 95a80e2). A section starts at an account header
 * line ("Account: …" or "Account Number: …") that the current section already has with a different value: a second
 * name or number opens the next account, while the same one repeated (a page header) continues it. Lines before the first account header are the document's preamble (`preambleEnd`). One
 * section means a single-account statement. Nothing is inferred beyond the labelled lines.
 */
export function accountSections(lines: string[]): { preambleEnd: number; sections: AccountSection[] } {
  const sections: AccountSection[] = [];
  let current: AccountSection | undefined;
  const open = (i: number) => {
    if (current) current.end = i;
    current = { start: i, end: lines.length, header: {} };
    sections.push(current);
    return current;
  };
  lines.forEach((line, i) => {
    const number = ACCOUNT_NUMBER.exec(line);
    if (number) {
      const masked = maskAccountNumber(number[1]) ?? "";
      if (current?.header.accountNumberMasked === masked) return; // the same account's header, repeated on a later page
      const s = current && current.header.accountNumberMasked === undefined ? current : open(i);
      s.header.accountNumberMasked = masked;
      return;
    }
    const name = ACCOUNT_NAME.exec(line);
    if (name) {
      if (current?.header.accountName?.trim().toLowerCase() === name[1].trim().toLowerCase()) return;
      const s = current && current.header.accountName === undefined ? current : open(i);
      s.header.accountName = name[1];
      s.header.accountType = detectAccountType(name[1]);
    }
  });
  // A number too short to mask is recorded as missing.
  for (const s of sections) if (s.header.accountNumberMasked === "") s.header.accountNumberMasked = undefined;
  return { preambleEnd: sections[0]?.start ?? lines.length, sections };
}

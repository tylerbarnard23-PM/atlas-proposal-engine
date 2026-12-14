// #123: a question prefilled from a link (/copilot?q=…) or typed before connecting survives GitHub sign-in. It is
// kept in this tab's sessionStorage only, taken back once on return, and never sent anywhere until the advisor runs
// something.

import { tabMemoryKey } from "@/engines/engagements";
import { ACTIVE_ENGAGEMENT_ID } from "@/store/binding";

export const PENDING_QUESTION_KEY = "stratovell-pending-question";
/** Kept per engagement (multiple clients): a question typed for one client never appears for another. */
const pendingKey = () => tabMemoryKey(PENDING_QUESTION_KEY, ACTIVE_ENGAGEMENT_ID);
const MAX = 2000;

type SessionLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function session(): SessionLike | null {
  try {
    return typeof window !== "undefined" ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

export function savePendingQuestion(q: string, s: SessionLike | null = session()) {
  const text = q.trim().slice(0, MAX);
  try {
    if (!s) return;
    if (text) s.setItem(pendingKey(), text);
    else s.removeItem(pendingKey());
  } catch {
    /* storage unavailable: the question simply isn't kept */
  }
}

/** The kept question, left in place (null when there is none): for a page that shows it without taking it. */
export function peekPendingQuestion(s: SessionLike | null = session()): string | null {
  try {
    const q = s?.getItem(pendingKey());
    return q ? q.slice(0, MAX) : null;
  } catch {
    return null;
  }
}

/** The kept question, removed as it is read (null when there is none). */
export function takePendingQuestion(s: SessionLike | null = session()): string | null {
  try {
    if (!s) return null;
    const q = s.getItem(pendingKey());
    s.removeItem(pendingKey());
    return q ? q.slice(0, MAX) : null;
  } catch {
    return null;
  }
}

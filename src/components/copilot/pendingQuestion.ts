// #123: a question prefilled from a link (/copilot?q=…) or typed before connecting survives GitHub sign-in. It is
// kept in this tab's sessionStorage only, taken back once on return, and never sent anywhere until the advisor runs
// something.

export const PENDING_QUESTION_KEY = "stratovell-pending-question";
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
    if (text) s.setItem(PENDING_QUESTION_KEY, text);
    else s.removeItem(PENDING_QUESTION_KEY);
  } catch {
    /* storage unavailable: the question simply isn't kept */
  }
}

/** The kept question, left in place (null when there is none): for a page that shows it without taking it. */
export function peekPendingQuestion(s: SessionLike | null = session()): string | null {
  try {
    const q = s?.getItem(PENDING_QUESTION_KEY);
    return q ? q.slice(0, MAX) : null;
  } catch {
    return null;
  }
}

/** The kept question, removed as it is read (null when there is none). */
export function takePendingQuestion(s: SessionLike | null = session()): string | null {
  try {
    if (!s) return null;
    const q = s.getItem(PENDING_QUESTION_KEY);
    s.removeItem(PENDING_QUESTION_KEY);
    return q ? q.slice(0, MAX) : null;
  } catch {
    return null;
  }
}

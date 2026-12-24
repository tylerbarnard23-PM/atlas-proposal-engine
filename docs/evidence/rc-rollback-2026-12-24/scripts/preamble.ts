// The browser storage the store saves to, faked before the store loads (each step imports this first).
const data = new Map<string, string>();
const local = {
  getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
  setItem: (k: string, v: string) => void data.set(k, String(v)),
  removeItem: (k: string) => void data.delete(k),
  clear: () => data.clear(),
  key: (i: number) => [...data.keys()][i] ?? null,
  get length() {
    return data.size;
  },
};
(globalThis as { window?: unknown }).window = { localStorage: local, location: { search: "" } };
export const storage = local;

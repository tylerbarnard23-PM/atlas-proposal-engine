import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// The client list (docs/roadmap/MULTI_CLIENT_MANAGEMENT.md section 6) reads browser storage directly. Loading the
// workspace store saves the bound workspace, so nothing the list imports may load it (type-only imports are erased).

const ROOT = path.resolve(__dirname, "..");

function resolve(from: string, spec: string): string | null {
  const base = spec.startsWith("@/") ? path.join(ROOT, "src", spec.slice(2)) : spec.startsWith(".") ? path.resolve(path.dirname(from), spec) : null;
  if (!base) return null;
  for (const c of [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts"), path.join(base, "index.tsx")]) if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  return null;
}

/** Every project module reached through value imports (static, dynamic and re-exports), from `entry`. */
function valueGraph(entry: string): Set<string> {
  const seen = new Set<string>();
  const todo = [entry];
  while (todo.length) {
    const file = todo.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const src = fs.readFileSync(file, "utf8");
    const specs = [
      ...[...src.matchAll(/^\s*(?:import|export)\s+(?!type\b)(?:[^"';]*?\sfrom\s+)?["']([^"']+)["']/gm)].map((m) => m[1]),
      ...[...src.matchAll(/import\(\s*["']([^"']+)["']\s*\)/g)].map((m) => m[1]),
    ];
    for (const s of specs) {
      const r = resolve(file, s);
      if (r) todo.push(r);
    }
  }
  return seen;
}

describe("the client list never loads the workspace store", () => {
  it("reaches no value import of src/store/useStore from /clients", () => {
    const graph = [...valueGraph(path.join(ROOT, "src/app/clients/page.tsx"))].map((f) => path.relative(ROOT, f));
    expect(graph).toContain("src/components/clients/ClientsHome.tsx");
    expect(graph).toContain("src/engines/engagementSummary.ts");
    expect(graph.filter((f) => f === "src/store/useStore.ts")).toEqual([]);
  });

  it("is outside the workstation chrome, which loads the store", () => {
    expect(fs.readFileSync(path.join(ROOT, "src/components/layout/AppShell.tsx"), "utf8")).toMatch(/pathname === "\/clients"/);
  });

  it("is the in-app home", async () => {
    const { HOME, ENGAGEMENT_OVERVIEW } = await import("@/lib/legacyRoutes");
    expect(HOME).toBe("/clients");
    expect(ENGAGEMENT_OVERVIEW).toBe("/dashboard");
  });
});

import Link from "next/link";
import { FileQuestion } from "lucide-react";
import type { MissingTaxFact } from "@/engines/actionTaxFacts";
import { describeTaxFacts } from "@/engines/actionTaxFacts";

// Beside an action that sells a holding: the tax facts it turns on that aren't recorded (or were answered Unknown),
// with where to record them. Information for the advisor; it doesn't block the final PDF.
export function TaxFactsNote({ facts, testId }: { facts: MissingTaxFact[]; testId: string }) {
  const text = describeTaxFacts(facts);
  if (!text) return null;
  return (
    <div data-testid={testId} data-count={facts.length} className="flex items-start gap-1.5 text-[12px] text-ink-800">
      <FileQuestion className="h-3.5 w-3.5 mt-0.5 shrink-0 text-navy-600" />
      <span>
        {text}{" "}
        <Link href="/engagement/portfolio/accounts" className="font-medium text-navy-700 underline underline-offset-2">
          Record in Accounts &amp; Assets
        </Link>
      </span>
    </div>
  );
}

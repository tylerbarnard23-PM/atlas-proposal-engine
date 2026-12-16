import { describe, expect, it } from "vitest";
import { fallbackChoice, missingChoice, type ChoiceInfo } from "@/components/profile/discoveryNavigation";

// Discovery guidance, Codex review of a2b2028: which choice button the outstanding action and guided mode focus.
// A reset control ("Not discussed yet", "Not assessed yet") clears the answer already recorded, and a shortcut
// ("None") replaces a recorded list, so neither may be chosen for a question that has an answer. For a question not
// discussed yet, a level or answer choice comes before any detail field (P2-2: level before rationale).

const b = (o: Partial<ChoiceInfo> = {}): ChoiceInfo => ({ reset: false, shortcut: false, pressed: false, usable: true, ...o });
const reset = (pressed = false) => b({ reset: true, pressed });
const none = () => b({ shortcut: true });
type G = { multiple?: boolean; buttons: ChoiceInfo[] };
const g = (buttons: ChoiceInfo[], multiple = false): G => ({ buttons, multiple });

describe("missingChoice: the first missing single choice, never a reset or replace control", () => {
  it("behaviour answered in part: skips the unpressed reset group and the answered group, lands on the missing answer", () => {
    const groups = [g([reset(false)]), g([b(), b({ pressed: true }), b(), b()]), g([b(), b(), b()])];
    expect(missingChoice(groups)).toEqual({ group: 2, index: 0 });
  });

  it("concentrations with the first intent recorded: the second position's first intent", () => {
    const groups = [g([reset(false)]), g([b({ pressed: true }), b(), b(), b()]), g([b(), b(), b(), b()]), g([b(), b(), b(), b()])];
    expect(missingChoice(groups)).toEqual({ group: 2, index: 0 });
  });

  it("an answered list (reset and None unpressed) offers nothing to choose", () => {
    expect(missingChoice([g([reset(false), none()])])).toBeNull();
    expect(fallbackChoice([g([reset(false), none()])])).toBeNull();
  });

  it("risk assessment not assessed: the first level, before any detail field", () => {
    expect(missingChoice([g([reset(true), b(), b(), b()])])).toEqual({ group: 0, index: 1 });
  });

  it("not discussed, with only a reset in the start group: the first answer in the next group", () => {
    expect(missingChoice([g([reset(true)]), g([b(), b()])])).toEqual({ group: 1, index: 0 });
  });

  it("a not-discussed list keeps its None shortcut for later: missingChoice passes it, fallbackChoice may offer it", () => {
    const groups = [g([reset(true), none()])];
    expect(missingChoice(groups)).toBeNull();
    expect(fallbackChoice(groups)).toEqual({ group: 0, index: 1 });
  });

  it("skips disabled or hidden buttons and multiple-choice groups", () => {
    expect(missingChoice([g([b(), b()], true), g([b({ usable: false }), b()])])).toEqual({ group: 1, index: 1 });
  });

  it("fallbackChoice never offers a reset control, even when nothing else is left", () => {
    expect(fallbackChoice([g([reset(false)]), g([b({ pressed: true })])])).toBeNull();
    expect(fallbackChoice([g([reset(true)]), g([b({ pressed: true }), b()])])).toEqual({ group: 1, index: 1 });
  });
});

import { describe, expect, it } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FirmSettingsView } from "@/components/firm/FirmSettings";
import { SEED_ADVISOR } from "@/data/seedClient";

// Final usability task 6: every Firm input has a visible label tied to it (or, for the colour picker and the hidden file
// input, an accessible name), so a screen reader and a phone user know what each box is.

const PNG_1x1 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
const noop = () => {};

function markup(logo?: string) {
  return renderToStaticMarkup(
    React.createElement(FirmSettingsView, {
      advisor: { ...SEED_ADVISOR, logoDataUrl: logo },
      hexDraft: "#1F3F6E",
      busy: false,
      logoError: null,
      onChange: noop,
      onAccent: noop,
      onDefaultAccent: noop,
      onLogo: noop,
      onRemoveLogo: noop,
    })
  );
}

const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? null;

describe("the Firm page's inputs", () => {
  for (const logo of [undefined, PNG_1x1]) {
    it(`each has an accessible name${logo ? " (with a logo)" : ""}`, () => {
      const html = markup(logo);
      const inputs = html.match(/<input\b[^>]*>/g) ?? [];
      expect(inputs.length).toBeGreaterThanOrEqual(7);
      for (const tag of inputs) {
        const id = attr(tag, "id");
        const labelled = id ? new RegExp(`<label[^>]*\\sfor="${id}"[^>]*>([^<]+)</label>`).exec(html)?.[1]?.trim() : null;
        const name = labelled || attr(tag, "aria-label");
        expect(name, tag).toBeTruthy();
      }
    });
  }

  it("shows a visible label for every text field, tied to it by id", () => {
    const html = markup();
    for (const label of ["Firm name", "Advisor name", "Email", "Phone", "Accent color (hex)"]) {
      const m = new RegExp(`<label[^>]*\\sfor="([^"]+)"[^>]*>${label.replace(/[()]/g, "\\$&")}</label>`).exec(html);
      expect(m, label).not.toBeNull();
      expect(html).toMatch(new RegExp(`<input[^>]*\\sid="${m![1]}"`));
    }
  });

  it("gives every id once", () => {
    const ids = [...markup().matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

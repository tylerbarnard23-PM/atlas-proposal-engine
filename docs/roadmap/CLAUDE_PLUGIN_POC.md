# Stratovell plugin for Claude: proof of concept

**Status:** proof of concept for review, 21 December 2026. It has been tested only with a scripted test client and the fictional Okafor household. It has not been tested with real Claude, and nothing has been installed in any Claude account. Nothing in production was changed.

**Owner decision (21 Dec):** build a lightweight custom plugin rather than fork Claude for Financial Advisors or rebuild the connector. The feasibility assessment that led to this decision was read-only.

## What was built

The plugin lives in `integrations/claude-plugin/stratovell/` and follows Anthropic's documented plugin layout:

| File | Purpose |
| --- | --- |
| `.claude-plugin/plugin.json` | Manifest: name, version and description. |
| `.mcp.json` | One remote `http` server: the connector at Stratovell's primary address, `https://stratovell.vercel.app/api/mcp` (0.1.2; 0.1.0 and 0.1.1 use `https://atlas-proposal-engine.vercel.app/api/mcp`). It has no headers, keys or variables. |
| `skills/stratovell-proposal/SKILL.md` | One skill for preparing an evidence-based proposal (details below). |
| `README.md` | Installation, connection, use and Stop sharing. |
| `NOTICE.md` | Licensing note. |

The package has no executables, no local servers, no hooks or agents, no client data and no credentials. `package.mjs` enforces each of these, `tests/claudePlugin.test.ts` checks them, and `build-zip.mjs` writes the deterministic upload `integrations/claude-plugin/upload/stratovell-plugin-<version>.zip` (5 files). The current version is 0.1.2. The 0.1.0 zip (the 22 December acceptance run) and the 0.1.1 zip stay committed unchanged, and each rebuilds byte for byte from its own commit (22363c6 and ec860e7).

The skill is independently written. It tells Claude to:

- read the share with `get_portfolio_overview`, `get_scope_overview`, `get_client_evidence` and `get_exposures`, then `check_proposal_readiness`;
- choose one of `ask_question`, `maintain_current_mix` or `propose_changes`, and return it once with `propose_allocation`;
- set `share_revision` to the revision it read;
- cite only refs from the evidence, and state uncertainties and an alternative;
- never compute its own portfolio figures, override restrictions, unmask holdings, copy Stratovell data to other connectors, place trades, approve or issue anything.

The skill adds no new authority. Every safeguard is enforced by the connector and Stratovell, not by the skill's wording:

- share revisions;
- consent and masking;
- restrictions;
- deterministic calculations;
- funding checks;
- advisor approval.

The scripted run shows each refusal (evidence README, checks 6–11).

**Licensing.** No Apache-2.0 material from Claude for Financial Advisors was copied. The layout follows Anthropic's public plugin documentation. `NOTICE.md` records this, and lists the obligations that would apply if such material were added later: keep the license and NOTICE, and mark the changes.

## Claude on the web: installation findings

Checked against Anthropic's public documentation on 21 December (sources at the end).

| Question | Finding |
| --- | --- |
| Paid service or add-on? | **None.** Plugins work in Claude on the web on every plan. The Free plan allows one custom connector, so this plugin's connector would be that one. |
| Desktop installation? | **None.** The plugin is uploaded at claude.ai/customize/plugins with **Add → Upload plugin**. Only remote `http` connectors and skills are used in web chat; local servers, hooks and agents would be ignored, and this package has none. |
| Connector discovery | A remote server in `.mcp.json` appears under the plugin's Connectors with a **Connect** button. Claude finds the authorization server from the 401's `resource_metadata` and the two `.well-known` documents. The scripted run confirmed both against the real connector, and the production metadata matched on a read-only GET. |
| OAuth callback | Claude's hosted callback is `https://claude.ai/api/mcp/auth_callback`. Stratovell's allowlist already accepts it (and the claude.com equivalent) and refuses every other callback; see checks 3a–3c. **No allowlist change is needed.** |
| Client registration | Claude registers itself with dynamic client registration as a public client. There is no client secret to configure. |
| PKCE | S256 is required. Anything else gets no consent button (check 5a). |
| `resource` | Must equal the URL as entered. Production returns exactly `https://atlas-proposal-engine.vercel.app/api/mcp`. |
| Reachability | The server must be public on port 443 from Anthropic's network. Production is, and so is a Vercel rehearsal site. A local or loopback site is not. |
| Browser-bound consent | On the web, Connect opens Stratovell's consent page in a new tab of the same browser. Consent shares the engagement saved in that browser, so the advisor must use the browser that holds the Stratovell work. Claude Desktop's choice of browser was not tested, and desktop is out of scope. |
| Organization controls | On Team and Enterprise plans, an Owner can restrict plugin uploads and custom connectors. An Owner may have to allow them first. |

**Authentication verdict: compatible as deployed.** No correction is needed. The OAuth allowlist and authentication were not changed.

## Browser-only real-Claude acceptance test (needs the owner's approval)

This makes real Claude calls, so it runs only when the owner says so. It needs only a browser: no installs, no keys and no console. It is not run on the Gateway by Claude; the owner runs it in their own browser.

**Before you start**

1. Choose the site; this is a decision below.
   - Production: use the current zip as committed (0.1.2, once the dual-domain release has made `https://stratovell.vercel.app` a connector address; until then 0.1.1. The 22 December run used 0.1.0).
   - Rehearsal site: I build a separate zip with `node integrations/claude-plugin/build-zip.mjs --url https://<site>/api/mcp` and hand it over.
2. If Stratovell is already added in Claude as a custom connector (from the 16 December run), disconnect or remove it in Claude's connector settings first. Otherwise Claude has two copies of the same tools. [INSTALL_NOTES.md](../../integrations/claude-plugin/INSTALL_NOTES.md) says which entry to keep during the address migration.

**In Stratovell** (same browser throughout)

3. Open the site and load the fictional Okafor household:
   - import the consolidated sample statement;
   - finish discovery with Confirm & next;
   - confirm the portfolio.
4. Leave the engagement open.

**In Claude**

5. Go to claude.ai/customize/plugins. Choose **Add → Upload plugin** and select the zip.
6. Open the Stratovell plugin. Check that it lists:
   - one connector, **Stratovell**;
   - one skill, **stratovell-proposal**.
7. Choose **Connect** next to Stratovell. A Stratovell tab opens showing "Share an engagement with Claude".
8. Check the engagement named on the consent page:
   - it is the Okafor household (fictional);
   - **Keep every holding unnamed** is selected.

   Then choose **Share**. You return to Claude, connected.
9. In a new chat, send:

   > Prepare an allocation proposal for the household I shared from Stratovell.

**Pass when**

10. Claude reads the share first and checks readiness. It may ask one question.
11. Claude returns one decision with `propose_allocation`. The tool call shows `share_revision`.
12. Claude doesn't state portfolio figures that Stratovell didn't return.
13. In Stratovell (Stratovell AI and Proposal), the draft appears for review, and Deliver shows no new version.
14. Approve only if you choose to. Nothing is approved or issued until you act in Stratovell.
15. In Stratovell, choose **Stop sharing**. Ask Claude anything that uses Stratovell: it can no longer read the share.

**Record**

16. Take screenshots of steps 6, 8, 11, 13 and 15, and note the date. Do not record the screen unless Video 2 is resumed.

**Fail and stop if**

- Connect does not reach Stratovell's consent page.
- Consent returns an error.
- Claude calls `propose_allocation` without reading the share.
- Anything appears approved or issued without your action.

Report what you saw; no troubleshooting in the browser is needed.

## Version 0.1.1 (final polish, 22 December)

The real-Claude acceptance run with 0.1.0 succeeded. It also showed where Claude's description of a proposal could mislead an advisor. 0.1.1 changes the skill text only: the connector, its tools and the package rules are unchanged.

- Readiness is quoted from `check_proposal_readiness`, never as Claude's own verdict or checklist.
- Each holding is named on its own, with its security and its account ("Holding 4 (Microsoft) in Account 1"), never "Holdings 1 and 2". The same security in two accounts is named per account.
- Figures and statements are labelled by source: Stratovell calculated, Claude suggests, Illustrative, and Claude's judgment.
- A fund with no recorded type is reported as "fund type not recorded", never inferred from its name. Single-company concentration is quoted from Stratovell.
- Planned withdrawals, a projected cash shortfall and unconfirmed funding are listed for the advisor, with their accounts.

Masking, consent, evidence citations, `share_revision` enforcement and Stop sharing are unchanged. 0.1.1 has been checked with the scripted test client only. Repeating the real-Claude run with it needs the owner's approval.

**Municipal bond quantity and price (investigation).** The fictional NY State GO 3.5% 2032 line is 200,000 face at 98.85 per 100 = $197,700. The import values it correctly, and the holding quality check recognises the per-100 convention (`quotedPer100`, `quantityPriceBasis`). The share does give Claude each holding's quantity (200,000) and price (98.85), but not the convention, so Claude's own product (about 19.8 million) looks wrong against the $197,700 value. That is the warning Claude raised. It is a description problem, not a valuation defect. 0.1.1 adds a skill rule that bond prices are quoted per 100 of face value, that Claude must not recompute values from quantity and price, and that Stratovell's data-quality results are authoritative. The value review row ("200,000 × $98.85") had the same gap for the advisor; PR #181 labels it "200,000 face × $98.85 per 100". No valuation logic or connector payload changed. Sending the convention to Claude as a field would change the share payload, so it is left for the owner to decide.

## Version 0.1.2 (dual-domain migration)

0.1.2 changes the connector address only: `.mcp.json` names `https://stratovell.vercel.app/api/mcp`, and the README says so. The skill, the tools and the package rules are 0.1.1's.

| Zip | SHA-256 | Connector address |
|-----|---------|-------------------|
| `stratovell-plugin-0.1.0.zip` | `4c1c95f594bbac261ec62ce79f5498cf8b2192c2889a89202807a355b27049f6` | `https://atlas-proposal-engine.vercel.app/api/mcp` |
| `stratovell-plugin-0.1.1.zip` | `ea0b882aae98e2a6556dc9b60ddf9750c96b813111970e998330349b98a296e9` | `https://atlas-proposal-engine.vercel.app/api/mcp` |
| `stratovell-plugin-0.1.2.zip` | `d8aeeecf591b07fb0e66a1eb29cb58446b0c4005971104344910018bd00d731d` | `https://stratovell.vercel.app/api/mcp` |

Each address is its own authorization server ([DUAL_DOMAIN_CONNECTOR.md](DUAL_DOMAIN_CONNECTOR.md)). A connection made with 0.1.1 stays on the original address, and 0.1.2 makes a new connection at the primary address: no token or share moves between them. 0.1.2 works only after the release sets `STRATOVELL_PUBLIC_ORIGINS` on production. Until then the primary address still describes the original address as its resource, and Claude would refuse to connect.

## Limitations

- Scripted only. The test client follows the skill's steps exactly, but a real model may word, order or skip steps differently. Only the acceptance test above shows how Claude uses the skill.
- A skill cannot technically outrank another plugin's skills. The skill asks Claude to prefer it for Stratovell work. The connector's own refusals are what enforce the rules.
- One site per zip. The connector URL is fixed at build time, so a rehearsal site needs its own zip. Only one Stratovell plugin should be installed at a time.
- Desktop and mobile Claude apps were not examined (out of scope; the Gateway is browser-only).
- The Free plan allows one custom connector, so this plugin's connector uses it.
- Team and Enterprise Owners may block uploads.
- Anthropic's plugin directory would also want a LICENSE, an icon and a privacy policy URL. These are not needed for upload and not proposed.

## Decisions for the owner

1. Approve the browser-only real-Claude acceptance test above, and when to run it.
2. Choose the site for it: production, or the isolated rehearsal site (a separate zip).
3. Choose distribution after acceptance:
   - keep zip upload, the simplest option;
   - or publish a marketplace repository, which needs its own repository and is not proposed now.
4. Decide whether to keep the existing custom connector instructions alongside the plugin, or point advisors to the plugin only.

## Sources

- Use plugins in Claude: https://support.claude.com/en/articles/13837440-use-plugins-in-claude
- Plugins overview: https://claude.com/docs/plugins/overview
- Build a plugin: https://claude.com/docs/plugins/build.md
- Platform support: https://claude.com/docs/plugins/platform-support.md
- Connector authentication: https://claude.com/docs/connectors/building/authentication
- Custom remote MCP connectors: https://claude.com/docs/connectors/custom/remote-mcp
- Cowork plugins guide: https://claude.com/docs/cowork/guide/plugins
- Get started with custom connectors: https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp

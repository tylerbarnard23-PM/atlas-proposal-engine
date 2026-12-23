# Stratovell plugin for Claude (proof of concept)

This plugin helps Claude prepare one evidence-based allocation proposal for a household the advisor has shared from Stratovell.

It contains two things:

- **A connection to Stratovell's existing remote connector** (`.mcp.json`). It holds a fixed URL and no keys.
- **One skill**, `stratovell-proposal`. It tells Claude to:
  - work only from the advisor's reviewed evidence and the authorized portfolio data;
  - return a single draft through Stratovell's own tools.

Claude never calculates the authoritative figures, places trades, approves or issues anything. The advisor reviews and approves the draft in Stratovell.

**Status:** this is a proof of concept for review, used with fictional data only. Version 0.1.0 completed one acceptance run with real Claude and a fictional household on 22 December 2026. Version 0.1.1 adds rules from that run on how Claude describes holdings, accounts, readiness, its own suggestions and funding. It has been checked with the scripted test client only. Version 0.1.2 changes only the connector address, to Stratovell's primary address `https://stratovell.vercel.app/api/mcp`; its skill is 0.1.1's. 0.1.0 and 0.1.1 keep the original address and go on working there.

If 0.1.0 or 0.1.1 is installed, remove it before uploading 0.1.2: install only one Stratovell plugin at a time. A connection belongs to the address it was made at: after moving to 0.1.2, connect and share again from `https://stratovell.vercel.app`.

## What you need

- A Claude account on any plan. Plugins work in Claude on the web, with nothing to install on your computer.
  - On a Team or Enterprise plan, an Owner may have to allow plugin uploads and custom connectors first.
  - On the Free plan, Claude allows one custom connector.
- The Stratovell site this plugin points to (`https://stratovell.vercel.app`), open in your browser, with the engagement you want to share.
- No API key, password or other secret. Stratovell registers Claude itself when you connect.

## Install (Claude on the web)

1. Download `stratovell-plugin-0.1.2.zip`.
2. In Claude, open **Customize → Plugins** (claude.ai/customize/plugins).
3. Choose **Add**, then **Upload plugin**, and select the zip.
4. Open the Stratovell plugin's page.
   - **Stratovell** is listed under Connectors.
   - **stratovell-proposal** is listed under Skills.

## Connect

1. On the plugin's page, choose **Connect** next to Stratovell. Claude opens Stratovell's sign-in page in a new tab of the same browser.
2. Stratovell shows its consent page for the engagement open in that browser:
   - Check what will be shared.
   - Choose private or security-specific sharing.
   - Choose **Share**.
3. Claude returns to the conversation, connected.

Use the same browser that holds your Stratovell work. The consent page shares the engagement saved in that browser, and nothing else.

## Use

Start a new chat and ask, for example: "Prepare an allocation proposal for the household I shared from Stratovell."

Claude reads the share, may ask one question, and sends one draft to Stratovell. Open Stratovell to review, edit and approve it.

To stop, choose **Stop sharing** in Stratovell. Claude's access ends at once.

## Pointing at another Stratovell site

The connector URL is fixed in `.mcp.json`, currently `https://stratovell.vercel.app/api/mcp`. For an isolated rehearsal site, build a separate zip with that site's `/api/mcp` URL:

```bash
node integrations/claude-plugin/build-zip.mjs --url https://<site>/api/mcp
```

Install only one Stratovell plugin at a time.

## Licensing

See [NOTICE.md](NOTICE.md).

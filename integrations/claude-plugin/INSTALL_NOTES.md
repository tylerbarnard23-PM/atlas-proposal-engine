# Stratovell in Claude: install notes during the address migration

These notes sit outside the plugin package, so the delivered zips stay exactly as released. The plugin's own
instructions are in [stratovell/README.md](stratovell/README.md).

## If Claude lists two Stratovell entries

While Stratovell moves to its new address, Claude can list two Stratovell entries with the same tools:

| Entry | Address |
| --- | --- |
| Plugin 0.1.0 or 0.1.1, or the custom connector added from Stratovell AI before the move | `https://atlas-proposal-engine.vercel.app/api/mcp` |
| Plugin 0.1.2 | `https://stratovell.vercel.app/api/mcp` |

A connection belongs to the address it was made at, and each address keeps its own saved work in your browser.

1. **Keep the entry whose address matches the Stratovell site where your work is saved.** Stratovell AI shows that
   address under **How to connect Claude**. New work should use `https://stratovell.vercel.app` and plugin 0.1.2.
2. **Remove the other entry in Claude:**
   - a custom connector: [claude.ai/customize/connectors](https://claude.ai/customize/connectors), open the Stratovell
     entry with the other address and remove it;
   - a plugin: [claude.ai/customize/plugins](https://claude.ai/customize/plugins), open the other Stratovell plugin and
     remove it.
3. A share made through the removed entry stays until it expires (24 hours) or you choose **Stop sharing** for it on
   the site where you made it. Removing the entry in Claude doesn't change your work in Stratovell.

If you use both sites, keep both entries: each works only with its own address.

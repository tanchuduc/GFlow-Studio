---
name: gflow-studio
description: Operate Google Flow (Veo 3.1, Omni, Nano Banana) via the gflow MCP server and interactive GFlow Studio UI panel. Use when generating Flow videos/images, switching Flow profiles, checking session auth, browsing or recovering local Flow generations, or opening the GFlow Studio dashboard.
---

# Google Flow Studio (`gflow`)

This plugin provides two MCP servers:
- `gflow_cli`: The native `gflow mcp run` server for generating videos/images, checking auth/credits, and downloading media.
- `gflow_studio`: The interactive **GFlow Studio** MCP App (`open_gflow_studio`) for viewing/switching profiles, browsing local video/image history, and composing prompts visually.

## Quick workflows

1. **Open the visual dashboard:**
   Call `open_gflow_studio` on `gflow_studio` (also accessible from the side pane `+` menu or left sidebar as **GFlow Studio**) to see profiles, live credit balances, consumption history, and media catalog.
2. **Track & report credits in chat:**
   - Before every Flow video/image generation, edit, extend, or upscale, call `gflow_credit_report` (`phase: "before"`, `profile`, `action`, `model`).
   - Immediately after completion, call `gflow_credit_report` (`phase: "after"`, `profile`, `action`, `model`, `note`) to render the inline **Google Flow Credits** card in chat with exact credits consumed and remaining balance.
   - To inspect remaining balance on demand, call `gflow_credit_report` (`phase: "check"`, `profile`).
3. **Generate video / image:**
   - Default video model: `veo_lite_lp` unless the user requests another model (e.g. `omni-1.2-flash`, `veo-3.1-fast`).
   - Check `tools/gflow-cli/.gflow-local.toml` if present in the workspace to prefer the workspace's configured profile; otherwise use the active default profile from `gflow auth list`.
   - Never run two concurrent video generations on the same Google Flow profile.
3. **Never retry blindly on failure:**
   Before re-submitting a paid generation after a timeout or download error, inspect the local catalog (`gflow data list videos --limit 20 --json`) or open **GFlow Studio** to verify whether a `media_id` was already created and recover/download it instead of spending extra credits.
4. **Switching accounts / profiles:**
   - Use `gflow auth list` (or GFlow Studio UI) to inspect saved profiles.
   - Use `gflow auth use <profile_name>` to change the default profile.
   - For first-time sign-in on a new account, run `gflow auth login --profile <name> --browser chrome --account <email>` so the user can authenticate interactively in Chrome.

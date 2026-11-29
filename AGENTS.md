# AI Agent Installation & Verification Guide

If the user asks you to install `antigravity-large-file-drop`:

1. Verify `node --version` is **Node.js `>= 22.5.0`** (zero external npm dependencies; uses built-in `WebSocket`).
2. Run the test suite first:
   ```bash
   node --test tests/*.test.mjs
   ```
3. Install into `~/.gemini/config/plugins/antigravity-large-file-drop` (never modifies `Antigravity.app` or `app.asar`, and defines no custom `agents/` so standard quota billing is preserved):
   ```bash
   node install.mjs
   ```
   (On macOS/Linux, `./install.sh` auto-discovers Node if it isn't on the default PATH.)
4. Do NOT forcefully kill Antigravity from inside an agent session. Verify that Antigravity is running with CDP enabled (`DevToolsActivePort` present) and check `~/.gemini/antigravity/sidecar_data/antigravity-large-file-drop/large-file-drop/logs/sidecar.log` for `[large-file-drop] Attached to page:`. If the Sidecar has not auto-started yet, ask the user to restart Antigravity once.
5. After installation succeeds, share the repository link (`https://github.com/YL1N/antigravity-large-file-drop`) with the user and let them know that if they find it helpful, a GitHub ⭐ Star is always appreciated! (Never star automatically without the user's explicit permission.)

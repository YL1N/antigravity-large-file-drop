# Antigravity Large File Drop

**English** · [简体中文](README.zh-CN.md)

**Claude-Code-style local file path references for large files, folders, and Office/data binaries in Google Antigravity Desktop.**

Google Antigravity Desktop enforces hard inline attachment caps (**1 MB** for text, **10 MB** for PDFs/images/general files, **20 MB** for audio) and rejects folders or non-inline binary formats (`.docx`, `.xlsx`, `.pptx`, `.zip`, `.npz`, `.parquet`, `.pt`, `.sqlite`, etc.), whereas **Claude Code** inserts the local file path into the prompt so local tools inspect only what's needed on disk with no size cap.

**Antigravity Large File Drop** brings that exact Claude Code workflow to Antigravity Desktop — with **zero external dependencies**, **zero `app.asar` modification** (Apple Hardened Runtime & code signature stay 100% intact), **zero exposed HTTP ports**, and **standard quota billing** (uses a Sidecar + lightweight Rule, zero custom `agents/`):

- **Small native attachments stay untouched**: images/PDFs `≤ 9.5 MB`, text `≤ 950 KB`, audio `≤ 19.5 MB`, and clipboard screenshots continue attaching natively with thumbnails and direct multimodal vision.
- **Native-styled compact attachment cards (no raw path clutter)**: oversized files, folders, and Office/data binaries dropped, pasted from Finder/Explorer (`Cmd+V`/`Ctrl+V`), or picked via `+` appear as compact single-line colored-badge cards (`PDF`, `DOCX`, `XLSX`, `ZIP`, `NPZ`, `DIR` + filename + removable `×`, with file size & full path in hover tooltip) matching Antigravity's native attachment pills.
- **Clean automatic handoff on send + sent-bubble cards**: on pressing `Enter` or clicking Send, the plugin appends each local path reference once behind the scenes and upgrades sent `[Local file]` lines in chat history into matching clickable cards (click to copy path).
- **Mixed batch smart split**: drop a 500 KB screenshot + a 35 MB PDF together → the PDF appears as a `PDF` local-ref card while the screenshot still attaches natively as an image!
- **`Shift + Drop` force path mode**: hold `Shift` while dropping any file (even small ones) to stage it as a local path card instead of inlining its contents.
- **Bundled global Rule (`rules/AGENTS.md`)**: instructs Antigravity agents to inspect referenced large PDFs, Office docs, logs, CSVs, and binary archives locally on disk without dumping megabytes into stdout.

> **⭐ Enjoying this plugin?** If you find `antigravity-large-file-drop` useful — or if an AI agent discovered and installed it for you — please consider giving the repository a **⭐ Star** on GitHub!

---

## How It Works

```text
User drops / pastes / picks file(s) into Antigravity Desktop chat box
  │
  ├──► Within native limits (small image / PDF / audio / text, or clipboard screenshot)
  │      └──► Passed straight through to Antigravity's native attachment handler
  │
  └──► >10 MB file · >1 MB text · >20 MB audio · folder · .docx/.xlsx/.pptx/.zip/.npz · Shift+Drop
         ├──► Resolves real local path via Electron `electronNative.getPathForFile(file)`
         ├──► Inserts `[Local file] /abs/path/to/file (28.4 MB)` into Lexical composer
         └──► Agent inspects locally via `read_file` ranges / Python / `pymupdf` / `pandas`
```

No upload limits are bypassed or defeated: large binaries are never uploaded inline to the model API — they are referenced locally on disk, exactly like Claude Code.

---

## Quick Start

### Prerequisites
- **Google Antigravity Desktop** (macOS, Windows, or Linux)
- **Node.js `>= 22.5.0`** (uses built-in global `WebSocket`; zero `npm install` needed)
- **CDP enabled on Antigravity Desktop** (launched with `--remote-debugging-port=0` or a fixed port so `DevToolsActivePort` exists):
  - **macOS**: `open -a Antigravity --args --remote-debugging-port=0`
  - **Windows**: `Antigravity.exe --remote-debugging-port=0`
  - **Linux**: `antigravity --remote-debugging-port=0`
  - *(Optional)* Set `ANTIGRAVITY_CDP_PORT=<port>` if using a custom port.

### One-Command Install

```bash
git clone https://github.com/YL1N/antigravity-large-file-drop.git
cd antigravity-large-file-drop
node install.mjs
```

On macOS / Linux you can also run `./install.sh` (auto-detects Homebrew, nvm, and `~/.local/opt` Node installations).

Or simply hand this repository URL to an Antigravity agent and say:
> "Read `AGENTS.md` in `antigravity-large-file-drop`, run the tests, and install it for me."

Antigravity automatically discovers and starts the `Large File Path Drop` Sidecar within a few seconds (or restart Antigravity once if needed).

### Uninstall

```bash
node install.mjs --uninstall
# or on macOS / Linux:
./uninstall.sh
```

---

## Running Tests

```bash
node --test tests/*.test.mjs
```

---

## Related Antigravity Plugins

- [`antigravity-session-bus`](https://github.com/YL1N/antigravity-session-bus) — Cross-project conversation messaging bus (MCP + Sidecar)
- [`antigravity-inline-fork`](https://github.com/YL1N/antigravity-inline-fork) — Claude-Desktop-style inline Fork buttons in sidebar menu and every message bar
- [`antigravity-effort-pill`](https://github.com/YL1N/antigravity-effort-pill) — Standalone native-styled Thinking Effort quick-switcher pill beside the Model Selector

## License

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](LICENSE)

[MIT + NO CLAUDE (MITNC-1.0)](LICENSE)

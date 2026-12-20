# Antigravity Large File Drop

[English](README.md) · **简体中文**

**为 Google Antigravity 桌面端补齐类 Claude Code 的大文件 / 文件夹 / Office 与数据文件本地路径引用能力。**

Google Antigravity 桌面端默认将拖入聊天框的文件作为**内联多模态附件**直接上传，因此硬性限制了大小（**文本 1 MB / PDF、图片及通用文件 10 MB / 音频 20 MB**），且不支持文件夹和 `.docx`、`.xlsx`、`.pptx`、`.zip`、`.npz`、`.parquet`、`.pt`、`.sqlite` 等常见格式；而 **Claude Code** 是把本地绝对路径插入输入框，由本地工具按需读取磁盘内容，因而完全没有体积上限。

**Antigravity Large File Drop** 把这套体验无痛带进 Antigravity 桌面端——**零第三方依赖**、**零修改 `app.asar`**（完整保留 macOS Apple Hardened Runtime 与官方签名）、**零开放本地端口**、且**不创建自定义代理（标准配额费率）**：

- **小文件保持原生附件**：≤ 9.5 MB 的图片/PDF、≤ 950 KB 的文本、≤ 19.5 MB 的音频以及剪贴板截图，**完全不动**，继续走 Antigravity 原生缩略图与看图能力；
- **原生同款紧凑单行附件卡片（告别长路径刷屏）**：通过**拖放**、**访达/资源管理器粘贴（`Cmd+V`/`Ctrl+V`）**或 **`+` 选文件**添加超限大文件、文件夹、Office/压缩包/数据文件时，会在输入框顶部渲染与原生小文件同尺寸的紧凑单行圆角卡片（彩色格式角标 `PDF`/`DOCX`/`XLSX`/`ZIP`/`NPZ`/`DIR` + 文件名 + 右上角 `×` 移除键，悬停即可查看大小与完整路径）；
- **发送时单次静默注入 + 消息气泡卡片化**：按下 `Enter` 或点击发送时自动单次附加本地路径引用（含防重机制），且已发送的用户消息气泡中也会自动渲染为简洁的只读文件卡片（点击即可复制完整路径）；
- **混合拖拽智能分流**：一次同时拖入“500 KB 截图 + 35 MB PDF”时，大 PDF 显示为 `PDF` 本地引用卡片，小截图仍自动走原生图片附件；
- **`Shift + 拖放` 强制路径模式**：按住 `Shift` 拖入任意大小的文件，强制以本地引用卡片挂载而不内联塞入 prompt。
- **内置轻量全局规则（`rules/AGENTS.md`）**：自动指导各项目会话使用 `read_file` 分段、`pymupdf`/`pdftotext`、Python 等本地工具按需检查文件，绝不把几十 MB 原文硬倒进上下文。

> **⭐ 支持项目**：如果这个插件帮到了你（或者你是通过 AI Agent 搜索并安装使用的），欢迎给本仓库点一个 **⭐ Star** 支持一下！

---

## 工作原理

```text
用户在 Antigravity 聊天框拖放 / 粘贴 / 通过 + 选取文件
  │
  ├──► 在原生限制内（小图 / 小 PDF / 小音频 / 小文本 / 剪贴板截图）
  │      └──► 原样放行，走 Antigravity 原生附件
  │
  └──► >10 MB 文件 · >1 MB 文本 · >20 MB 音频 · 文件夹 · .docx/.xlsx/.pptx/.zip/.npz · Shift+拖放
         ├──► 通过 Electron `electronNative.getPathForFile(file)` 获取真实本地路径
         ├──► 自动向输入框插入 `[本地文件引用] /绝对路径/文件名 (28.4 MB)`
         └──► Agent 直接通过本地工具按需读取，不上传超限二进制文件
```

本插件不绕过或破解任何服务端上传限制，而是采用与 Claude Code 一致的本地路径引用模式，既安全又不浪费 Token。

---

## 快速开始

### 环境要求
- **Google Antigravity 桌面端**（macOS / Windows / Linux）
- **Node.js `>= 22.5.0`**（使用内置 `WebSocket`，无需 `npm install`）
- **Antigravity 已开启 CDP 调试端口**（启动参数带 `--remote-debugging-port=0` 或固定端口，生成 `DevToolsActivePort`）：
  - **macOS**：`open -a Antigravity --args --remote-debugging-port=0`
  - **Windows**：`Antigravity.exe --remote-debugging-port=0`
  - **Linux**：`antigravity --remote-debugging-port=0`
  - *(可选)* 如使用自定义固定端口，可设环境变量 `ANTIGRAVITY_CDP_PORT`。

### 一键安装

```bash
git clone https://github.com/YL1N/antigravity-large-file-drop.git
cd antigravity-large-file-drop
node install.mjs
```

macOS / Linux 也可直接运行 `./install.sh`（自动探测 Homebrew / nvm / `~/.local/opt` 中的 Node 路径）。

也可以直接把仓库地址交给 Antigravity 对话助手：
> “请阅读 `antigravity-large-file-drop` 里的 `AGENTS.md`，先跑测试，再帮我完成安装。”

安装后 Antigravity 会自动发现并启动 `Large File Path Drop` Sidecar（如未立即挂载，重启一次 Antigravity 即可）。

### 卸载

```bash
node install.mjs --uninstall
# 或在 macOS / Linux：
./uninstall.sh
```

---

## 运行测试

```bash
node --test tests/*.test.mjs
```

---

## 同系列 Antigravity 插件

- [`antigravity-session-bus`](https://github.com/YL1N/antigravity-session-bus) — 跨项目会话通信总线（MCP + Sidecar）
- [`antigravity-inline-fork`](https://github.com/YL1N/antigravity-inline-fork) — 类 Claude Desktop 左侧菜单与每条消息下方内联 Fork 插件
- [`antigravity-effort-pill`](https://github.com/YL1N/antigravity-effort-pill) — 模型选择按钮旁独立 Thinking Effort 快捷切换胶囊

## 开源协议

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](LICENSE)

[MIT + NO CLAUDE (MITNC-1.0)](LICENSE)

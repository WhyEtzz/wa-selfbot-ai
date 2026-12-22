<p align="center">
<img src="https://i.giphy.com/8JCIWBz8oRRLZmZhNn.webp" alt="anime" width="128" height="128"/>
</p>

<p align="center">
<a href="#"><img title="Selfbot AI" src="https://img.shields.io/badge/Selfbot-AI-green?colorA=%23ff0000&colorB=%23017e40&style=for-the-badge"></a>
</p>

<p align="center">
<a href="#"><img title="Node.js" src="https://img.shields.io/badge/Node.js-%3E%3D22-orange.svg?style=for-the-badge&logo=node.js"></a>
<a href="#"><img title="Baileys" src="https://img.shields.io/badge/WA__LIB-Baileys%20%7C%20Zapo-blue.svg?style=for-the-badge&logo=whatsapp"></a>
<a href="#"><img title="AI" src="https://img.shields.io/badge/AI-Freepi-purple.svg?style=for-the-badge"></a>
</p>

<p align="center">
<a href="#"><img title="Platform" src="https://img.shields.io/badge/Platform-Windows%20%7C%20Linux-blue?style=flat-square"></a>
<a href="#"><img title="Dashboard" src="https://img.shields.io/badge/Dashboard-localhost%3A3030-orange?style=flat-square"></a>
<a href="#"><img title="License" src="https://img.shields.io/badge/License-Open%20Source-green?style=flat-square"></a>
</p>

## Information

#### AI-powered WhatsApp selfbot. Just send `.ai <request>`, and the bot handles tasks on its own: web search, terminal, media downloads, creating new features, and more.

#### This script is open to everyone! Buying and selling this script is prohibited!

## Note

* Any issues that arise are the user's responsibility
* All settings are in the `.env` file and can be changed from the dashboard
* A list of installed tools and features is in [`TOOLS.md`](TOOLS.md)
* Do not share `FREEPI_API_KEY` or the contents of the `data/` folder with anyone

## Donate

### - Tip the Author
* [`Saweria`](https://saweria.co/whyetzz)


## This Project Needed

Node.js 22+
FFmpeg
Python + Pillow
Playwright Chromium
yt-dlp (optional)

### Install

Clone this project

```
> git clone <this-repo-url>
> cd wa-selfbot-ai

```

Install the script:

```
> npm install

```

install Chromium dependencies first:

```
> npx playwright install-deps chromium

```

Copy `.env.example` to `.env`, then fill in `FREEPI_API_KEY` (get it at [freepi.ai/dashboard/api](https://freepi.ai/dashboard/api)):

```
> cp .env.example .env

```

### Usage

1. Run The Script

```
> npm start

```

2. Open the dashboard at `http://localhost:3030`, then scan the QR code
3. Send `.menu`, then `.ai <request>` from your own account

Examples:

```
.ai search today's tech news
.ai check remaining server storage
.ai create a weather check feature
.ai download <tiktok/ig link>
.ai turn the photo I replied to into a sticker

```

4. Stop The Script

```
> ctrl + c

```

On a VPS, access the dashboard via SSH tunnel:

```
> ssh -L 3030:localhost:3030 user@server

```

> Enjoyyy

## Commands

| Command | Function |
| --- | --- |
| `.menu` | View the list of commands and features |
| `.ai <command>` | Send a task to the AI |
| `.ai mode self/owner/public` | Change the bot mode |
| `.ai stop` | Stop the running task |
| `ya` / `tidak` | Reply to confirmation (risky terminal commands, install/remove features) |

## Installed Features

* **dl** — download TikTok, Instagram, and Pinterest videos
* **lirik** — search song lyrics from multiple sources
* **sticker** — create WhatsApp stickers and set their EXIF metadata
* **toimg** — convert WebP stickers or images into 512x512 PNGs
* **yt** — download YouTube videos or audio with yt-dlp and ffmpeg
* **interactive** — send interactive WhatsApp messages to a chat

The AI can also create new features on its own via `.ai create feature ...`, then ask for your approval before installing.

## Environment

| Variable | Description |
| --- | --- |
| `WA_LIB` | `baileys` or `zapo` (switching libs requires re-scanning) |
| `PREFIX` | Command prefix, default `.! / #` |
| `FREEPI_API_KEY` | AI API key from freepi.ai |
| `FREEPI_MODEL` | AI model, default `deepseek-v4.1-flash` |
| `DASH_PORT` | Dashboard port, default `3030` |
| `RICH` | `true` or `false` for rich messages (tables, markdown) |
| `MAX_STEPS` | Max AI steps per task, default `10` |
| `LOG_LEVEL` | `normal` or `debug` |
| `MODE` | `self`, `owner`, or `public` |
| `OWNER` | Owner numbers for `owner` mode, separated by commas |
| `AI_BASE_URL`, `AI_API_KEY` | Optional, for other OpenAI-compatible providers |

## Last

#### THANKS TO

* [`ALLAH SWT`]
* [`Baileys`](https://github.com/WhiskeySockets/Baileys)
* [`Baileys`](https://github.com/innovatorssoft/baileys)
* [`Zapo`](https://www.npmjs.com/package/zapo-js)
* [`Playwright`](https://playwright.dev/)
* [`Freepi`](https://freepi.ai/)

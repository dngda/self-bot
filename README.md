<p align="center">
  <img
    src="https://user-images.githubusercontent.com/35982346/123402400-e57d3000-d5d1-11eb-84c0-6881b56ad370.png"
    height="128"
  />
</p>

<p align="center">
  <a href="https://github.com/dngda/self-bot">
  <img title="Whatsapp-Bot" src="https://img.shields.io/badge/Sero Whatsapp Bot-blue?colorB=%23ffd700&style=for-the-badge">
  </a>
    <br>
  🤖 Typescript - Lightweight WhatsApp bot using <a href="https://github.com/WhiskeySockets/Baileys">Baileys</a> Library
  <hr>
</p>
<p align="center">
  <a href="https://github.com/dngda/">
    <img title="Author" src="https://img.shields.io/badge/author-dngda-blue?style=for-the-badge&logo=github" />
  </a>
</p>
<p align="center">
  <a href="https://github.com/dngda/followers">
    <img title="Followers" src="https://img.shields.io/github/followers/dngda?color=blue&style=plastic" />
  </a>
  <a href="https://github.com/dngda/self-bot/stargazers/">
    <img title="Stars" src="https://img.shields.io/github/stars/dngda/self-bot?color=red&style=plastic" />
  </a>
  <a href="https://github.com/dngda/self-bot/network/members">
    <img title="Forks" src="https://img.shields.io/github/forks/dngda/self-bot?color=red&style=plastic" />
  </a>
  <a href="https://github.com/dngda/self-bot/watchers">
    <img
      title="Watching"
      src="https://img.shields.io/github/watchers/dngda/self-bot?label=watchers&color=blue&style=plastic"
    />
  </a>
  <br />
  <a href="https://sonarcloud.io/summary/new_code?id=dngda_self-bot">
    <img src="https://sonarcloud.io/api/project_badges/measure?project=dngda_self-bot&metric=alert_status" alt="Quality
    Gate Status"
  </a>
  <a href="https://sonarcloud.io/summary/new_code?id=dngda_self-bot">
    <img
      src="https://sonarcloud.io/api/project_badges/measure?project=dngda_self-bot&metric=code_smells"
      alt="Code Smells"
    />
  </a>
  <a href="https://sonarcloud.io/summary/new_code?id=dngda_self-bot">
    <img
      src="https://sonarcloud.io/api/project_badges/measure?project=dngda_self-bot&metric=security_rating"
      alt="Security Rating"
    />
  </a>
</p>

## Getting Started

<a href="https://saweria.co/dngda" target="_blank"><img id="wse-buttons-preview" src=".github\saweria.png" height="25" style="border:0px;height:25px;" alt="Trakteer Saya"></a>
<a href="https://trakteer.id/dngda/tip?quantity=1" target="_blank"><img id="wse-buttons-preview" src="https://cdn.trakteer.id/images/embed/trbtn-red-3.png" height="25" style="border:0px;height:25px;" alt="Trakteer Saya"></a>

## Prerequisite

- Star this repository 🌟
- **Node.js `v22+`** and **`pnpm`**
- **`ffmpeg`** installed globally (required for animated stickers, video splitting, audio conversion, and voice notes)
- **Playwright Chromium** (`pnpm exec playwright install chromium`) for browser-based search screenshots
- **`Python 3.11+`** (`python3 --version`) for the video downloader (`youtube-dl-exec` runs the bundled `yt-dlp`, which requires it). After upgrading Python, run `pnpm rebuild youtube-dl-exec` to refresh `yt-dlp`

### How to

Clone this project or download zip:

```bash
git clone https://github.com/dngda/self-bot
cd self-bot
```

Install the dependencies and Chromium browser binary:

```bash
pnpm install
pnpm exec playwright install chromium
```

After changing Node.js versions, rebuild the native SQLite module with
`pnpm rebuild better-sqlite3` before starting the bot.

Setup your `.env` file:

```bash
cp .env.sample .env
```

Fill `.env` with your configuration:

| Variable | Required | Description |
| --- | --- | --- |
| `OWNER_JID` / `OWNER_LID` | Yes | Owner WhatsApp JID (`628xxx@s.whatsapp.net`) and LID (`xxx@lid`) |
| `PREFIX` | Yes | Command prefix or regex character class (default `[.!:>]`) |
| `PACKNAME` / `AUTHOR` | Yes | Default WhatsApp sticker pack name and author |
| `DEBUG_RAW` | No | Set `true` to log raw incoming messages |
| `EXPOSED_API_KEY` | For HTTP API | Bearer / `x-api-key` secret for the exposed Hono API (`http://localhost:3333/send`) |
| `OCR_API_KEY` | For `ocr` | API key from [ocr.space](https://ocr.space/ocrapi) |
| `IMGBB_API_KEY` | For `quotly` media | API key from [imgbb](https://api.imgbb.com/) for uploading quoted images/stickers |
| `GENIUS_API_KEY` | For `lyrics` | API key from [Genius](https://genius.com/api-clients) |
| `QUOTLY_SERVER` | No | Custom Quotly server URL (defaults to `http://localhost:4888`) |
| `EXT_SCRIPT_PATH` | No | Directory containing external `.php` scripts for `exec` / `run` |
| `REMOVEBG_MODEL_PATH` | No | Custom local path for the ONNX model (default `data/models/rmbg-1.4-quantized.onnx`) |
| `REMOVEBG_MODEL_URL` | No | Custom download URL for the ONNX model |
| `REMOVEBG_IDLE_TIMEOUT_MS` | No | Unload ONNX session after idle ms to save RAM (default `300000`, `0` to keep loaded) |

> **Note on Background Removal (`-nobg`)**: Background removal runs **100% locally** via `onnxruntime-node` using [`briaai/RMBG-1.4`](https://huggingface.co/briaai/RMBG-1.4) (no API key needed). On first use, the quantized model (~44 MB) is automatically downloaded and cached in `data/models/rmbg-1.4-quantized.onnx`.

### Usage

Run directly with `tsx` (without compiling):

```bash
pnpm start
```

Development mode (auto-reload with `nodemon` + `tsx`):

```bash
pnpm dev
```

Or compile TypeScript to `build/` and run with Node / PM2:

```bash
pnpm build
node build/index.js
# or with PM2:
pm2 start ecosystem.config.js
```

After running it, scan the QR code shown in the terminal to link your WhatsApp account.

On startup, the bot fetches the latest WhatsApp Web version (falling back to the version bundled with Baileys if the fetch fails), initializes Playwright, restores scheduled reminders, and starts the exposed HTTP API on port `3333`.

The local SQLite adapter bridges Sequelize 6 to `better-sqlite3`. Database operations run synchronously on the Node.js event loop; Sequelize does not yet provide an official `better-sqlite3` dialect.

### Exposed HTTP API

An authenticated [Hono](https://hono.dev/) server runs on `http://localhost:3333` for sending WhatsApp messages programmatically (authenticate with `Authorization: Bearer <EXPOSED_API_KEY>` or `x-api-key: <EXPOSED_API_KEY>`):

- `GET /send` — inspect payload schema
- `POST /send` — send a message with `{ "jid": "628xxx@s.whatsapp.net", "content": { "text": "Hello" }, "options": {} }`

## Features

### Sticker & Image
- **Sticker Creator** (`sticker` / `s`) using [WA-Sticker-Formatter](https://github.com/AlenVelocity/wa-sticker-formatter) — supports images, videos (auto-compressed ≤ 1 MB), APNG, media URLs, rounded (`-r`), cropped (`-c`), custom `packname|author`, and **local AI background removal** (`-nobg`) powered by `onnxruntime-node` (`briaai/RMBG-1.4`, with automatic hole-filling for outlined white cartoons/stickers)
- **Auto-Sticker** per chat (`con autosticker this`) and **Sticker Commands** (`scmd` / `dscmd`)
- **Text to Sticker** (`make` / `makec`), **Emoji Kitchen** (`combine` / `c`), **Quotly** message bubble stickers (`quotly` / `qc` / `qcf`), and **Sticker to Image/Video** (`toimg` / `tomedia`)
- **Meme Caption** rendered locally with `@napi-rs/canvas` (`memefy` / `sm`)
- **Image Tools** — flip/flop (`flip` / `flop`), AI HD upscale & enhance (`hd`), and watermark removal (`removewm` / `rwm` / `rwmhd`)

### Media & Downloader
- **Social Media Video Downloader** (`vdl` / `v`) powered by `yt-dlp` (`youtube-dl-exec`) — supports TikTok, Instagram/Reels, Twitter/X, and YouTube
- **Pinterest Search** (`pint` / `pin`) for images and videos
- **Video to MP3** (`tomp3` / `mp3`) and **Split Video** into 30s clips for WA Status (`vsplit` / `split`)
- **OCR** image-to-text (`ocr` / `itt`)
- **View-Once Media** recovery (`onev` / `1v`, or auto-forward via `con oneview`)

### Tools & Productivity
- **Notes Database** backed by SQLite + [Sequelize](https://sequelize.org/) using `better-sqlite3` via a local compatibility adapter (`notes` / `addnote` / `editnote` / `delnote`)
- **Scheduled Reminders** using cron jobs (`reminders` / `remind` / `updatereminder` / `delreminder` / `delallreminders`)
- **Interactive Checklist & Sorter** (`list` / `cl`, `sort`)
- **Google Text-to-Speech** voice notes (`say` / `tts`)
- **Inline Math Calculator** (`=<expression>` via `mathjs`)

### Browser & Islam
- **Web Search Screenshots** via Playwright (`ddg` / `q` for DuckDuckGo, `gsrc` / `g` for Google)
- **Song Lyrics Search** via Genius (`lyrics` / `ly`)
- **Jadwal Sholat** by Indonesian city/regency (`jsholat` / `jsh`)
- **Al-Qur'an** reader with per-ayah voice note recitation (`surah` / `quran` / `recite`)

### General, Random & Owner
- **Group Hide-Tag** (`tag` / `all`), **Random Reddit Meme** (`meme` / `reddit`), **Dice Roll** (`roll` / `r`), and **Random List Picker** (`pick`)
- **Anti-Delete Messages & Statuses** (`con norevoke`, `con norevoke_status`) + **Contact Status Viewer/Downloader** (`gls` / `gs`)
- **Access & Prefix Management** — self/public mode (`con public`), per-chat `allow`/`deny`/`disb`/`ensb`, dynamic `setprefix`/`resetprefix`/`cekprefix`, and quote-repeat (`-r`)
- **Owner Utilities** — JS/JSON eval (`eval` / `return`), message JSON dump (`dump`), browser context refresh (`rbrowser`), external PHP script runner (`exec` / `run`), startup `#script_*` notes, and the **Exposed HTTP API** (`/send`)

💡 Leave any feature ideas out in this [discussion](https://github.com/dngda/self-bot/discussions) 🙏

## Thanks to

- [`Baileys`](https://github.com/WhiskeySockets/Baileys)
- [`WA-Sticker-Formatter`](https://github.com/AlenVelocity/wa-sticker-formatter)
- [`ONNX Runtime`](https://onnxruntime.ai/) & [`briaai/RMBG-1.4`](https://huggingface.co/briaai/RMBG-1.4)
- [`Playwright`](https://playwright.dev/) & [`Hono`](https://hono.dev/)

# PromptForge

[简体中文](README.md) | English

A local-first prompt orchestration workspace for Vibe Coding. Collect scattered prompts into Threads, arrange them into batches that render into a single ready-to-paste prompt, and archive everything as Markdown files.

Ships as a single executable with the whole UI embedded, data stored in a local SQLite file. No network, no accounts.

![PromptForge UI in dark mode with the light theme window behind it](images/screenshot.png)

The same content in both themes. Theme, color scheme, corner radius and font size are switched in settings, no restart needed.

## Features

- **Thread / Workspace archiving**: one Thread per project or phase, Workspaces for grouping.
- **Inbox**: jot items down, Enter to save; paste multiple paragraphs and they split into separate items automatically.
- **Batch orchestration**: drag items into batches, group and reorder them by section, bulk status changes and bulk delete; the number of draft batches is capped and configurable.
- **Prompt generation**: render a whole batch as Markdown with one click; copying marks it as sent.
- **Progress tracking**: items are pending / in progress / done; sent batches show completion.
- **Undo**: `Ctrl+Z` reverts the last layout change.
- **Rework loop**: drag an item from a sent batch back to the inbox with a reason (not implemented / bug fix / related feature), keeping the link to the original.
- **Prompt optimization**: generate optimization prompts in modes such as professional, concise, grill-me, dedup and reorder; paste the model's reply back to diff and apply.
- **Markdown protocol**: import and export share one document format; exported files can be re-imported without duplicating items.
- **Local data**: single SQLite file, manual backup and restore, deleted threads stay in trash for 30 days.
- **Batteries included**: a fresh database seeds an `Example` workspace with sent batches, sections, drafts and inbox items, so the workflow explains itself.
- **Quick create**: optional auto naming for new threads (`thread_<mmdd_HHMMSS>`), no naming dialog.
- **Appearance**: light / dark / follow system, swappable theme colors and global corner radius.
- **Color schemes**: Default, One Dark, GitHub, Nord, VS Code — all adapted to light and dark modes.
- **UI language**: switch between 简体中文 and English.
- **UI details**: global font size, Windows/Linux-style shortcuts, select-all on rename, multi-select batch dragging.
- **Every state covered**: empty states, loading skeletons, an error screen with one-click copy of the error details, and stacked toasts — no blank page and no full-page spinner.
- **Keyboard accessible**: items can be moved with the keyboard alone (Space to pick up → arrows to move → Space to drop → Esc to cancel), focus rings are a solid 2px, errors and toasts use `role="alert"` / `aria-live`, and motion respects `prefers-reduced-motion`.

### Keyboard

| Action | Shortcut |
| --- | --- |
| Undo | `Ctrl+Z` |
| Save an inbox item | `Enter` (switchable to `Ctrl+Enter` at the bottom of the inbox) |
| New line in the inbox | `Shift+Enter` |
| Save / cancel when editing an item | `Ctrl+Enter` / `Esc` |
| Move an item with the keyboard | Focus it, `Space` to pick up, `↑` `↓` to move, `Space` to drop |
| Close a dialog | `Esc` |

## Quick start

Download the build for your platform from the GitHub Actions **Build** workflow page (Artifacts contain just the executable), then run it (`chmod +x promptforge` first on Linux):

```
promptforge              default start, localhost only, opens the browser
promptforge --remote     allow other devices on the LAN (random access token)
promptforge --remote --password your-password
                         remote access with password login, or set PROMPTFORGE_PASSWORD
promptforge --no-open    do not open the browser automatically
promptforge --data dir   data directory (default: ./data next to the executable)
promptforge --port port  override the port (default 9901)
```

The default address is <http://127.0.0.1:9901>. If the port is taken, the program exits with a message instead of picking another one.

### Data location

- Default: `data/` next to the executable. Copy the binary elsewhere and the data follows; nothing depends on the working directory at startup.
- Custom: pass `--data dir`, e.g. `--data /srv/promptforge-data`.
- Legacy portable layout: an existing `prompt-forge-data` folder next to the binary keeps working.
- For development, `make dev` always uses `./data` in the repo root so `go run` temp dirs can't take the database away.

The database file is `promptforge.db`, backups live in `backups/`.

### Export location

- Default: `export/` under the data directory (i.e. `data/export/`), so database, backups and exported Markdown travel together.
- Each Thread remembers the directory used at its first export; change it any time in the export dialog.

### Docker

Run it with Docker instead (data persists in the `promptforge-data` volume):

```
docker compose up -d                    # port 8080, no password (random token, see docker logs)
PROMPTFORGE_PASSWORD=your-password docker compose up -d
                                        # password login
docker compose up -d --build            # build the image locally
```

Behind a restricted network, override the base images for the build (they are parameterized):

```
docker build -t promptforge \
  --build-arg NODE_IMAGE=docker.m.daocloud.io/library/node:22-alpine \
  --build-arg GO_IMAGE=docker.m.daocloud.io/library/golang:1.20-alpine \
  --build-arg RUNTIME_IMAGE=docker.m.daocloud.io/library/alpine:3.21 .
```

The container listens on `0.0.0.0:8080` in `--remote` mode: with `PROMPTFORGE_PASSWORD` set it uses password login; otherwise it generates a random access token — the full URL (including `?token=…`) is printed by `docker logs promptforge`.

## Build from source

Requires Go 1.20+, Node 18+ and `make`.

```
make deps        # install frontend dependencies
make web         # build the single-file web/dist/index.html only
make build       # web + a binary for the detected local GOOS/GOARCH
make build-all   # all release platforms (plus a Win7 build when GO_WIN7 is set)
make test        # Go tests + frontend typecheck
make lint        # go vet + frontend typecheck
make ci          # full check, including the web/dist artifact consistency check
make dev         # Go server on 9901 + Vite on 5173 with hot reload
make clean       # remove dist/ and dev temp files
```

`make build` hardcodes nothing: it detects `GOOS`/`GOARCH` from the local Go environment and produces `dist/promptforge-<os>-<arch>` (Windows gets `.exe`). The same command works on Windows 7/10/11, Linux amd64 and Linux arm64 without touching the Makefile. The four-platform matrix below belongs to `make build-all` and CI only.

On Windows, use GNU Make (GnuWin32) and make sure Git for Windows' `bin` is on PATH — the Makefile finds `sh.exe` itself and runs every recipe through it. Building the Win7 binary needs Go 1.20.14:

```
make build-all GO_WIN7=D:/dev/tool/go1.20.14/go/bin/go
```

The frontend artifact `web/dist/index.html` is a single file (scripts, styles and icons all inlined) embedded into the executable via `go:embed`. After frontend changes, run `make web` and rebuild.

For development use `make dev`: the Go server runs on 9901 and Vite on 5173, with the page served and APIs proxied by Vite.

## Platforms and browsers

`make build` is unrelated to the table below; it only produces the binary for the local platform. The matrix is for `make build-all` / Actions releases.

| Artifact | OS | Notes |
| --- | --- | --- |
| `promptforge-windows-amd64-win7.exe` | Windows 7+ | built with Go 1.20.14 |
| `promptforge-windows-amd64.exe` | Windows 10+ | latest stable Go |
| `promptforge-linux-amd64` | Linux x86_64 | |
| `promptforge-linux-arm64` | Linux arm64 | |

On Windows 7 use Chrome/Edge 109 or any equivalent Chromium; IE is not supported. The frontend build targets Chrome 109; other platforms have no feature differences.

## Markdown protocol

See [docs/04-Markdown文件协议.md](docs/04-Markdown文件协议.md) for the full format. Key points:

- Exported files always contain every batch and item status of the Thread and can be re-imported repeatedly.
- On import, alignment is by batch title and item order: existing items get updated, extra items are appended, missing ones are reported instead of deleted.
- The document may start with protocol comments; without them, the `---` separator and target type decide.

## Layout

```
cmd/promptforge      entry point, flags and data directory
internal/mdproto     Markdown protocol parsing and rendering
internal/store       SQLite storage, import, undo, backup
internal/docbuild    domain model ↔ protocol model
internal/exporter    export to disk with external-change detection
internal/optimize    optimization prompt generation and result parsing
internal/api         HTTP API
web/                 frontend source (React + Vite), web/dist is the build artifact
images/              screenshots used by this README (dark and light)
scripts/             build helpers (e.g. the artifact consistency check for ci)
docs/                requirements, tech choices, plan and protocol docs
docs/design/         design system: UI audit, tokens, component specs, page plans, acceptance list
```

## Design

The UI follows a tokenized system rather than ad-hoc styles; the full document is [docs/design/05-UI设计系统与改造方案.md](docs/design/05-UI设计系统与改造方案.md):

- **Design tokens**: colors (HSL surface layers plus semantic colors), a type scale, a 4/8px spacing rhythm, four corner-radius levels, layered shadows and a z-index scale — all in `web/src/index.css` and `web/tailwind.config.js`.
- **Component specs**: states and sizes for buttons, inputs, selects, cards, tables, dialogs, toasts, tooltips, badges, progress bars, empty states and skeletons.
- **Accessibility**: body text and status colors meet WCAG AA, the focus ring is a solid 2px ring that does not rely on color alone, and motion respects `prefers-reduced-motion`.
- **Dark mode**: shares one token set with light mode and only swaps surface and foreground layers; each color scheme (Default / One Dark / GitHub / Nord / VS Code) ships both variants.

## License

Internal tool, no open-source license attached yet.

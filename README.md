<div align="center">

![ApiKeel Logo](./docs/logo.jpg)

# ApiKeel

### Open-Source API Design, Testing, OpenAPI 3.1 Auto-Sync, Server-Side Mock, AI Agent & Team Collaboration Platform

English | [简体中文](./README_CN.md)

[![GitHub Release](https://img.shields.io/github/v/release/HaibinZhang1/apiKeel?style=flat-square)](https://github.com/HaibinZhang1/apiKeel/releases/latest)
[![License](https://img.shields.io/github/license/HaibinZhang1/apiKeel?style=flat-square)](https://github.com/HaibinZhang1/apiKeel/blob/main/LICENSE)
[![Downloads](https://img.shields.io/github/downloads/HaibinZhang1/apiKeel/total?style=flat-square)](https://github.com/HaibinZhang1/apiKeel/releases/latest)

[Overview](#what-is-apikeel) · [Key Features](#key-features) · [Preview](#preview) · [Download](#download) · [Deployment](#deployment) · [Client Build](#desktop-client-build) · [Development](#architecture-and-local-development) · [Docs](#documentation)

</div>

---

## What is ApiKeel?

**ApiKeel** is a **100% free, MIT-licensed** API development and collaboration platform built as a modern open-source alternative to **Postman**, **Apifox**, **Insomnia**, and **Hoppscotch** — engineered for both **individual local-first workflows** and **enterprise / air-gapped intranet teams**.

Beyond everyday HTTP/WebSocket/SSE debugging, ApiKeel delivers end-to-end team capabilities out of the box: **OpenAPI 3.1 scheduled auto-sync** with read-only docs separated from personal debug cases, **flexible multi-layer envelope wrapping**, a **server-side & local dual-mode Mock engine**, **API change history & multi-level subscriptions**, **announcements with fillable interactive tables**, a **built-in AI Agent & local MCP server**, and **lightweight hot-patch intranet deployment**.

### Editions & Runtime Modes

| Mode | Target Users | Highlights |
| --- | --- | --- |
| **Web Collaborative Mode** (`BUILD_TARGET=web`) | Teams & intranet deployments | Browser-only (`onlineOnly`), zero client installation, HTTP requests proxied securely via backend with SSRF allowlisting |
| **Tauri Desktop App** (Windows / macOS / Linux) | Individual developers & hybrid teams | Native Rust HTTP engine (`reqwest` + `rustls`), seamless **Offline / Online** switching, local HTTP/WS/SSE Mock & local MCP server |
| **Clean Offline Desktop** (`APIKEEL_CLEAN_BUILD=true`) | Strict air-gapped workstations | Forced `offlineOnly` mode, hides login entry and external official links, customizable app brand name |
| **Intranet Hot-Patch Suite** (`deploy/intranet/`) | Private Linux servers (e.g. Kylin V10 x86_64) | Fixed Docker runtime base + read-only bind-mounted code artifacts; ship **0.35 MB – 11.2 MB** patches with 3s hot updates & one-click rollback |

---

## Key Features

### 1. API Design, Debugging & Protocols
- **HTTP / REST Testing**: Connection pooling and keep-alive reuse, structured TLS certificate error diagnostics, query/header/JSON/form-data/urlencoded/raw/binary bodies, cookie and redirect handling.
- **WebSocket & SSE**: Full-duplex WebSocket testing and live Server-Sent Events (SSE) stream inspection.
- **Environments, Variables & Scripts**: Project & environment variables, shared common headers, and pre-request / post-request scripting (sandboxed `rquickjs` in desktop, Web worker in browser).
- **Import, Export & Sharing**: Import/export **OpenAPI 3.x**, **Postman**, **ApiKeel JSON**, **HTML**, **Word (.docx)**, and **Markdown**; save named response examples (multiple examples per status code); generate password-protected online share links or single-file offline share pages.

### 2. OpenAPI 3.1 Auto-Sync & Read-Only / Debug Separation
- **Scheduled & On-Demand Sync**: Built-in `croner` scheduler with per-project stagger and global concurrency control (`OPENAPI_SYNC_MAX_CONCURRENCY`), plus failure webhook alerts.
- **Rich OpenAPI 3.1 Rendering**: Tree-structured schema tables, field constraints, Chinese API title priority for synced docs, and preserved folder grouping / URL prefixes.
- **Protected Synced Docs + Editable Debug Cases**: Synced folders and docs (`syncMeta.managed`) are strictly read-only to prevent sync drift. Team members maintain personal/shared editable test cases (`DocDebugCase`) and persistent project-admin notes (`DocManualNote`) that are never overwritten by scheduled syncs.

### 3. Flexible Request & Response Envelopes
- Native support for **3-layer enterprise envelopes** (`commonHeader` / `bizHeader` / `bizBody`) as well as **custom envelope templates**.
- Supports static, template, and script-evaluated custom variables, linked HTTP headers, automatic wrapped-payload detection (preventing double-wrapping), and full parity with server-side Mock response envelopes.

### 4. Dual-Mode Mock Engine (Server-Side + Local)
- **Intranet Server-Side HTTP Mock**: Exposed at `/api/mock/:projectId/...` with project-level toggle and optional `x-mock-token` / `?_mockToken=` verification.
  - **3-tier matching priority**: `Enabled HTTP Mock Node > Saved Debug Response Example (default or x-mock-case header) > Auto-generated from API Doc Schema`.
  - **Parameter-driven branching & dynamic echoing**: Match conditions on Body, Query, Header, or Path fields; echo values with `{{$body.*}}`, `{{$query.*}}`, `{{$header.*}}`, `{{$path.*}}`, `{{$reqSeqNo}}`, `{{$isoTime}}`, `{{$uuid}}`, `{{$randomInt}}`, and fallback defaults `{{var | default}}`.
  - **Observability & Organization**: Dedicated Mock folders for HTTP/WebSocket rules, response envelope auto-wrapping, `X-Mock-Source` / `X-Mock-Rule` trace headers, and 7-day call logs.
- **Desktop Local Mock**: Local HTTP, WebSocket, and SSE mock servers powered by Rust (`axum`).
- See the full [Mock Usage Guide](./docs/mock-guide.md) (Chinese, also accessible directly inside the app).

### 5. Built-in AI Agent & Local MCP Server
- **Built-in AI Agent**: Assists with API design, testing, and debugging. Bring your own LLM (**DeepSeek** or any **OpenAI-compatible** endpoint), compatible with offline and intranet deployments.
- **Local MCP Server (Desktop)**: Built-in Model Context Protocol server allowing local AI coding clients (such as Codex) to query or manage offline ApiKeel data, with configurable fixed port, access token authentication, **read-only mode**, and explicit guards for destructive actions.

### 6. Team Collaboration, Change Subscriptions & Announcements
- **Team-Module Workspace & RBAC**: Unlimited teams and members; modules (projects) belong to a primary team with optional **cross-team public read-only visibility**, collaborating teams, direct member permissions (`admin` / `readAndWrite` / `readOnly`), role-based route control (RBAC), recycle bin recovery, and audit history.
- **API Change History & Multi-Level Subscriptions**: Automatic API diff tracking with subscriptions at the **module**, **folder**, or **single-endpoint** level, filterable by change severity (`all` / `structural` / `breaking`), delivered straight to the unified inbox.
- **System & Team Announcements + Interactive Data Collection**:
  - Publish immediately or on a schedule, save drafts, revoke, and target **all users**, **selected teams**, or **specific individuals**.
  - Support deferrable top force banners, mandatory confirmation modals, read/acknowledge/issue feedback tracking, and **disk-backed attachments** (configurable size limit, default 200 MB).
  - **Fillable Interactive Tables**: Embed structured collaboration tables inside announcements with display & fillable columns (`text`, `textarea`, `select`, `multiSelect`, `date`, `number`, `boolean`), per-row assignees, `multi_user` or `single_claim` response modes, and summary export.

### 7. Enterprise Security Baseline & Localization
- **Strict Auth & Request Integrity**: Mandatory JWT verification across all non-public endpoints (both `user` and `official` deployment modes), SHA-256 request signing with nonce replay protection (`REQ_SIGN_TTL_MS`), and automatic state/tab cleanup on logout or account switching.
- **Password Policy & Hardening**: Strong default initial password (`ApiKeel@2026`, overridable via `DEFAULT_USER_PASSWORD`), password complexity enforcement, forced password change on first login or admin reset, and an admin reset CLI script (`reset_admin_password.sh`).
- **SSRF & Rate-Limit Protection**: Unified SSRF guard blocking loopback, link-local/cloud metadata, and database hosts; private network ranges require explicit `PROXY_ALLOWED_PRIVATE_HOSTS` allowlisting; proxy-aware, route-isolated rate limiting (`TRUST_PROXY_HOPS`).
- **Offline-First & 4 Languages**: Local IndexedDB persistence with bidirectional offline/online data conversion; full UI localization in **English**, **Simplified Chinese (`zh-cn`)**, **Traditional Chinese (`zh-tw`)**, and **Japanese (`ja`)**.

---

## Preview

### AI Agent
![AI Agent](./docs/en/agent.gif)

### Server-Sent Events (SSE) & Mock
![SSE](./docs/en/sse.gif)

<details>
<summary><strong>More UI Screenshots: Synced API Docs & Server-Side Mock (Chinese UI)</strong></summary>

#### Synced API Doc & One-Click Mock Creation
![Synced API Doc & Mock](./docs/images/mock/synced-api-doc-mock.png)

#### Project-Level Server Mock Configuration & 3-Layer Envelope
![Mock Service Config](./docs/images/mock/mock-service-config.png)

#### Conditional Parameter Branching in HTTP Mock Node
![Mock Node Conditions](./docs/images/mock/mock-node-condition.png)

</details>

---

## Download

Download pre-built desktop installers for Windows, macOS, and Linux from GitHub Releases:

| Platform | Package | Download |
| --- | --- | --- |
| **Windows** | NSIS `.exe` / MSI `.msi` / MSIX | [GitHub Releases](https://github.com/HaibinZhang1/apiKeel/releases) |
| **macOS** | `.dmg` / `.app` | [GitHub Releases](https://github.com/HaibinZhang1/apiKeel/releases) |
| **Linux** | `.deb` / `.AppImage` / `.rpm` | [GitHub Releases](https://github.com/HaibinZhang1/apiKeel/releases) |

> **Upgrading from an older Electron release (< v0.9.82):** Desktop releases from **v0.9.82** onward are built with **Tauri v2 & Rust**. Before upgrading from an Electron build, back up your local data via **Settings → Local Data → Data Backup / Export**, install the new Tauri package directly from Releases, and restore your backup. Subsequent upgrades use the signed Tauri updater feed.

---

## Deployment

### 1. Docker Compose Quick Start

#### Prerequisites
- Docker & Docker Compose v2

#### First-Time Deployment

```bash
git clone https://github.com/HaibinZhang1/apiKeel.git
cd apiKeel

cp .env.example .env
# Edit .env to set MONGO_ROOT_PASSWORD, PROXY_ALLOWED_PRIVATE_HOSTS, etc.

# Global registry
docker compose pull
docker compose up -d

# Or China mirror registry (Aliyun ACR)
docker compose -f docker-compose.yml -f docker-compose.cn.yml pull
docker compose -f docker-compose.yml -f docker-compose.cn.yml up -d

# Verify health
curl http://localhost
curl http://localhost/api/health
```

#### Initial Admin Sign-In & User Onboarding
1. Open `http://<your-server>` in a browser (or switch to **Online / Internet Mode** in the desktop client and configure your server address).
2. Sign in with the default administrator account:
   - **Username**: `admin`
   - **Default Initial Password**: `ApiKeel@2026` (customizable via `DEFAULT_USER_PASSWORD` before first boot)
3. **Mandatory First-Login Password Change**: You will be prompted to set a strong password (8–64 chars, at least 3 of uppercase, lowercase, digits, and special characters, no whitespace).
4. Go to **Admin Panel → User Management** to create accounts and assign teams/roles.
5. If you ever need to reset the admin password from the server host, run `./reset_admin_password.sh`.

#### Updating & Rollback

```bash
chmod +x update.sh rollback.sh

# Recommended: snapshot-backed update (add --cn for China mirror)
./update.sh

# Roll back to the latest snapshot created by update.sh
./rollback.sh --previous

# Or roll back to a specific snapshot file / tag
./rollback.sh --file current_versions_20260122_120000.txt
```

### 2. Air-Gapped Intranet Deployment & Lightweight Hot Patching

For private Linux servers without internet access (such as **Kylin Linux Advanced Server V10 x86_64**), ApiKeel provides a **Fixed Docker Base + Read-Only Bind-Mounted Code Artifact** deployment kit (`deploy/intranet/`):

- **Initial all-in-one bundle** (~360 MB, includes `mongo:6` + `server` + `web`, omits marketing `website`, exposes only `APP_PORT=18080`):
  ```bash
  ./scripts/build-intranet-bundle.sh
  ```
- **Daily lightweight hot patches** (no Docker required on build machine, generated in 3–10 seconds):
  ```bash
  ./scripts/build-intranet-patch.sh server   # ~0.35 MB (restarts server only)
  ./scripts/build-intranet-patch.sh web      # ~10.8 MB (zero-downtime static mount)
  ./scripts/build-intranet-patch.sh nginx    # < 5 KB
  ./scripts/build-intranet-patch.sh all      # ~11.2 MB
  ```
- **Server-only base upgrade** (when `packages/server/package-lock.json` changes, ~45 MB, skips MongoDB):
  ```bash
  ./scripts/build-intranet-bundle.sh --server-only
  ```
- **Apply / rollback on the intranet host** (with automatic SHA-256 verification, dependency fingerprint drift protection, and backup retention):
  ```bash
  cd /app/ApiKeel
  ./apply-patch.sh /app/apikeel-patch-all-*.tar.gz
  ./apply-patch.sh --status
  ./apply-patch.sh --rollback
  ```

See [docs/intranet-hot-deploy.md](./docs/intranet-hot-deploy.md) and [deploy/intranet/README.md](./deploy/intranet/README.md) for the complete intranet operations manual.

### 3. Key Server Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `MONGODB_URI` | `mongodb://localhost:27017/apikeel` | MongoDB connection string (optional `MONGODB_USER` / `MONGODB_PASS` / `MONGODB_AUTH_SOURCE`) |
| `DEPLOYMENT_TYPE` | `user` | `user` (team/module roles, JWT still enforced) or `official` (strict RBAC server routes + multi-domain website) |
| `PROXY_ALLOWED_PRIVATE_HOSTS` | *(empty)* | Comma-separated allowlist for private IPs/prefixes/CIDRs reachable by HTTP proxy & OpenAPI sync (e.g. `10.20.30.0/24,10.20.31.15`) |
| `PROXY_REQUIRE_AUTH` | `false` (`true` in intranet) | Require valid JWT login to invoke `/api/proxy/http` |
| `REQ_SIGN_TTL_MS` | `60000` (`0` in intranet) | Request signature clock-skew window in ms; set `0` to disable clock-skew check while keeping SHA-256 & nonce verification |
| `OPENAPI_SYNC_MAX_CONCURRENCY` | `3` | Global max concurrent projects during scheduled OpenAPI sync (max `5`) |
| `DEFAULT_USER_PASSWORD` | `ApiKeel@2026` | Initial password for seeded and newly created/imported users (forced change on first login) |
| `ALLOW_EMAIL_REGISTER` / `ALLOW_GUEST_LOGIN` | `false` | Toggle self-service email registration or guest sign-in |
| `TRUST_PROXY_HOPS` | `1` | Number of trusted reverse proxy hops for client IP extraction and rate limiting |
| `ANNOUNCEMENT_ATTACHMENT_MAX_SIZE_MB` | `200` | Max size (MB) per announcement attachment persisted on disk (`UPLOAD_DIR`) |

---

## Desktop Client Build

Users can access ApiKeel directly via browser after server deployment. To build the native Tauri desktop client yourself:

### Prerequisites
- **Node.js**: `>= 22.12.0`
- **Rust**: `>= 1.85` with native toolchain for your target OS
- **macOS**: Xcode Command Line Tools (`xcode-select --install`)
- **Linux**: `libwebkit2gtk-4.1-dev`, `libssl-dev`, `libayatana-appindicator3-dev`, `librsvg2-dev`, `patchelf`, `fakeroot`, `dpkg`
- Native installers must be built on their respective OS (no cross-OS installer bundling).

### Install & Build

```bash
git clone https://github.com/HaibinZhang1/apiKeel.git
cd apiKeel
npm ci && npm run bootstrap
```

> **Tip (Server URL):** After packaging, users can change the backend endpoint anytime in **Settings → App Config → API Endpoint** without rebuilding. To customize the compiled default URL, update `defaultServerUrl` in [packages/web/vite.config.ts](./packages/web/vite.config.ts).

| Command | Description |
| --- | --- |
| `npm run web:build:local:pack` | Compile native Tauri binary for current OS (no installer) |
| `npm run web:build:local:win` | Build Windows NSIS `.exe` and MSI `.msi` installers |
| `npm run web:build:local:win:store` | Build Microsoft Store `.msix` package (requires Windows SDK) |
| `npm run web:build:local:mac` | Build macOS `.dmg` / `.app` bundle on macOS |
| `npm run web:build:local:linux` | Build Linux installers on Linux |
| `npm run build:clean:pack` | Build clean offline-only desktop binary (`APIKEEL_CLEAN_BUILD=true`, supports `build:clean:win/mac/linux` and `APIKEEL_BUILD_NAME`) |
| `npm run web:build` | Build browser-only Web bundle (`packages/web/dist/web`) |
| `npm run web:build:share` | Build single-file offline share page |

Tauri installers are written to `packages/web/src-tauri/target/release/bundle/`, and Microsoft Store packages to `packages/web/release/`.

<details>
<summary><strong>CI Signed Release Workflow Notes</strong></summary>

For tagged releases (`v<version>` matching `packages/web/package.json`), `.github/workflows/build-tauri.yml` requires repository secret `TAURI_SIGNING_PRIVATE_KEY` (and optional `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`) plus variable `TAURI_UPDATER_PUBLIC_KEY` matching `packages/web/src-tauri/tauri.conf.json`. Signed installers and MSIX bundles are uploaded as Actions artifacts for verification and release publishing (`latest.json`). To rebuild an existing tag after a workflow fix, dispatch **Build Tauri** from `main` with `release_tag` set to that tag.

</details>

---

## Architecture and Local Development

### Multi-Package Layout

ApiKeel uses a multi-package repository structure (**not npm workspaces** — the root and each package maintain independent `package-lock.json` files):

| Directory | Role | Tech Stack | Default Local Port |
| --- | --- | --- | --- |
| `packages/web` | Web app + Tauri v2 desktop client | Vue 3, TypeScript, Vite 8, Pinia, Element Plus, Monaco, Rust / Tauri 2 | `4000` |
| `packages/server` | Collaboration, RBAC, OpenAPI sync, Server Mock & HTTP proxy backend | Midway.js v3, Koa, Typegoose / MongoDB, `croner`, ESM | `7001` |
| `packages/website` | Official documentation & marketing site | Next.js 15 (App Router), React 19, Tailwind CSS v4, `next-intl` | `3000` |
| `deploy/` & `scripts/` | Docker Compose, intranet offline bundles & hot-patch tooling | Docker Compose, Nginx, MongoDB 6, Bash | `80` / `18080` |

### Getting Started

1. Ensure **Node.js >= 22.12.0** and **MongoDB** are running (plus **Rust >= 1.85** if developing Tauri desktop features).
2. Install dependencies:
   ```bash
   git clone https://github.com/HaibinZhang1/apiKeel.git
   cd apiKeel

   # Root tools (npm-run-all) + web & server packages
   npm ci && npm run bootstrap

   # Optional: website package
   npm --prefix packages/website ci
   ```
   *(If npm downloads are slow, uncomment `registry=https://registry.npmmirror.com` in `.npmrc`.)*
3. Configure `.env` (copy `.env.example` and adjust `MONGODB_URI` if needed).
4. Start development servers:
   ```bash
   npm run dev        # Starts Tauri desktop (http://localhost:4000) + Server (http://localhost:7001)
   npm run dev:web    # Browser-only web frontend (BUILD_TARGET=web, http://localhost:4000)
   npm run server:dev # Backend only (NODE_ENV=local, http://localhost:7001)
   ```

### Common Development & Verification Commands

| Command | Description |
| --- | --- |
| `npm run dev` | Run Tauri desktop frontend and backend concurrently |
| `npm run dev:web` | Run browser-only frontend (`BUILD_TARGET=web`) |
| `npm run web:dev` | Run Tauri desktop frontend only |
| `npm run server:dev` | Run Midway.js backend in watch mode |
| `npm run web:type-check` | Type-check `packages/web` with `vue-tsc` |
| `npm --prefix packages/web run test:native` | Run Rust native tests (`cargo test`, HTTP/TLS/connection reuse) |
| `npm --prefix packages/server run type-check` | Type-check `packages/server` |
| `npm run server:lint` / `npm run server:lint:fix` | Lint & format backend with `mwts` |
| `npm run server:build` | Compile backend to `packages/server/dist` |
| `npm --prefix packages/website run dev` | Run the Next.js marketing website (`http://localhost:3000`) |

---

## Documentation

- [Server-Side Mock Guide](./docs/mock-guide.md) — Quick start, parameter branching, dynamic placeholders & troubleshooting
- [Intranet Offline Deployment & Hot-Patch Architecture](./docs/intranet-hot-deploy.md) — Build matrix, patch scripts & rollback workflows
- [Intranet Operations Manual](./deploy/intranet/README.md) — Installation, firewall, backup & restore runbook
- [Backend API Reference](./packages/server/API.md) — REST endpoints, DTOs & guard annotations
- [Developer & AI Agent Guide](./AGENTS.md) — Architecture boundaries, conventions & release checklist
- [Privacy Policy](./PRIVACY_POLICY.md)

---

## License

This project is licensed under the **MIT License**. See [LICENSE](./LICENSE) for details.

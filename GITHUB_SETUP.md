# Smart Pilgrim Watch - GitHub Setup & Deployment Guide

## 📋 Project Status
All features implemented and verified:
- ✅ Arabic TTS with English fallback when no Arabic voice
- ✅ AI Guidance Assistant (bounded deterministic + optional server AI)
- ✅ Dark & light color palettes for eye comfort
- ✅ CSS animations & motion system
- ✅ E2E tests passing (19/19, 45 unit tests, 4 e2e:002, 2 phase1, 1 map-gate)
- ✅ Zero external network requests from browser
- ✅ RBAC, demo accounts, synthetic/unapproved labels preserved

---

## 🚀 Step 1: Create GitHub Repository

1. Open: **https://github.com/new**
2. Repository name: `Watch-s-Hajj` *(GitHub automatically lowercases and replaces spaces with hyphens)*
3. **Visibility: Private** (select Private)
4. **Do NOT** initialize with README, .gitignore, or license
5. Click "Create repository"

---

## 📤 Step 2: Push the Project

Run these commands in PowerShell (or Git Bash) **inside** `D:\الساعة`:

```powershell
git init
git add -A
git commit -m "Initial: Smart Pilgrim Watch with Arabic TTS, AI assistant, dark/light polish, motion, English fallback"
git remote add origin https://github.com/YOUR-USERNAME/Watch-s-Hajj.git
git branch -M main
git push -u origin main
```

*Replace `YOUR-USERNAME` with your GitHub username.*

---

## 🌐 Step 3: Make the Repository Public

After the push completes:

1. Go to your repo on GitHub: `https://github.com/YOUR-USERNAME/Watch-s-Hajj`
2. Click **Settings** (gear icon) → scroll to "Danger zone"
3. Click **"Change repository visibility"**
4. Select **Public**
5. Confirm the warning → repository becomes public

---

## 🎯 Step 4: Free Hosting Options

### Option A: GitHub Pages (static browser demo, automatic)

The repo ships `.github/workflows/deploy-pages.yml`. Every push to `main` builds the frontend with `VITE_STATIC_DEMO=1` and `VITE_BASE_PATH=/Watch-s-Hajj/`, then deploys it to Pages.

1. On GitHub: **Settings** → **Pages** → **Build and deployment** → **Source: GitHub Actions** (only needed once; the workflow can also enable it).
2. Push to `main` (or run the **Deploy static demo to GitHub Pages** workflow manually).
3. Wait for the workflow to finish, then open the public URL on **any device**:
   `https://iabai-2005.github.io/Watch-s-Hajj/`

> ℹ️ In this mode there is no remote server. The browser loads a bundled synthetic demo backend (`frontend/src/static/demoBackend.ts` + `fixtures.json`) — a browser-only **fake demo for static hosting**, not the real system or real backend. It mirrors API contracts: demo accounts, role-scoped dashboards, alerts, journeys, telemetry uplinks, deterministic assistant, and a ticking simulation clock. The clearly labelled static fake-only password is `pages-fake-demo-only` (never accepted by the real server). Demo changes are stored in `localStorage`; **Reset demo data** restores the seed. Offline map tiles are not bundled, so the map tab shows an honest banner while synthetic watch positions remain listed. Normal full-stack builds and e2e tests are unaffected because the static backend only activates with `VITE_STATIC_DEMO=1`.
>
> To run the **complete real backend** publicly from GitHub: trigger the **Actions → Full-stack public demo (temporary public link)** workflow — it starts the real Fastify + SQLite server on a GitHub runner and posts a public `https://*.trycloudflare.com` link as a comment on the tracking issue (valid up to ~6 hours per run). Each run generates its own throwaway `DEMO_PASSWORD` on the runner and does not publish it. To let **anyone run the complete project themselves** with one link, send them `https://codespaces.new/IABAI-2005/Watch-s-Hajj?quickstart=1` (free GitHub account required). Their Codespace installs, builds, and starts the real full stack on port 3000 automatically through the dev container; they open the port 3000 preview, read the generated local password with `grep '^DEMO_PASSWORD=' .env`, and sign in as `ops`. A permanent custom domain still needs a Node host (Render, Railway, Fly.io, VPS, etc.).

---

### Option B: Vercel (Full-stack, free tier)

1. Install Vercel CLI: `npm i -g vercel`
2. Login: `vercel login`
3. From the project folder: `vercel`
4. Follow the prompts (choose your team, etc.)
5. Vercel will give you a URL like `https://watch-s-hajj.vercel.app`
6. **Full-stack**: Both frontend UI AND backend API will be hosted
7. Every push to `main` auto-deploys

---

### Option C: Run Locally (No hosting needed)

```powershell
# 1. Build the frontend
npm run build

# 2. Ensure your local .env has DEMO_PASSWORD (required, 16+ chars), JWT_SECRET, FIELD_ENC_KEY_BASE64
$env:DB_PATH='data/demo/spw-demo.sqlite'
node backend/dist/index.js
# Server runs at http://127.0.0.1:3000
# Sign in with username `ops` and the DEMO_PASSWORD from your local .env

# 3. Open in browser
# http://127.0.0.1:3000
# Works offline with demo data, all features including Arabic TTS, AI assistant, dark/light
```

---

## 📱 Step 5: Running on Any Device (on your local network)

After starting the backend (`node backend/dist/index.js`):

1. Find your PC's local IP: `ipconfig` in Windows CMD → look for `IPv4 Address` (e.g., `192.168.1.15`)
2. On any device on the same Wi-Fi, open:
   `http://192.168.1.15:3000`
3. The watch UI loads fully — Arabic TTS, AI assistant, dark/light mode, all animations work.

> 💡 To make it accessible over the internet: use **ngrok** or **Vercel** (Option B).

---

## 🛠️ What's Inside the Repo

| Category | Key Files |
|----------|-----------|
| **Frontend** | `frontend/src/pages/VirtualWatchPage.tsx`, `frontend/src/styles/index.css`, `frontend/src/styles/watch.css`, `frontend/src/components/GuidedPilgrimJourney.tsx` |
| **Backend** | `backend/src/server.ts`, `backend/src/routes/assistant.routes.ts`, `backend/tests/assistant-chat.test.ts` |
| **Arabic TTS** | `frontend/src/pages/VirtualWatchPage.tsx` — `speakArabicText()` with voice preference + English fallback + `voiceschanged` cache |
| **AI Assistant** | Bounded `queryBoundedAssistant` first, then `POST /api/v1/assistant/chat` with Gemini, safety firewall, deterministic fallback |
| **Motion** | Staggered entrance animations, hover/press micro-interactions, `prefers-reduced-motion` support |
| **Colors** | Light: warm paper `#f3efe5` / `#fdfbf6`; Dark: warm charcoal `#121310` / `#1a1c17`; RitualGuidancePanel dark overrides |
| **Tests** | 19 unit test files, 45 tests, E2E: `feature002-watch.spec.ts` (4 passed), `phase1.spec.ts` (2 passed), `map-gate.spec.ts` (1 passed) |

---

## 📝 Important Notes

- **`.env` is gitignored** — never commit API keys. The repo uses placeholder keys only.
- **Arabic voice**: Depends on the device's OS. If no Arabic TTS voice installed → English fallback with clear status message.
- **AI answers**: Never issue religious rulings or change ritual state. Always ends with disclaimer "ليس حكمًا شرعيًا / not a religious ruling".
- **Zero external requests**: Browser makes no network calls after page loads. All data offline (demo SQLite).
- **Demo DB**: `data/demo/spw-demo.sqlite` — reset with `npm run db:reset:demo` if needed.

---

## ✅ Verification Checklist (Run After Push)

```powershell
# From the project root
npm run typecheck    # ✅ must pass
npm run build        # ✅ must pass (vite + tsc)
npm test             # ✅ 19 files, 45 tests pass
npm run test:e2e:002 # ✅ 4 tests pass
npm run test:e2e     # ✅ 2 tests pass  
npm run test:e2e:map-gate # ✅ 1 test pass
```

---

**Need help?**  
Open an issue on the repo or tell me what step is confusing, and I'll walk you through it.

---
*Smart Pilgrim Watch • Phase 1 • Arabic TTS + AI Assistant • Dark & Light • Motion & Polish*
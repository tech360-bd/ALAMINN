# Command Center screenshots

Evidence for the Executive Command Center shell and the Executive Overview
(commit "feat(command-center): fifteen workspaces, a real shell and an
overview backed by the database").

| File | Viewport | Theme | Shows |
|---|---|---|---|
| `overview-light-1440.png` | 1440 × 900, full page | light | Sidebar with the fifteen workspaces, top bar, attention list, workspace cards, activity |
| `overview-dark-1440.png` | 1440 × 900, full page | dark | The same page in the dark theme |
| `overview-light-1280.png` | 1280 × 900, full page | light | Top bar at the narrower desktop width |
| `overview-light-768.png` | 768 × 844, full page | light | Tablet: sidebar hidden behind the menu button |
| `overview-light-390.png` | 390 × 844, full page | light | Phone |
| `overview-dark-360.png` | 360 × 844, full page | dark | Smallest required width |
| `shell-palette-1440-light.png` | 1440 × 900 | light | Command palette (⌘K / Ctrl+K) filtered by "inbox" |
| `shell-collapsed-1440-light.png` | 1440 × 900 | light | Sidebar collapsed to the icon rail |
| `shell-drawer-390-light.png` | 390 × 844 | light | Mobile navigation drawer |

Workspace hubs (B–O), added with the workspace frame:

| File | Viewport | Theme | Shows |
|---|---|---|---|
| `hub-social-light-1440.png` | 1440 × 900 | light | Social Command Center: workspace heading, status, page links, live counters |
| `hub-social-dark-1440.png` | 1440 × 900 | dark | The same hub in the dark theme |
| `hub-ai-digital-twin-light-1440.png` | 1440 × 900 | light | AI Digital Twin, with one counter waiting for a decision |
| `hub-system-health-dark-1440.png` | 1440 × 900 | dark | System Health & Audit, with an unrecorded health probe |
| `hub-automation-light-390.png` | 390 × 844 | light | Automation Studio on a phone |
| `hub-social-dark-390.png` | 390 × 844 | dark | Social Command Center on a phone |

## How they were taken

- Production build (`npm run build`), served by `.next/standalone/server.js`
  on `http://127.0.0.1:3100`.
- Headless Chromium, `prefers-reduced-motion: reduce`, device scale factor 1.
- Signed in as `admin@alaminn.info` on a **disposable SQLite database**
  created by `tests/fixtures/init-sqlite.mjs` and filled by `prisma/seed.ts`.

## What the numbers are

Every counter on the page is read from that disposable database at request
time. The values (for example 4 contacts, 3 overdue tasks, 91 events) are seed
data from a throwaway instance. They are not production figures and no
provider was contacted.

"Recorded health: unknown" and "Scheduled backup: unconfigured" are the real
state of that instance: no health probe had been recorded and no backup status
file was configured.

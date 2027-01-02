# ⚡ FlowState

> **OLED Dark Task Manager, Hourly Time-Blocker & Deep Work Focus App**  
> Designed with fluid Apple iOS physics, local-first privacy, and minimal cognitive friction.

[![Next.js](https://img.shields.io/badge/Next.js-16.4.4-black?style=flat&logo=next.js)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-19.3.0-blue?style=flat&logo=react)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.0+-3178C6?style=flat&logo=typescript)](https://www.typescriptlang.org/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-v4-38B2AC?style=flat&logo=tailwind-css)](https://tailwindcss.com/)
[![Framer Motion](https://img.shields.io/badge/Framer_Motion-11-FF0055?style=flat&logo=framer)](https://www.framer.com/motion/)
[![PWA Ready](https://img.shields.io/badge/PWA-Installable-purple?style=flat)](#-install-on-mobile-pwa)
[![License](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

---

## 📱 Highlights & Features

- **Pure OLED Dark Mode**: Engineered for AMOLED/OLED displays (`#121212` background, `#1E1E1E` elevated cards, `#2E2E2E` subtle borders, `#E44332` coral red accents).
- **Butter-Smooth iOS Motion Physics**: 60fps spring transitions (`SPRING_SHEET`), authentic Apple cubic bezier deceleration curves (`[0.32, 0.72, 0, 1]`), tactile micro-taps, and animated SVG checkmark draws.
- **Three Dynamic Views**:
  - **Today View**: Daily focus progress tracker, collapsible Overdue section with 1-tap batch reschedule, priority badges (P1–P4), and estimated duration chips.
  - **Hourly Timeline Calendar**: Visual 07:00 – 22:00 schedule block with real-time current hour marker and time-slotted focus sprints.
  - **Upcoming Strip**: 14-day interactive mini-calendar with smart date filters (**Tomorrow**, **This Week**, and **Later**).
  - **Browse & Insights**: Projects directory, weekly hour targets, focus velocity & completion streaks, smart filters (Deep Work, Quick Hits, Habits), and 1-click JSON backup/restore.
- **Notion-Style Workspace**:
  - **Sidebar & Favorites**: Persistent sidebar on desktop, slide-in menu on phones. Favorite pages and projects, nested pages tree, emoji page icons.
  - **Rich Pages & Notes**: Block editor with a `/` slash menu (headings, bullet/numbered lists, to-dos, quotes, callouts, code, dividers) plus markdown shortcuts (`# `, `- `, `1. `, `[] `, `> `). Task notes use the same editor.
  - **Tasks Database**: Switch between **List, Board (kanban), Table, and Calendar** views with search, filters, sorting, and group-by.
  - **Properties & Tags**: Status (To do / In progress / Done), `#tags`, and custom properties (text, number, select, date, checkbox) editable inline in the table or in the task sheet.
- **Fully Responsive**: Designed from 320px phones to wide desktops, with safe-area support, bottom-sheet modals on mobile and a sidebar layout on large screens.
- **Deep Focus Mode**: Fullscreen Pomodoro/count-up timer drawer with ambient neon breathing rings, completion chimes, and automatic focus log tracking.
- **Voice "Ramble" Brain Dump & AI Goal Breaker**: Dictate unstructured thoughts using the Web Speech API; powered by OpenRouter LLMs (or offline NLP fallback) to automatically extract actionable tasks, durations, and priorities, as well as breaking down large goals into atomic subtasks.
- **Game Tracker**: A third app in the launcher (press `3`, or open `/games`) for the games you are playing and the ones you have finished. Type a game's name and its cover is found online (Steam store search, then Wikipedia; no API key needed). Add platform, dates, hours, a 1 to 5 star rating and notes, mark a game finished from its card (it asks for the final hours, rating and date), and sync it to your account (`public.games` in `supabase/schema.sql`). Each cover is saved on the device (shrunk to phone size, in the browser's Cache Storage) the first time it shows, so after that it loads instantly and offline; a saved cover is deleted when its game is removed or gets another cover.
- **Links**: An app in the launcher (press `7`, or open `/links`) that keeps Facebook pages, YouTube channels, Instagram, TikTok, X, Telegram, WhatsApp, Spotify and any other links in one place. Paste a link (or tap **Paste**) and it is saved straight away, grouped by app, with the page's real name and picture found in the background (`/api/links/preview`, which only fetches public web pages). Tapping a saved link opens it in its own phone app when the app is installed (on Android through an intent that falls back to the browser, on iPhone through the app's link scheme with a fallback to the web page) and in a new tab on a computer. Star favourites, add notes, search, and sort by newest, last opened or A to Z. Saved on the device first and synced to your account (`public.links`, run [`supabase/links.sql`](supabase/links.sql) once). The admin switches it on for other accounts on the **Users** card. Tests: `npm test` (`src/lib/links.test.ts`, `src/lib/linkPreview.test.ts`) and `npm run test:sql` (`supabase/tests/links_test.sql`).
- **Admin and app access**: Each account gets a row in `public.app_access` (see "App access" in `supabase/schema.sql`). The admin can use every app and, on the home screen's **Users** card, switches Tasks, Kickboxing, Games, Books, Trending and Links on or off for everyone else. New sign-ups get Tasks, Games, Books and Links once [`supabase/app_requests.sql`](supabase/app_requests.sql) is run (Tasks only before that). Everyone else sees Trending, Kickboxing and Master Drive as small locked tiles on the home screen with **Request**; requests land in **Admin → Requests**, where the admin approves (the app is switched on) or rejects. Master Drive requests can only be rejected for now, because it shows the owner's own Google Drives. Tests: `npm test` (`src/lib/appRequests.test.ts`) and `npm run test:sql` (`supabase/tests/app_requests_test.sql`). The database enforces it: an app's tables only answer while the account has that app, and Telegram reminders need Tasks. Switching an app off hides its data and deletes nothing. Set the admin once in the SQL editor: `update public.app_access set role = 'admin' where email = 'you@example.com';`
- **Phone notifications**: Settings → **Phone notifications** turns on notifications for the phone you're on, with a switch for each kind: **Tasks** (a morning summary of what's due today and overdue, at the hour you pick, and each task's Reminder time), **Kickboxing** (a nudge to train at the hour you pick when nothing is logged that day) and **UFC events** (the day before and 10 minutes before the first fight). Each only shows for accounts that have that app. **Send test** checks it. On iPhone it needs iOS 16.4 or later and Flow State opened from its Home Screen icon (Share → Add to Home Screen). How it works: a database timer (`flowstate-push-reminders`, every minute) works out what's due in each person's time zone and queues it, then wakes `/api/push/send`, which sends with web push and reports back; phones that turned notifications off are removed. Both show on the Automations screen. Set it up:
  1. Make VAPID keys once with `npx web-push generate-vapid-keys`, and add to Vercel (Production): `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (your app's address, like `https://your-app.vercel.app`, or `mailto:you@example.com`). Redeploy.
  2. Run [`supabase/automation_runs.sql`](supabase/automation_runs.sql) again, then [`supabase/push_notifications.sql`](supabase/push_notifications.sql).
  3. In the SQL editor, save two Vault secrets: `select vault.create_secret('<a long random string>', 'push_send_secret');` and `select vault.create_secret('https://your-app.vercel.app', 'push_app_url');`. The send route holds no database key; it only answers calls that carry that secret.
- **Desktop wallpaper feed**: `/api/wallpaper` gives the Horizon desktop wallpaper a small read-only summary (today's tasks, focus time, calories, streak, steps, average heart rate, games, books) for the admin's account. To switch it on, run [`supabase/wallpaper_feed.sql`](supabase/wallpaper_feed.sql), then save a secret in the SQL editor: `select vault.create_secret('<output of openssl rand -hex 32>', 'wallpaper_secret');`. The database checks the secret, so neither the app nor the PC holds a database key. Save a new one to cut off a lost PC.
- **Huawei band numbers**: `/api/band` receives workouts and daily totals (steps, active calories, average heart rate, average blood oxygen, sleep) for the admin's account from an Apple Shortcut on the iPhone, which reads them from Apple Health, where Huawei Health writes them. Only workouts from Huawei Health count, and the key can only add numbers, not read them. The desktop wallpaper then counts the band's workouts too, once each when the app logged the same session, and shows the steps and average heart rate. To switch it on, run [`supabase/band_data.sql`](supabase/band_data.sql), run [`supabase/wallpaper_feed.sql`](supabase/wallpaper_feed.sql) again, then save a key: `select vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'band_secret');`. The Shortcut's format is at the top of [`src/lib/bandData.ts`](src/lib/bandData.ts). A workout deleted on the band stays here until it is deleted from `public.band_workouts`.
- **Tech news on Telegram**: Trending → Tech → **Top 3 on Telegram** sends the day's 3 best tech stories each morning (about 8 AM Sri Lanka time), one message a day and never the same story twice. A GitHub job (`.github/workflows/tech-news.yml`, using the `UFC_REFRESH_SECRET` repository secret) calls `/api/trending/tech/daily`; the database picks and sends. Run [`supabase/tech_news.sql`](supabase/tech_news.sql) once to switch it on; until then the switch stays hidden.
- **Automations (admin)**: The home screen's **Automations** card shows how each automated job ran and where it broke: the task and UFC Telegram reminders (database timers), the three-times-a-week GitHub UFC refresh, the Telegram bot webhook, and Telegram messages that Telegram refused. Each job shows when it last ran and whether it is OK, late or failing, with the last error; below is the run log (runs that sent or saved something, and every problem, kept 30 days). **Test all** runs each database job once on the spot and logs every result, marked Test (reminders still only go out when due, never twice). Set it up by running [`supabase/automation_runs.sql`](supabase/automation_runs.sql) after the Telegram and UFC files. Tests: `npm test` (the screen's rules, in `src/lib/automations.test.ts`) and `npm run test:sql` (the database part, on a local Postgres).
- **Delete my account**: Settings → Account → **Delete my account** asks for the password again, then deletes the account and everything in it (tasks, pages, training, games, books, links, friends, Telegram and phone reminders) and clears the device. The admin account can't be deleted from the app. Run [`supabase/account_and_ai_limit.sql`](supabase/account_and_ai_limit.sql) once to switch it on; until then the button says it isn't switched on yet and deletes nothing.
- **AI helper daily limit**: each account can use the AI helper (Ramble and AI Assist) 30 times a day (UTC); the admin has no limit. Change it with `AI_DAILY_LIMIT` in Vercel (0 switches the AI off for everyone but the admin). Past the limit, the app uses its on-device helper and says why. The count lives in the database (`public.ai_usage`, `public.ai_take_call` in [`supabase/account_and_ai_limit.sql`](supabase/account_and_ai_limit.sql)); until that file is run, the helper works without a limit.
- **Universal Search**: Instant live search with filter chips (`All`, `Pending`, `Completed`).
- **Local-First & Offline Ready**: Instant load times with zero server latency. Your data stays in your browser with full offline support.

---

## 🛠️ Tech Stack

- **Framework**: [Next.js 16 (App Router)](https://nextjs.org/)
- **UI Library**: [React 19](https://react.dev/)
- **Language**: [TypeScript](https://www.typescriptlang.org/)
- **Styling**: [Tailwind CSS v4](https://tailwindcss.com/) with PostCSS
- **Animations**: [Framer Motion 11](https://www.framer.com/motion/)
- **Icons**: [Lucide React](https://lucide.dev/)
- **Storage**: Local-First `localStorage` / IndexedDB abstraction with JSON export/import

---

## 🚀 Getting Started (Local Development)

### Prerequisites

- [Node.js](https://nodejs.org/) v20.x or higher
- `npm` or `pnpm`

### Installation

1. **Clone the repository**:
   ```bash
   git clone https://github.com/your-username/flowstate.git
   cd flowstate
   ```

2. **Install dependencies**:
   ```bash
   npm install
   ```

3. **Start the development server**:
   ```bash
   npm run dev
   ```
   > *Note:* FlowState uses Webpack for cross-platform stability on Windows, macOS, and Linux.

4. Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## 🌐 Deploying to GitHub & Vercel

### Step 1: Initialize Git & Push to GitHub

If you haven't initialized a Git repository yet:

```bash
# 1. Initialize git
git init

# 2. Stage all project files (safe: .env and agent/ are automatically ignored)
git add .

# 3. Create initial commit
git commit -m "feat: complete FlowState modern task manager & motion system"

# 4. Link your remote GitHub repository and push
git branch -M main
git remote add origin https://github.com/<your-username>/<your-repo-name>.git
git push -u origin main
```

### Step 2: Deploy to Vercel (1-Click Setup)

1. Go to [Vercel](https://vercel.com/) and log in with your GitHub account.
2. Click **"Add New..."** > **"Project"**.
3. Select your `flowstate` repository from GitHub.
4. In the configuration screen:
   - **Framework Preset**: `Next.js` (automatically detected).
   - **Root Directory**: `./` (leave default).
   - **Build Command**: `npm run build` (or `next build --webpack`).
   - **Install Command**: `npm install`.
5. Click **"Deploy"**.
6. Within ~60 seconds, Vercel will assign you a live HTTPS domain (e.g., `https://flowstate-yourname.vercel.app`).

---

## 📲 How to Install & Use on Your Smartphone (PWA)

FlowState is pre-configured with a Web App Manifest (`manifest.json`) and iOS viewport meta tags (`apple-mobile-web-app-capable`). When installed, it launches **fullscreen** without any browser address bar, exactly like an App Store or Play Store native app.

### On iPhone (iOS Safari)
1. Open your deployed Vercel URL (e.g. `https://flowstate.vercel.app`) in **Safari**.
2. Tap the **Share** button (the square with an arrow pointing upward at the bottom of the screen).
3. Scroll down and tap **"Add to Home Screen"**.
4. Confirm the name as **FlowState** and tap **"Add"**.
5. Launch FlowState from your home screen icon.

### On Android (Chrome / Brave)
1. Open your deployed Vercel URL in **Google Chrome**.
2. Tap the **three-dot menu (⋮)** in the top right corner (or tap the **"Add FlowState to Home screen"** prompt at the bottom).
3. Select **"Install App"** or **"Add to Home screen"**.
4. Tap **"Install"**. FlowState is now available in your app drawer and home screen.

---

## 🗄️ Database & Multi-Device Cloud Sync Guide

### 1. Current Architecture: Local-First (Zero Cost & Private)
Currently, FlowState operates in **Local-First Mode** (`src/lib/storage.ts`):
- All tasks, projects, and focus logs are stored instantly in the client's local storage.
- **100% Private**: No data leaves your device.
- **Zero Latency**: Instantaneous UI updates.
- **Offline Capable**: Works completely offline.
- **Backup & Restore**: Use the **Export JSON** and **Import Backup** buttons in the **Browse** view to transfer data across devices.

### 2. Upgrading to Cloud Sync (Recommended: Supabase PostgreSQL)

If you want automatic real-time sync between your phone and laptop, **[Supabase](https://supabase.com/)** is the recommended database service:
- **Free Tier**: Generous free PostgreSQL database, authentication, and edge functions.
- **Built-in Auth**: Sign in with Google, Apple, or Magic Link.
- **Row-Level Security (RLS)**: Enforces strict user data privacy at the database level.
- **Real-time Engine**: Changes made on your mobile device instantly reflect on your desktop.

#### Suggested Database Schema
FlowState's data structure is already mapped to relational database tables:

```sql
-- 1. Projects Table
create table projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  name text not null,
  color text not null,
  icon text default 'Folder',
  target_hours integer default 10,
  created_at timestamp with time zone default now()
);

-- 2. Tasks Table
create table tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  project_id uuid references projects(id) on delete set null,
  title text not null,
  completed boolean default false,
  priority text check (priority in ('p1', 'p2', 'p3', 'p4')) default 'p3',
  due_date date,
  estimated_duration integer default 30,
  start_time text,
  notes text,
  tags text[] default '{}',
  created_at timestamp with time zone default now(),
  completed_at timestamp with time zone
);

-- 3. Subtasks Table
create table subtasks (
  id uuid primary key default gen_random_uuid(),
  task_id uuid references tasks(id) on delete cascade,
  title text not null,
  completed boolean default false,
  sort_order integer default 0
);

-- 4. Focus Sessions Table
create table focus_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  task_id uuid references tasks(id) on delete set null,
  duration integer not null,
  created_at timestamp with time zone default now()
);
```

#### Alternative Database Options:
- **[Neon](https://neon.tech/)**: Serverless PostgreSQL with database branching (pair with Prisma or Drizzle ORM).
- **[Cloudflare D1 / Turso](https://turso.tech/)**: Ultra-fast SQLite at the edge.

---

## ☁️ Cloud Sync Setup (Supabase)

Data is cached in the browser and synced to Supabase when you are signed in, so it survives new deployments and works across devices.

1. Create a Supabase project and copy the **Project URL** and **anon public key** (Project Settings → API).
2. Open **SQL Editor → New query**, paste the contents of [`supabase/schema.sql`](supabase/schema.sql) and run it. This creates the tables with per-user Row Level Security.
   If your tables are older, also run [`supabase/edit_times.sql`](supabase/edit_times.sql) once: it gives tasks changed by the Telegram bot an edit time, so the newer of two edits wins.
   Then run [`supabase/exercises_seed.sql`](supabase/exercises_seed.sql) to load the exercise library (safe to re-run). To change exercises, edit [`src/data/exercises.json`](src/data/exercises.json) and run `node scripts/generate-exercise-seed.mjs`, or add rows directly in the `exercises` table: the app picks them up on next launch.
3. Keep **Authentication → Sign In / Providers → Email → "Confirm email"** on, so nobody can sign up with someone else's address. Set **Minimum password length** to 8 there (the app asks for 8 on new passwords).
4. In Vercel add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (the older name `NEXT_PUBLIC_SUPABASE_ANON_KEY` also works), then **redeploy** (these values are baked in at build time).
5. Open the **production domain** (not a per-deployment URL), create an account, and your existing local data is uploaded automatically.

### Before you share Flow State with other people

- **Authentication → URL Configuration:** set **Site URL** to the production address (for example `https://flowstate-ten-umber.vercel.app`) and add `https://flowstate-ten-umber.vercel.app/**` under **Redirect URLs**. Confirmation and reset links only return to addresses listed here.
- **Email sending:** Supabase's built-in email only reaches the members of your Supabase organization, a few emails an hour. Other people get no confirmation or reset email until you add your own SMTP under **Authentication → Emails → SMTP Settings** (Resend, Brevo and others have free plans).
- **Password reset:** "Forgot password?" emails a link. Opening it shows **Set a new password**; saving it signs the account out on every other device.
- **Change password:** Settings → Account → **Change password** (also signs out other devices).
- **New accounts** get Tasks, Games, Books and Links (Tasks only until `supabase/app_requests.sql` is run), and can ask for the other apps from the home screen. Switch other apps on per person in the **Users** card on the home screen.

Run the sign-in helper tests with `npm test` (Node 22 or newer).

---

## 🔐 Environment Variables (`.env`) Configuration

### Local Development
To test cloud or AI services locally, copy `.env.example` to `.env.local`:

```bash
cp .env.example .env.local
```

Edit `.env.local` with your credentials:

```ini
# Application URL
NEXT_PUBLIC_APP_URL=http://localhost:3000

# Optional: Supabase (Cloud Sync)
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-public-key
SUPABASE_SERVICE_ROLE_KEY=your-service-role-secret-key

# Optional: Serverless Postgres (Neon / Drizzle)
DATABASE_URL=postgresql://user:pass@ep-xyz.region.neon.tech/flowstate?sslmode=require

# Optional: AI Brain Dump & Goal Breakdown via OpenRouter
# (Supports Gemini 2.0 Flash, Claude 3.5 Sonnet, GPT-4o-mini, DeepSeek, Llama 3)
OPENROUTER_API_KEY=sk-or-v1-your-key-here
OPENROUTER_MODEL=google/gemini-3.5-flash-lite

# Optional: Phone notifications (npx web-push generate-vapid-keys)
NEXT_PUBLIC_VAPID_PUBLIC_KEY=your-public-key
VAPID_PRIVATE_KEY=your-private-key
VAPID_SUBJECT=https://your-app.vercel.app
```

> 💡 **OpenRouter Integration**: With an OpenRouter key configured, FlowState's **Voice Ramble** and **AI Goal Breakdown** use your preferred LLM to intelligently parse tasks, durations, and priorities. If no key is set, FlowState seamlessly falls back to fast offline heuristics.

> ⚠️ **Security Warning**: FlowState's `.gitignore` automatically blocks `.env`, `.env.*`, and `.env.local`. Never commit real API keys or connection strings to GitHub.

### Configuring Environment Variables on Vercel
When deploying to Vercel:
1. Navigate to your project in the **Vercel Dashboard**.
2. Go to **Settings** > **Environment Variables**.
3. Add the key-value pairs (e.g., `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`, `NEXT_PUBLIC_SUPABASE_URL`).
4. Select all environments (**Production**, **Preview**, **Development**).
5. Click **Save** and trigger a **Redeploy**.

---

## 📂 Project Structure

```text
flowstate/
├── agent/                         # Agent plans, schemas & codebase mapper
│   ├── codebase_mapper.md
│   ├── global_plan/
│   └── global_tables/
├── public/
│   ├── manifest.json              # PWA manifest metadata
│   ├── icon-192.png               # Mobile app icon
│   └── icon-512.png               # High-res splash icon
├── src/
│   ├── app/
│   │   ├── globals.css            # OLED dark styling & safe-area insets
│   │   ├── layout.tsx             # Root layout with PWA meta & viewport
│   │   └── page.tsx               # Main application shell & tab switcher
│   ├── components/
│   │   ├── AddTaskSheet.tsx       # Bottom slide-up task creation sheet
│   │   ├── BottomNav.tsx          # Floating 3-tab pill & active glider
│   │   ├── BrowseView.tsx         # Projects, stats & backup manager
│   │   ├── CalendarTimelineView.tsx # Hourly 07:00-22:00 schedule timeline
│   │   ├── FocusTimerDrawer.tsx   # Pomodoro countdown with breathing ring
│   │   ├── OverdueSection.tsx     # Accordion with batch reschedule
│   │   ├── RambleModal.tsx        # Voice brain-dump with NLP task extraction
│   │   ├── SearchModal.tsx        # Universal keyboard-accessible search
│   │   ├── TaskDetailModal.tsx    # Subtask editor & AI assist breakdown
│   │   ├── TaskItem.tsx           # Reusable task row with stroke checkmark
│   │   ├── TodayView.tsx          # Focus progress bar & daily task list
│   │   ├── TopBar.tsx             # Logo & List/Timeline capsule switch
│   │   └── UpcomingView.tsx       # 14-day calendar strip & scheduled tasks
│   ├── context/
│   │   └── FlowStateContext.tsx   # Global state provider & operations
│   ├── lib/
│   │   ├── animations.ts          # Apple iOS ease curves & spring presets
│   │   ├── storage.ts             # Local-first persistence & seed data
│   │   └── utils.ts               # Classnames helper (clsx + twMerge)
│   └── types/
│       └── flowstate.ts           # TypeScript interfaces & types
├── .env.example                   # Environment variable template
├── .gitignore                     # Git ignore rules (.env, agent/, .next)
├── next.config.ts                 # Next.js 16 configuration
├── package.json                   # Scripts and project dependencies
└── README.md                      # Project documentation
```

---

## 📄 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

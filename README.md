# Active Gymnastics app

A phone app for managing my gymnastics classes: girls, teachers, groups, attendance, payments, to-dos with voice notes, documents and reminders.

- **Code:** plain HTML, CSS and JavaScript – no build step. Hosted for free on GitHub Pages.
- **Data:** saved on the phone (so it works with no internet) and synced to **Supabase** (free plan).

| File | What it is |
|---|---|
| `index.html` | The whole app (screens, design, logic) |
| `config.js` | Your Supabase address and key – **the only file you edit** |
| `sw.js` | Lets the app work offline and send daily notifications |
| `manifest.json` + `icon-*.png` | App name and icon for the home screen |
| `supabase-setup.sql` | Creates the database in Supabase (run once) |

---

## Setup – about 15 minutes, one time only

### Step 1 – Create the Supabase project
1. Go to **supabase.com** → sign up (free) → **New project**.
2. Name: `active-gymnastics`. Choose a database password (save it somewhere). Region: **Central EU (Frankfurt)** is closest to Israel.
3. Wait about 2 minutes until the project is ready.

### Step 2 – Create the database
1. In your project, open **SQL Editor** (left menu) → **New query**.
2. Open `supabase-setup.sql`, copy **everything**, paste it in, and press **Run**.
3. You should see "Success". This creates:
   - the `records` table where the app saves everything,
   - security rules, so only **you** can see or change your data,
   - a private `files` storage folder for voice notes and documents,
   - easy-to-read views: `girls`, `teachers`, `classes`, `attendance`, `payments`, `teacher_payments`, `lesson_plans`.

### Step 3 – Sign-in settings
1. **Authentication → Sign In / Providers → Email**: make sure Email is turned on.
   *Easiest:* turn **off** "Confirm email" (then you can sign in right away).
   If you leave it on, Supabase emails you a link the first time – tap it, then sign in.
2. Later, after Step 5, set **Authentication → URL Configuration → Site URL** to your app link (for example `https://yourname.github.io/active-gym/`).

### Step 4 – Put your Supabase details in `config.js`
1. In Supabase, click **Connect** at the top of your project – it shows both values.
   (Or: **Project Settings → Data API** for the URL, and **Project Settings → API Keys** for the key.)
2. Copy the **Project URL** and the **anon / publishable key**.
3. Open `config.js` and paste them:
   ```js
   window.CLOUD_CONFIG = {
     url: 'https://abcdefghijkl.supabase.co',
     key: 'eyJhbGciOi…'   // or sb_publishable_…
   };
   ```
   ⚠️ Never use the **service_role / secret** key – that one must stay private.
   The anon/publishable key is safe to put on GitHub: the security rules from Step 2 protect your data.

### Step 5 – Put the app on GitHub
1. On **github.com** → **New repository** → name `active-gym` → **Public** → Create.
   (GitHub Pages is free for public repositories. Your *data* is not in the repository – only the code.)
2. **Add file → Upload files** → drag in all the app files → **Commit changes**.
3. **Settings → Pages** → Source: **Deploy from a branch** → Branch: **main**, folder **/ (root)** → Save.
4. After a minute you get your link: `https://yourname.github.io/active-gym/`

### Step 6 – Install on your Samsung phone
1. Open your link in **Chrome**.
2. Tap **⋮ → Add to Home screen → Install**.
3. Open the app → **First time? Create an account** → your email and a password.

That's it! Everything you had in the app before is uploaded to Supabase the first time you sign in.

---

## Everyday use
- **Syncing is automatic.** It happens every time you change something (when online), when you open the app, and every minute.
- **No internet?** Keep working – changes upload by themselves when you're back online. You can see the status in **☰ → Cloud sync**.
- **Another phone or a computer:** open the same link, sign in with the same email – you see the same data.
- **Lost your phone?** Install the app on the new phone and sign in. Everything comes back.
- **If two phones change the same thing**, the newest change wins.

## Looking at your data in Supabase
- **Table Editor → records:** every saved item (the details are in the `data` column).
- **SQL Editor:** easy questions, for example:
  ```sql
  select * from girls order by group_name, name;
  select * from payments where month = '2026-12';
  select class_date, group_name, count(*) as girls_came from attendance group by 1, 2 order by 1 desc;
  select teacher, sum(amount) from teacher_payments group by teacher;
  ```

## Good to know about the free Supabase plan
- 500 MB database + 1 GB files – far more than this app needs (voice notes and PDFs use the 1 GB).
- **If the project isn't used for a week, Supabase pauses it.** Your data is kept. Using the app every few days keeps it awake. If it does pause, open supabase.com → your project → **Restore**. The app keeps working on the phone meanwhile and catches up after.
- You can still download a full backup any time: **☰ → Backup & Excel**.

### Keep Supabase awake (free, one time)
1. Sign up at **cron-job.org** (free) → **Create cronjob**.
2. **URL:** `https://YOUR-PROJECT.supabase.co/rest/v1/rpc/keep_alive` (your Project URL + `/rest/v1/rpc/keep_alive`).
3. **Schedule:** every day.
4. **Advanced → Headers:** add a header named `apikey` with your anon / publishable key (the same one as in `config.js`).
5. Save, then press **Test run** – it should answer with today's date and time (status 200).

The ping only asks the database for the time; it can't see or change your data.

## Updating the app later
Upload the new `index.html` (and any other changed files) to the GitHub repository, replacing the old ones. **Don't replace `config.js`** – it has your Supabase details. The phone picks up the new version the next time the app is opened online.

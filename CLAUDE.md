# Renewal Reminder (renewduck.vercel.app)

Reminds people before subscriptions, payments, documents and insurance renew, and helps them decide
(keep / cancel / decide later). Ukrainian by default, English as an option.

## Stack
- No build step: React 18 + htm (`html\`...\``), files in the repo root (`app.js`, `data.js`, `styles.css`, …).
  Libraries are vendored in `vendor/` (see `vendor/README.md`), not loaded from CDNs.
- Hash routes: `#/login`, `#/dashboard`, `#/reminders`, `#/new`, `#/edit/:id`, `#/profile`.
- Data: demo state in localStorage; real accounts in Firebase (Auth + Firestore, one record per reminder).
  `cloud.js` R_FIELDS must match `firestore.rules` (a server test checks it).
- Server: Vercel Python functions in `api/` (`send_reminder.py`, `daily_reminders.py` cron, `lookup_service.py`).
- Languages: English is the key language; Ukrainian in `i18n-uk.js` (UK dictionary + PATTERNS). Build a
  sentence with variables as ONE template-literal child (`${`Text ${x}.`}`) so a pattern can translate it.

## Commands
- Dev server: `python3 dev_server.py` (port 5173; also serves `/api/send_reminder` and `/api/lookup_service`).
- Tests: `python3 -m pytest tests/test_api.py` (server) · `python3 -m pytest tests/e2e` (browser, ~4 min) ·
  rules tests run in CI (Firebase emulator).
- Screenshots of key screens, desktop + phone: `python3 tools/shots.py [url]` → `shots/`.
- Cache versions: `python3 tools/stamp.py` (content hashes in index.html; CI checks them).
- Ship: `tools/ship.sh "Title" "Description"` — stamp, tests (reruns failures once, reports flaky ones),
  commit tracked files, PR from `dev`, publish rules first if they changed, auto-merge, check the live site.

## Rules for working here
- Work on the `dev` branch; ship via PR to `main`. Test everything before merge.
- Database rules: if `firestore.rules` changes, publish them BEFORE the code that needs them
  (`tools/ship.sh` runs the "Publish database rules" workflow; needs the `FIREBASE_DEPLOY_KEY` secret).
- Never commit `DATA_MODEL.md` or `QA_REPORT.md` (local notes). Never put the owner's email in the repo.
- Never type or paste API keys/passwords; the owner adds secrets herself.
- Every new UI string needs Ukrainian; the test `test_every_screen_is_fully_ukrainian` catches leftovers.

## Design principles (agreed with the owner)
- Think as a senior UI/UX designer; look at references (Mobbin: Orbit, Rocket Money, Monarch, Copilot…)
  before redesigning, and say which ones informed the decision.
- Colour only when it means something (red = close/overdue, lavender = postponed, struck through = cancelled).
- Controls keep a stable place (no layout jumps); optional things go behind "More details" / "Filters".
- Ask "keep or cancel?" only when a decision is due (≤7 days or the reminder window, or postponed).
- Check desktop (1280) and phone (390) for every visible change.

#!/usr/bin/env bash
# One command from "changes ready" to "live": stamp → test → commit → PR → (rules) → auto-merge → check live.
#
#   tools/ship.sh "Short title" ["Longer description for the commit and PR"]
#
# - Commits only files git already tracks (git add -u). New files: `git add` them first.
#   Untracked files (e.g. private notes) are listed but never committed.
# - Tests: server tests + browser tests. Failed browser tests are rerun once; ones that pass then are
#   reported as flaky (and the ship continues). A test that fails twice stops the ship.
# - If firestore.rules changed, the "Publish database rules" workflow runs on the branch first, so the
#   rules are live before the app code that needs them (needs the FIREBASE_DEPLOY_KEY secret).
# - The PR merges by itself when the required checks pass (GitHub auto-merge); then the live site is checked.
# Env: PYTHON (default python3) — a Python with pytest and playwright. SITE (default https://renewduck.vercel.app).
set -euo pipefail

TITLE="${1:?usage: tools/ship.sh \"Title\" [\"Description\"]}"
BODY="${2:-}"
PYTHON="${PYTHON:-python3}"
SITE="${SITE:-https://renewduck.vercel.app}"
BRANCH="$(git rev-parse --abbrev-ref HEAD)"
cd "$(git rev-parse --show-toplevel)"

step() { printf '\n\033[1m▸ %s\033[0m\n' "$*"; }
[ "$BRANCH" = "main" ] && { echo "On main: switch to the dev branch first."; exit 1; }

step "Cache versions"
python3 tools/stamp.py

step "Server tests"
"$PYTHON" -m pytest tests/test_api.py -q 2>&1 | tail -1

step "Browser tests"
FLAKY=""
if ! "$PYTHON" -m pytest tests/e2e -q -p no:cacheprovider --junitxml=/tmp/rr-e2e.xml >/tmp/rr-e2e.log 2>&1; then
  tail -3 /tmp/rr-e2e.log
  FAILED=$(grep -o 'FAILED tests/e2e/[^ ]*' /tmp/rr-e2e.log | sed 's/FAILED //' | sed 's/\[chromium\]//' | sort -u)
  [ -z "$FAILED" ] && { echo "Browser tests failed (see /tmp/rr-e2e.log)"; exit 1; }
  echo "Rerunning: $FAILED"
  # shellcheck disable=SC2086
  if "$PYTHON" -m pytest $FAILED -q -p no:cacheprovider >/tmp/rr-e2e-rerun.log 2>&1; then
    FLAKY="$FAILED"; echo "⚠ Flaky (passed on rerun): $FLAKY"
  else
    tail -15 /tmp/rr-e2e-rerun.log; echo "✗ Failed twice — not shipping."; exit 1
  fi
else
  tail -1 /tmp/rr-e2e.log
fi

step "Commit"
git add -u
UNTRACKED=$(git ls-files --others --exclude-standard)
[ -n "$UNTRACKED" ] && printf 'Not committed (untracked):\n%s\n' "$UNTRACKED"
if git diff --cached --quiet; then echo "Nothing new to commit."; else
  git commit -q -m "$TITLE" ${BODY:+-m "$BODY"} ${SHIP_TRAILER:+-m "$SHIP_TRAILER"}
fi
git push -q origin "$BRANCH"

step "Pull request"
PR=$(gh pr list --head "$BRANCH" --base main --state open --json number -q '.[0].number')   # only an OPEN PR counts
if [ -z "$PR" ]; then
  gh pr create --base main --head "$BRANCH" --title "$TITLE" --body "${BODY:-$TITLE}${FLAKY:+

Flaky (passed on rerun): $FLAKY}${SHIP_PR_TRAILER:+

$SHIP_PR_TRAILER}" >/dev/null
fi
PR=$(gh pr list --head "$BRANCH" --base main --state open --json number -q '.[0].number')
[ -n "$PR" ] || { echo "✗ Couldn't find or open the pull request."; exit 1; }
echo "PR #$PR: $(gh pr view "$PR" --json url -q .url)"

git fetch -q origin main
if ! git diff --quiet origin/main -- firestore.rules; then
  step "Database rules changed: publishing them before the code"
  gh workflow run rules.yml --ref "$BRANCH"
  sleep 8
  RUN=$(gh run list --workflow rules.yml --branch "$BRANCH" --limit 1 --json databaseId -q '.[0].databaseId')
  gh run watch "$RUN" --exit-status >/dev/null || { echo "✗ Publishing the rules failed: gh run view $RUN --log-failed"; exit 1; }
  echo "Rules published."
fi

step "Merge when checks pass"
gh pr merge "$PR" --auto --merge >/dev/null 2>&1 || true
for _ in $(seq 1 80); do
  STATE=$(gh pr view "$PR" --json state -q .state 2>/dev/null)
  [ "$STATE" = "MERGED" ] && break
  if gh pr view "$PR" --json statusCheckRollup -q '.statusCheckRollup[].conclusion' | grep -q FAILURE; then
    echo "✗ A check failed: $(gh pr view "$PR" --json url -q .url)"; exit 1
  fi
  sleep 15
done
[ "$STATE" = "MERGED" ] || { echo "Still not merged after 20 min: $(gh pr view "$PR" --json url -q .url)"; exit 1; }
echo "Merged."

step "Live check"
WANT=$(grep -o 'app.js?v=[a-z0-9]*' index.html)
for _ in $(seq 1 20); do
  curl -s "$SITE/?nocache=$RANDOM" | grep -q "$WANT" && { echo "✓ Live: $SITE ($WANT)"; break; }
  sleep 15
done
curl -s "$SITE/?nocache=$RANDOM" | grep -q "$WANT" || { echo "Merged, but the live site doesn't show $WANT yet."; exit 1; }
git fetch -q origin
[ -n "$FLAKY" ] && echo "⚠ Flaky tests this time: $FLAKY"
exit 0

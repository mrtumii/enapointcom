#!/usr/bin/env bash
# Keeps one open issue while the live site is unwell. Used by .github/workflows/after-merge.yml.
set -euo pipefail
TITLE="The live site needs a look"
OPEN=$(gh issue list --state open --author "app/github-actions" --limit 100 --json number,title --jq "map(select(.title == \"$TITLE\")) | .[0].number // empty")

if [ "$RESULT" = success ]; then
  [ -z "$OPEN" ] || gh issue close "$OPEN" --comment "The live site passes every check again. $RUN"
  exit 0
fi
[ -z "$OPEN" ] || { echo "Issue $OPEN is already open."; exit 0; }
{
  echo "The automatic check of https://www.enapoint.com found:"
  echo
  cat "$REPORT" 2>/dev/null || echo "- The check itself stopped before it could finish."
  echo
  echo "**If customers are affected and a merge caused it:** open [Netlify's deploys](https://app.netlify.com/projects/enapointcom/deploys), choose the last good one and press Publish deploy. That takes seconds. Then ask Claude to fix or undo the change. More in \`ena-point-app/release.md\`."
  echo
  echo "Details: $RUN"
} > "$RUNNER_TEMP/issue.md"
gh issue create --title "$TITLE" --body-file "$RUNNER_TEMP/issue.md"

#!/usr/bin/env bash
# Keeps one open issue called $TITLE while something is wrong, and closes it when it isn't.
# A new problem is added to the open issue; the same one isn't repeated. Used by .github/workflows/after-merge.yml.
set -euo pipefail
OPEN=$(gh issue list --state open --author "app/github-actions" --limit 100 --json number,title --jq "map(select(.title == \"$TITLE\")) | .[0].number // empty")

if [ "$RESULT" = success ]; then
  [ -z "$OPEN" ] || gh issue close "$OPEN" --comment "All well again. $RUN"
  exit 0
fi
[ -n "${REPORT:-}" ] || REPORT="- The check stopped before it could finish."
{
  echo "$REPORT"
  echo
  echo "**If customers are affected and a merge caused it:** open [Netlify's deploys](https://app.netlify.com/projects/enapointcom/deploys), choose the last good one and press Publish deploy. That takes seconds. Then ask Claude to fix or undo the change. More in \`ena-point-app/release.md\`."
  echo
  echo "Details: $RUN"
} > "$RUNNER_TEMP/issue.md"

if [ -z "$OPEN" ]; then
  gh issue create --title "$TITLE" --body-file "$RUNNER_TEMP/issue.md"
  exit 0
fi
# Commit ids change with every merge, so they don't make a problem new.
same() { sed -E 's/\b[0-9a-f]{7}\b/commit/g'; }
SAID=$(gh issue view "$OPEN" --json body,comments --jq '.body, .comments[].body' | same)
while IFS= read -r line; do
  [ -z "$line" ] || grep -qxF -- "$line" <<< "$SAID" || { gh issue comment "$OPEN" --body-file "$RUNNER_TEMP/issue.md"; exit 0; }
done < <(same <<< "$REPORT")
echo "Issue $OPEN already says this."

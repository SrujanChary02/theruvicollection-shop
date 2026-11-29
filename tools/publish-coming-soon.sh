#!/bin/bash
# Publishes the coming-soon/ folder to https://theruvicollection.in (repo SrujanChary02/theruvicollection).
# Usage:  bash tools/publish-coming-soon.sh
# It copies the folder into a fresh clone of that repo and pushes a normal commit, so it keeps working
# even when GitHub itself commits there (it re-saves CNAME when the custom domain or HTTPS is changed).
set -euo pipefail
cd "$(dirname "$0")/.."
REPO="https://github.com/SrujanChary02/theruvicollection.git"

[ "$(tr -d '[:space:]' < coming-soon/CNAME)" = "theruvicollection.in" ] || { echo "coming-soon/CNAME must say theruvicollection.in" >&2; exit 1; }

WORK="$(mktemp -d)"
trap 'rm -rf "${WORK:?}"' EXIT
git clone -q --depth 1 "$REPO" "$WORK/site"
rsync -a --delete --exclude .git coming-soon/ "$WORK/site/"
cd "$WORK/site"
if [ -z "$(git status --porcelain)" ]; then
  echo "Nothing changed — theruvicollection.in is already up to date."
  exit 0
fi
git add -A
git commit -q -m "Update the Coming soon page"
git push -q origin HEAD:main
echo "Published. GitHub Pages updates https://theruvicollection.in within a minute or two."

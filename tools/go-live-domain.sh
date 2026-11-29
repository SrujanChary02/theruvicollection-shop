#!/bin/bash
# Puts the Coming soon page on theruvicollection.in — run once GoDaddy has activated the domain.
# DONE on 2026-11-29 (kept for reference). To update the page now, use: bash tools/publish-coming-soon.sh
# Note: if HTTPS never gets a certificate, remove and re-add the custom domain (GitHub only requests the
# certificate when the domain is saved while DNS already points at GitHub).
#
#   bash tools/go-live-domain.sh          # connect the domain on GitHub (step 1)
#   bash tools/go-live-domain.sh https    # after DNS works: switch on the secure padlock (step 3)
#
# Step 2 happens in GoDaddy → theruvicollection.in → DNS:
#   A     @    185.199.108.153   (replace the "Parked" record)
#   A     @    185.199.109.153
#   A     @    185.199.110.153
#   A     @    185.199.111.153
#   CNAME www  srujanchary02.github.io
#   TXT   _github-pages-challenge-SrujanChary02   f7c4be6695263bc0757c0bd10c7d9c
#         (proves to GitHub that this account owns the domain; then press "Verify" at
#          github.com/settings/pages -> theruvicollection.in, so nobody else can publish on it)
set -euo pipefail
cd "$(dirname "$0")/.."

DOMAIN="theruvicollection.in"
REPO="SrujanChary02/theruvicollection"

if [ "${1:-}" = "https" ]; then
  echo "Checking the certificate for $DOMAIN…"
  gh api "repos/$REPO/pages" --jq '"custom domain: \(.cname)  https enforced: \(.https_enforced)  certificate: \(.https_certificate.state // "not issued yet")"'
  if gh api -X PUT "repos/$REPO/pages" -F https_enforced=true >/dev/null 2>&1; then
    echo "HTTPS is on: https://$DOMAIN/"
  else
    echo "GitHub hasn't issued the certificate yet (this can take up to an hour after DNS works). Try again later."
  fi
  exit 0
fi

# Don't switch while the registry still has the domain on hold: GitHub would redirect the
# github.io address to a domain that doesn't load yet.
if timeout 30 whois -h whois.nixiregistry.in "$DOMAIN" 2>/dev/null | grep -q clientHold; then
  echo "Stopped: $DOMAIN is still on hold at the registry (KYC review). Nothing changed." >&2
  exit 1
fi

[ "$(cat coming-soon/CNAME 2>/dev/null)" = "$DOMAIN" ] || { echo "coming-soon/CNAME must contain $DOMAIN" >&2; exit 1; }
echo "Publishing the Coming soon page with the domain file…"
git subtree push --prefix=coming-soon "https://github.com/$REPO.git" main
echo "Setting the custom domain on GitHub Pages…"
gh api -X PUT "repos/$REPO/pages" -f cname="$DOMAIN" >/dev/null
gh api "repos/$REPO/pages" --jq '"custom domain: \(.cname)  status: \(.status)"'
echo "Done. Next: the DNS records in GoDaddy (see the top of this file), then: bash tools/go-live-domain.sh https"

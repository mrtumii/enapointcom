#!/usr/bin/env bash
# Stops a secret key from being committed. Prints file names only: this repository and its logs are public.
set -uo pipefail
FOUND=$(
  # Stripe and Paystack, webhook secrets, VTpass, a private key (also on one line or in base64). The header followed by
  # a quote is a script printing it, not a key.
  git grep -lIE -e '(sk|rk)_(live|test)_[A-Za-z0-9]{16}' -e 'whsec_[A-Za-z0-9+/]{16}' \
    -e '(SK|PK)_[A-Za-z0-9]{24}' -e "VTPASS_[A-Z_]*KEY[\"' ]*[=:][\"' ]*[A-Za-z0-9_]{20}" \
    -e "-----BEGIN [A-Z ]*PRIVATE KEY-----([^']|$)" -e 'LS0tLS1CRUdJT[i]'
  git ls-files '*.p8' '*.p12' '*.pfx' '*.jks' '*.keystore'
)
[ -z "$FOUND" ] && exit 0
echo "$FOUND" | sort -u
echo "::error::The files above hold a secret key. Remove it, and replace that key with its provider: it has been public."
exit 1

#!/bin/bash
# Checks that the four Apple secrets hold the right kind of value, before any tool that might print them.
# It names a wrong secret and never shows its value.
clean() { printf '%s' "$1" | tr -d ' \t\r\n"'; }
wrong=0
bad() { echo "::error::$1"; wrong=1; }

[[ $(clean "$APPLE_TEAM_ID") =~ ^[A-Z0-9]{10}$ ]] ||
  bad "APPLE_TEAM_ID is not a Team ID. It should be 10 capital letters and numbers, from Apple's membership page"
[[ $(clean "$ASC_KEY_ID") =~ ^[A-Z0-9]{10}$ ]] ||
  bad "ASC_KEY_ID is not a Key ID. It should be 10 capital letters and numbers, shown next to the key"
[[ $(clean "$ASC_ISSUER_ID") =~ ^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$ ]] ||
  bad "ASC_ISSUER_ID is not an Issuer ID. It should look like 12345678-1234-1234-1234-123456789012"

# The same clean-up as the signing step: whole file, one line, or without its BEGIN and END lines.
body=$(printf '%s' "$ASC_PRIVATE_KEY" | sed 's/\\n/ /g' | LC_ALL=C tr -cd 'A-Za-z0-9+/=' | sed -e 's/BEGINPRIVATEKEY//; s/ENDPRIVATEKEY//')
{ echo '-----BEGIN PRIVATE KEY-----'; echo "$body" | fold -w 64; echo '-----END PRIVATE KEY-----'; } |
  openssl pkey -noout >/dev/null 2>&1 ||
  bad "ASC_PRIVATE_KEY is not a complete key. Paste all the text of the .p8 file, from BEGIN to END"

exit $wrong

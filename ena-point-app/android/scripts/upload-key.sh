#!/bin/bash
# Turns the repository secret ENA_ANDROID_UPLOAD_KEY (a private key and its certificate, as README.md makes them)
# into the key file the build signs with. Prints nothing from the secret: this repository's logs are public.
set -u
OUT="$1"
stop() { echo "::error::$1"; exit 1; }
[ -n "${ENA_ANDROID_UPLOAD_KEY:-}" ] || stop "Add the repository secret ENA_ANDROID_UPLOAD_KEY (see ena-point-app/android/README.md)"
# The secret is base64 on one line, so that a paste can't break its line endings.
PEM=$(printf '%s' "$ENA_ANDROID_UPLOAD_KEY" | tr -cd 'A-Za-z0-9+/=' | base64 -d 2>/dev/null | tr -d '\0')
case "$PEM" in *"PRIVATE KEY"*"BEGIN CERTIFICATE"*) ;; *) stop "ENA_ANDROID_UPLOAD_KEY is incomplete. Copy the whole line again, from its first character to its last" ;; esac
PASSWORD=$(openssl rand -hex 24) # only for this run
umask 077
printf '%s\n' "$PEM" | openssl pkcs12 -export -name upload -out "$OUT" -passout "pass:$PASSWORD" 2>/dev/null || stop "ENA_ANDROID_UPLOAD_KEY could not be read as a key"
if [ -n "${GITHUB_ENV:-}" ]; then
  echo "::add-mask::$PASSWORD"
  { echo "ENA_UPLOAD_KEYSTORE=$OUT"; echo "ENA_UPLOAD_PASSWORD=$PASSWORD"; } >> "$GITHUB_ENV"
fi
echo "The upload key is ready"

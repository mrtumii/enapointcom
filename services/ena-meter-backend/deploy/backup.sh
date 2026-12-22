#!/bin/sh
# Saves the database to /backups. "daily" repeats every 24 hours and keeps 14 days.
set -u
umask 077
save() {
  file="/backups/ena_meters-$(date -u +%Y%m%d-%H%M%S).dump"
  if pg_dump -Fc -f "$file.part" && mv "$file.part" "$file"; then
    echo "Saved $(basename "$file")"
    # Old copies go only after a new one has been saved.
    find /backups -name 'ena_meters-*.dump' -mtime +14 -delete
  else
    rm -f "$file.part"
    echo "BACKUP FAILED" >&2
    return 1
  fi
}
[ "${1:-}" = daily ] || { save; exit; }
sleep 120 # on a new server, let the app create its tables first
while :; do
  if save; then sleep 86400; else sleep 600; fi
done

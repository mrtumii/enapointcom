#!/bin/bash
# Opens the built app on an Android emulator, reads its screens and saves pictures. Usage: try-on-emulator.sh <android version> <folder>
set -uo pipefail
API="$1"; OUT="$2"; mkdir -p "$OUT"
HERE="$(cd "$(dirname "$0")" && pwd)"
APP=com.enapoint.app
APK="$HERE/../android/app/build/outputs/apk/debug/app-debug.apk"
IMAGE="system-images;android-$API;google_apis;x86_64"
TOOLS="$ANDROID_HOME/cmdline-tools/latest/bin"; export PATH="$TOOLS:$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools:$PATH"
export ANDROID_AVD_HOME="$HOME/.android/avd"; mkdir -p "$ANDROID_AVD_HOME" # or the emulator looks in one folder and avdmanager writes in another
step() { echo "$(date -u +%T) $1"; }
adb() { timeout 60 "$(type -P adb)" "$@"; } # an emulator that stops answering must fail the check, not hang it
pictures() { python3 -c "import PIL" 2>/dev/null || pip install -q --break-system-packages pillow > /dev/null 2>&1; python3 "$HERE/pictures-to-log.py" "$OUT"; }
stop() {
  echo "::error::$1"
  [ -s "$OUT/emulator.txt" ] && tail -15 "$OUT/emulator.txt"
  adb logcat -d -t 400 > "$OUT/log.txt" 2>/dev/null; adb exec-out screencap -p > "$OUT/failed.png" 2>/dev/null
  pictures; exit 1
}

[ -w /dev/kvm ] || sudo chmod 666 /dev/kvm
step "Downloading Android $API"
yes | sdkmanager --install "$IMAGE" emulator platform-tools > /dev/null 2>&1
echo no | avdmanager create avd -n phone -k "$IMAGE" -d pixel_5 --force > /dev/null || stop "No emulator for Android $API"
emulator -avd phone -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -memory 3072 > "$OUT/emulator.txt" 2>&1 &
step "Starting Android $API"
sleep 5; kill -0 $! 2>/dev/null || stop "The emulator closed as soon as it opened"
timeout 180 "$(type -P adb)" wait-for-device || stop "The emulator did not start"
for _ in $(seq 100); do [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] && break; sleep 3; done
[ "$(adb shell getprop sys.boot_completed | tr -d '\r')" = 1 ] || stop "The emulator did not finish starting"
adb shell settings put global window_animation_scale 0
adb shell settings put secure show_ime_with_hard_keyboard 1 # show the keyboard a customer would see

screen() { adb shell rm -f /sdcard/screen.xml; adb shell uiautomator dump /sdcard/screen.xml > /dev/null 2>&1; adb exec-out cat /sdcard/screen.xml 2>/dev/null; }
# Waits for words on the screen. The page takes a while to reach the website the first time.
see() { step "Looking for: $1"; local end=$((SECONDS + 90)); while [ $SECONDS -lt $end ]; do screen > "$OUT/screen.xml"; grep -qiE "$1" "$OUT/screen.xml" && return 0; sleep 3; done; return 1; }
shot() { sleep 2; adb exec-out screencap -p > "$OUT/$1.png"; }
# The middle of the last item with exactly these words, or of the last box to type in.
find_item() {
  screen > "$OUT/screen.xml"
  python3 - "$OUT/screen.xml" "$1" <<'P'
import re, sys
at = None
for node in re.findall(r"<node [^>]*>", open(sys.argv[1]).read()):
    wanted = 'class="android.widget.EditText"' if sys.argv[2] == "the last box" else r'(text|content-desc)="%s"' % re.escape(sys.argv[2])
    if re.search(wanted, node):
        a = list(map(int, re.search(r'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', node).groups()))
        at = (a[0] + a[2]) // 2, (a[1] + a[3]) // 2
if at: print(*at)
P
}
# A slow emulator sometimes can't be read the first time, so this looks for up to 30 seconds.
tap() {
  local end=$((SECONDS + 30)) XY=""
  while [ -z "$XY" ] && [ $SECONDS -lt $end ]; do XY=$(find_item "$1"); [ -n "$XY" ] || sleep 2; done
  [ -n "$XY" ] || stop "Could not find '$1' to tap"
  step "Tap $1"; adb shell input tap $XY
}
open_now() { adb shell dumpsys activity activities | grep -E "(top|m)?ResumedActivity" | grep -q "$1"; }

# The phone can finish starting before it is online, and the app would then rightly say it can't reach Enapoint.
# If it never gets online, the check below still fails.
step "Waiting for the internet"
for _ in $(seq 30); do adb shell dumpsys connectivity 2>/dev/null | grep -q "INTERNET.*VALIDATED" && break; sleep 2; done

step "Installing"
adb install -r "$APK" > /dev/null || stop "The app could not be installed"
adb shell am start -W -n "$APP/.MainActivity" | grep TotalTime
see "Lithium Battery|How much power|reach Enapoint" || stop "The first screen is missing"
grep -qi "reach Enapoint" "$OUT/screen.xml" && stop "The app could not reach www.enapoint.com"
shot 1-shop
tap Help; see "Write to us" || stop "The Help tab did not open"; shot 2-help
tap "Write to us We reply by email within one working day"; see "Your name" || stop "The message form did not open"
tap "the last box"; sleep 2; adb shell input text hello; sleep 2; shot 3-typing
adb shell input keyevent BACK; sleep 1 # closes the keyboard
adb shell input keyevent BACK; see "Common questions" || stop "Back did not return to Help"
adb shell input keyevent BACK; see "Lithium Battery|How much power" || stop "Back did not return to the shop"
open_now "$APP" || stop "Back closed the app too early"
adb shell input keyevent BACK
LEFT=$((SECONDS + 30)) # a slow emulator can take a while to go back to its home screen
while open_now "$APP" && [ $SECONDS -lt $LEFT ]; do sleep 2; done
open_now "$APP" && stop "Back on the first screen did not leave the app"
adb shell am start -n "$APP/.MainActivity" > /dev/null; see "Lithium Battery|How much power" || stop "The app did not come back"
grep -q "How much power" "$OUT/screen.xml" || tap Meters # with electricity on sale, the meters are on the first screen
see "Add (a|your) meter" || stop "The Meters tab did not open"; shot 4-meters
# Capacitor measures the screen edges once before the page exists, reports that, and measures again. The pages don't use those values.
adb logcat -d > "$OUT/log.txt"
grep -E "Capacitor/Console.*(Error|error)" "$OUT/log.txt" | grep -v "Error injecting safe area CSS" > "$OUT/errors.txt"
# A crash names its app on the next line. Only ours, or the web view that shows our pages, fails the check; the phone's own are printed.
grep -A12 "FATAL EXCEPTION" "$OUT/log.txt" > "$OUT/crashes.txt" && { echo "Crashes on this phone:"; cut -c1-200 "$OUT/crashes.txt"; }
grep -E "AndroidRuntime: Process: ($APP|com\.(google\.)?android\.webview)" "$OUT/crashes.txt" >> "$OUT/errors.txt"
[ -s "$OUT/errors.txt" ] && { cat "$OUT/errors.txt"; stop "The app reported an error"; }
pictures
echo "Android $API: every step worked"
adb emu kill > /dev/null 2>&1; exit 0

#!/usr/bin/env bash
set -euo pipefail
out="$RUNNER_TEMP/lyrics-android"
mkdir -p "$out"
export JAVA_HOME="$JAVA_HOME_17_X64"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"
export ANDROID_USER_HOME="$RUNNER_TEMP/lyrics-android-user"
export ANDROID_EMULATOR_HOME="$ANDROID_USER_HOME"
export ANDROID_AVD_HOME="$ANDROID_USER_HOME/avd"
mkdir -p "$ANDROID_AVD_HOME"
cd "$RUNNER_TEMP/lyrics-apks"

test -e /dev/kvm
sudo chmod a+rw /dev/kvm
emulator -accel-check
avd="$ANDROID_AVD_HOME/LyricsQA.avd"
echo no | avdmanager create avd --name LyricsQA --path "$avd" --package "$AVD_IMAGE" --device pixel_4
test -s "$avd/config.ini"
if [[ ! -s "$ANDROID_AVD_HOME/LyricsQA.ini" ]]; then
  printf 'avd.ini.encoding=UTF-8\npath=%s\ntarget=android-30\n' "$avd" >"$ANDROID_AVD_HOME/LyricsQA.ini"
fi
emulator -list-avds | grep -Fx LyricsQA
adb start-server
emulator -avd LyricsQA -port 5554 -accel on -cores 2 -memory 2048 -no-window -no-audio -no-snapshot -no-boot-anim -gpu swiftshader_indirect >"$out/emulator.log" 2>&1 &
emu_pid=$!
export ANDROID_SERIAL=emulator-5554
finish() {
  local status=$?
  if [[ "$(timeout 4s adb get-state 2>/dev/null || true)" == device ]]; then
    timeout 8s adb logcat -d -s LyricsDeviceTest:I AndroidRuntime:E TestRunner:I >"$out/device.log" 2>&1 || true
    timeout 4s adb emu kill >/dev/null 2>&1 || true
  fi
  kill "$emu_pid" 2>/dev/null || true
  if (( status != 0 )); then tail -50 "$out/emulator.log"; fi
}
trap finish EXIT
deadline=$((SECONDS + 300))
booted=''
while (( SECONDS < deadline )); do
  kill -0 "$emu_pid" || { echo 'The emulator exited before boot completed.'; exit 1; }
  if [[ "$(timeout 3s adb get-state 2>/dev/null || true)" == device ]]; then
    booted=$(timeout 3s adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true)
    if [[ "$booted" == 1 ]]; then break; fi
  fi
  sleep 2
done
[[ "$booted" == 1 ]] || { echo 'The emulator did not boot within five minutes.'; exit 1; }
adb shell svc power stayon true
adb shell settings put system screen_off_timeout 1800000
adb shell settings put secure immersive_mode_confirmations confirmed
adb shell input keyevent KEYCODE_WAKEUP
adb shell wm dismiss-keyguard
adb shell input keyevent 82
adb shell wm size 780x1688
adb shell wm density 320
for animation in window_animation_scale transition_animation_scale animator_duration_scale; do
  adb shell settings put global "$animation" 0
done
for prop in ro.build.version.release ro.build.version.sdk ro.product.cpu.abi; do
  printf '%s=' "$prop"; adb shell getprop "$prop" | tr -d '\r'
done | tee "$out/device-properties.txt"

suite=kr.co.aifect.app.karaoke.KaraokeDeviceTest
runner=kr.co.aifect.app.devicecheck/androidx.test.runner.AndroidJUnitRunner
files=files
for state in before after; do
  adb install -r -t -g "$state.apk"
  adb install -r -t -g app-debug-androidTest.apk
  adb shell input keyevent KEYCODE_WAKEUP
  adb shell wm dismiss-keyguard
  selection="$suite#microphoneBackdropGeometry,$suite#microphoneDuetSizesAndEmpty"
  (for _ in {1..18}; do
    adb shell dumpsys window | grep -E 'mCurrentFocus|mFocusedApp' >>"$out/$state-focus.txt" || true
    sleep 4
  done) &
  observer=$!
  timeout 8m adb shell am instrument -w -e class "$selection" "$runner" | tr -d '\r' | tee "$out/$state-tests.txt"
  kill "$observer" 2>/dev/null || true
  if ! grep -Eq '^OK \([0-9]+ tests?\)' "$out/$state-tests.txt"; then
    adb exec-out screencap -p >"$out/$state-error.png"
  fi
  grep -Eq '^OK \([0-9]+ tests?\)' "$out/$state-tests.txt"
  adb exec-out run-as kr.co.aifect.app.test cat "$files/microphone-screen.png" >"$out/$state.png"
  adb exec-out run-as kr.co.aifect.app.test cat "$files/microphone-geometry.json" >"$out/$state.json"
  for name in mic-duet.png mic-empty.png mic-variants.json; do
    adb exec-out run-as kr.co.aifect.app.test cat "$files/$name" >"$out/$state-$name"
  done
  file "$out/$state.png" | grep -F 'PNG image data'
  python3 -m json.tool "$out/$state.json" >/dev/null
done
cmp "$out/before.json" "$out/after.json"
cmp "$out/before-mic-variants.json" "$out/after-mic-variants.json"

#!/bin/bash
set -euo pipefail
umask 077

readonly sdk="$HOME/Library/Android/sdk"
readonly serial=emulator-5580 avd=DrivingSchoolTest
export ANDROID_HOME="$sdk" ANDROID_SERIAL="$serial"
export JAVA_HOME="$HOME/Library/Java/JavaVirtualMachines/ds-temurin-21.jdk/Contents/Home"
export PATH="$JAVA_HOME/bin:$sdk/cmdline-tools/latest/bin:$sdk/emulator:$sdk/platform-tools:$PATH"

fail() { printf '%s\n' "$*" >&2; exit 1; }
usage() {
  fail "Usage: $0 start|run [--window] | status | stop | install-expo | metro|connect|open [api-port [metro-port]] | adb shell|exec-out|pull ... | screenshot [file.png] | dump [file.xml]"
}

target_adb() { "$sdk/platform-tools/adb" -s "$serial" "$@"; }
verify_avd() {
  local name
  name=$(target_adb emu avd name) || fail "Cannot verify $serial."
  name=${name//$'\r'/}
  [[ $name == "$avd" || $name == "$avd"$'\nOK' ]] || fail "Refusing to use $serial. Expected $avd."
}

start_emulator() {
  local state log deadline
  local window=-no-window
  if [[ ${1:-} == --window ]]; then window=; fi
  if ! state=$(target_adb get-state 2>&1); then
    case "$state" in
      *"device '$serial' not found"*)
        log=$(mktemp "${TMPDIR:-/tmp}/driving-school-emulator.XXXXXX")
        printf 'Starting %s. Log at %s\n' "$avd" "$log" >&2
        nohup "$sdk/emulator/emulator" -avd "$avd" -port 5580 $window -no-audio \
          -no-boot-anim -gpu host -accel on -no-snapshot </dev/null >"$log" 2>&1 &
        emulator_pid=$!
        ;;
      *"device offline"*) ;;
      *) fail "$state" ;;
    esac
  fi
  deadline=$((SECONDS + 180))
  while (( SECONDS < deadline )); do
    if [[ -n ${emulator_pid:-} ]] && ! kill -0 "$emulator_pid" 2>/dev/null; then
      fail "Emulator exited. Check $log."
    fi
    if [[ $(target_adb get-state 2>/dev/null) == device ]]; then
      verify_avd
      if [[ $(target_adb shell getprop sys.boot_completed 2>/dev/null) == 1 ]]; then
        printf '%s ready on %s\n' "$avd" "$serial" >&2
        return
      fi
    fi
    sleep 2
  done
  fail "Timed out waiting for $avd on $serial."
}

capture() {
  local xml
  if [[ $1 == screenshot ]]; then
    [[ ! -t 1 ]] || fail "Provide a screenshot path or redirect stdout."
    target_adb exec-out screencap -p
  else
    xml=$(target_adb exec-out uiautomator dump /dev/tty)
    [[ $xml == *'</hierarchy>'* ]] || fail "Could not capture the UI hierarchy."
    printf '%s</hierarchy>\n' "${xml%%</hierarchy>*}"
  fi
}

case "${1:-}" in
  start|run)
    [[ $# == 1 || ( $# == 2 && $2 == --window ) ]] || usage
    start_emulator "${2:-}"
    # Keep the command alive for runners that reap background processes on exit.
    if [[ $1 == run && -n ${emulator_pid:-} ]]; then wait "$emulator_pid"; fi
    ;;
  status|stop)
    [[ $# == 1 ]] || usage
    case "$1" in
      status) verify_avd; target_adb get-state ;;
      stop) verify_avd; target_adb emu kill ;;
    esac
    ;;
  install-expo)
    [[ $# == 1 ]] || usage
    apk="$HOME/Library/Caches/driving-school/Expo-Go-58.0.7.apk"
    echo "9bc02e54e7a5e55f8b1286dd0ee9dcfe184537343d55f1a290065f6d889b8e56  $apk" | shasum -a 256 -c -
    start_emulator
    verify_avd
    target_adb install -r "$apk"
    ;;
  metro|connect|open)
    [[ $# -le 3 ]] || usage
    api=${2-4104}
    metro=${3-8084}
    for port in "$api" "$metro"; do
      [[ $port =~ ^[1-9][0-9]{0,4}$ ]] && (( port <= 65535 )) || fail "Invalid port."
    done
    [[ $api != "$metro" ]] || fail "API and Metro need distinct ports."
    if [[ $1 == metro ]]; then
      cd "$(dirname "$0")/.."
      export EXPO_PUBLIC_API_URL="http://localhost:$api" EXPO_OFFLINE=1 CI=1
      exec pnpm --filter @ds/app exec expo start --localhost --port "$metro"
    fi
    start_emulator
    for port in "$api" "$metro"; do
      verify_avd
      target_adb reverse "tcp:$port" "tcp:$port"
    done
    if [[ $1 == open ]]; then
      verify_avd
      target_adb shell am start -W -a android.intent.action.VIEW -d "exp://127.0.0.1:$metro" -p host.exp.exponent
    fi
    ;;
  adb)
    shift
    # Accept only a device subcommand first. Never forward global ADB options.
    case "${1:-}" in shell|exec-out|pull) ;; *) usage ;; esac
    verify_avd
    target_adb "$@"
    ;;
  screenshot|dump)
    [[ $# -le 2 ]] || usage
    verify_avd
    if [[ $# == 2 ]]; then
      set -C
      capture "$1" >"$2"
    else
      capture "$1"
    fi
    ;;
  *) usage ;;
esac

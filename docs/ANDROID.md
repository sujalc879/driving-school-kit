# Android testing on this Mac

Use **DrivingSchoolTest** for Android and a separate browser for web. Leave the Moto G54, its apps and its USB forwards untouched. Get fresh explicit permission before any necessary final physical-device check. This instruction takes precedence over historical phone walkthroughs.

## Start, connect and stop

Run from the repository root with the Node version in `.nvmrc`, pnpm 9.15.9 and Docker running. On this Mac the existing pinned Node is available with the following shell setting if needed.

```sh
export PATH="$HOME/.npm/_npx/b9377cdc96dc80f0/node_modules/.bin:$PATH"
node -v
pnpm -v
```

The emulator helper sets Android and Java paths for its own process. Every ADB invocation targets `-s emulator-5580`. It checks the console AVD name before controlling the guest. Never use a device picker, an untargeted ADB command, Expo's Android shortcut, a global server restart or a USB fallback. If a different AVD owns this port, the helper refuses to use it.

| Task | Command |
| --- | --- |
| Start in a terminal | `scripts/android-emulator.sh start` |
| Show the emulator window on a fresh start | `scripts/android-emulator.sh start --window` |
| Start in an automation runner that reaps child processes | `scripts/android-emulator.sh run` in a persistent command session |
| Verify the running guest | `scripts/android-emulator.sh status` |
| Launch local Metro for Expo Go and web | `scripts/android-emulator.sh metro` in another terminal |
| Reconnect the API and Metro ports | `scripts/android-emulator.sh connect` |
| Connect and open the app in Expo Go | `scripts/android-emulator.sh open` |
| Stop only this AVD | `scripts/android-emulator.sh stop` |

Start automatically when Android testing begins. Both `open` and `connect` start a missing AVD. In Codex keep `run` alive until `stop` to avoid losing the guest when a command ends. The default launch is headless. A cold boot retains installed apps. Use the same API and Metro port pair on all three commands, for example `metro 4104 8084`, `connect 4104 8084` and `open 4104 8084`.

## Disposable services

Use a dedicated root shell, the existing local development configuration and free ports. The following commands create new auto-removing containers without attaching the development data volumes. Stop on any error. Keep all three shell variables for cleanup. Run the readiness checks after initialization, repeating until they print `1` and `PONG`.

```sh
umask 077
m4_files=$(mktemp -d)
m4_pg=$(docker run --rm -d -p 127.0.0.1:54339:5432 --tmpfs /var/lib/postgresql/data \
  -v "$PWD/docker/postgres/init:/docker-entrypoint-initdb.d:ro" \
  -e POSTGRES_PASSWORD="$(openssl rand -hex 32)" postgres:17-alpine)
m4_redis=$(docker run --rm -d -p 127.0.0.1:63809:6379 redis:7-alpine)
docker exec "$m4_pg" psql -U postgres -d driving_school -Atc 'SELECT 1'
docker exec "$m4_redis" redis-cli ping
```

The shell helper checks the temporary container IDs and both loopback mappings on every call. It rewrites the local database URLs only in the child process, forces fake WhatsApp and push, and uses private local storage. Keep the normal database on 54329 intact. Integration tests use `driving_school_test` separately.

```sh
source scripts/m4-disposable.sh
export CLOCK_OVERRIDE=2027-01-04T06:55:00+05:30
m4_disposable db:migrate
m4_disposable db:seed > "$m4_files/demo"
m4_disposable --filter @ds/db exec tsx seed/m4.ts 25 > "$m4_files/fixture"
m4_disposable --filter @ds/api dev &
m4_disposable --filter @ds/worker dev &
jobs -l
curl -fsS http://127.0.0.1:4104/health
```

Wait for `{"status":"ok"}`, which requires both Postgres and Redis. Only the API (4104) and Metro (8084) are forwarded. Metro provides the web app at http://localhost:8084 and the emulator opens `exp://127.0.0.1:8084`. Keep the API URL at http://localhost:4104 for both. Close the first-run Expo developer menu with Continue and Close if present.

## Check the UI

For a repeatable smoke test, use a fresh 25-lesson fixture with the app signed out. With Metro running and the emulator ready, return to the disposable shell.

```sh
python3 scripts/android_smoke.py "$m4_files/fixture"
m4_disposable --filter @ds/db exec tsx seed/m4.ts inspect
```

The Python 3 standard-library test uses Android's UI hierarchy for forms and navigation. It signs in as the synthetic trainer, sets a random password, opens Ravi's 7 AM class, ticks the highlighted lesson, checks Undo and signs out. It consumes the initial credential. The animated countdown can prevent UIAutomator from reaching idle. For that button the test checks the fixed display geometry and footer colors before tapping. It falls back to the labeled control for other layouts. The final lesson count must return to zero. Never print the credential files or capture login inputs in screenshots.

For manual checks use Suresh (`9999980002`) with the private fixture password, and a separate web profile for `owner1@example.test` with the private demo seed password. The [M4 acceptance steps](plans/M4-trainer-schedule.md#validation-and-acceptance) cover advancing the date and the three-lesson variant. Start a fresh pair of disposable containers for each independent scenario and replace `25` with `3` when needed. Never call a number or send a message.

For screen inspection use a private directory. Choose coordinates from the current emulator hierarchy and enter synthetic text only. The helper refuses to overwrite an existing capture.

```sh
shots=$(mktemp -d)
scripts/android-emulator.sh screenshot "$shots/today.png"
scripts/android-emulator.sh dump "$shots/today.xml"
scripts/android-emulator.sh adb shell wm size
scripts/android-emulator.sh adb shell input swipe 520 1870 520 565 455
scripts/android-emulator.sh adb shell input keyevent BACK
# After checking the current control bounds and focus
scripts/android-emulator.sh adb shell input tap "$x" "$y"
scripts/android-emulator.sh adb shell input text Agreed
```

Sign out. Stop the emulator, use Ctrl-C in Metro, and use `jobs -l`, `fg %N` and Ctrl-C on each demo job. In the original disposable shell, verify the mappings again before stopping just those two containers. Delete only private files created by this run. Never remove the development volumes.

```sh
scripts/android-emulator.sh stop
docker port "$m4_pg" 5432/tcp | grep -qx '127.0.0.1:54339' &&
  docker port "$m4_redis" 6379/tcp | grep -qx '127.0.0.1:63809' &&
  docker stop "$m4_pg" "$m4_redis"
unset CLOCK_OVERRIDE
```

## Check payments on DrivingSchoolTest

Use a new disposable pair for each independent [M5 acceptance run](plans/M5-money-receipts.md#validation-and-acceptance). For this scenario change the private directory setup above so the credentials and logo stay outside the storage root.

```sh
umask 077
m5_private=$(mktemp -d)
m4_files="$m5_private/storage"
mkdir -m 700 "$m4_files"
```

Start and verify both disposable containers as above, source the helper and export the January clock override. Run `m4_disposable db:migrate`. In place of the demo and M4 seeds, run the following commands.

```sh
m4_disposable --filter @ds/db exec tsx seed/m5.ts create > "$m5_private/fixture"
m4_disposable --filter @ds/db exec tsx seed/m5.ts inspect
```

Start API and worker in that shell. Start Metro in a separate terminal. Use a private browser on localhost:8084 to upload `$m5_private/school.png` under Settings, then sign out. The login is `owner-m5@example.test` with the private generated password in the fixture. Keep the fixture out of logs and screenshots. Use the helper's `run`, `status` and `open 4104 8084` commands for the emulator.

Record ₹2,000 cash against the ₹6,000 due. Check **Share original PDF**, verify the attachment in the chooser and dismiss without selecting a target. Confirm that ₹4,000.01 is refused. Void with a reason and repeat for **Share VOID PDF**. Run the inspection command again to verify both digests and compare the original with the earlier output.

Prepare a ₹6,000 UPI payment. Record the current airplane mode setting in the emulator's Settings. Enable it, check Save, restore the original setting and check the database before retrying. Loopback can remain accessible. There must be only one valid UPI payment. Admit one student with ₹500 cash and another with no payment. Confirm three payment numbers overall and sign out. Follow the verified cleanup instructions above. The web lost-response check independently verifies the same request UUID after a committed response is dropped.

## Check fee reports on DrivingSchoolTest

Use a fresh pair and private storage from the [M6 setup](plans/M6-fee-collection-reports.md#concrete-steps). Use the demo seed and set `CLOCK_OVERRIDE=2026-04-04T10:00:00+05:30` for the disposable API and worker. Follow the [walkthrough](plans/M6-fee-collection-reports.md#validation-and-acceptance). Keep the web run independent. Start `scripts/android-emulator.sh run` and `scripts/android-emulator.sh metro 4104 8084` in persistent sessions, verify `scripts/android-emulator.sh status` and run `scripts/android-emulator.sh open 4104 8084`.

Sign in as `owner1@example.test` using the private demo output. Open **Fee collection** and check ₹1,750 UPI in April. **Voided (1)** shows ₹500 excluded. **Quarterly** then **Previous quarter** should show January–March 2026 and ₹1,000 cash. Return to Q1, choose **Yearly** and check ₹1,750. Switch back to Monthly. Export Excel, wait for **Share Excel**, verify the XLSX attachment and dismiss the chooser. Repeat with PDF. Never select a recipient.

On the Android 15 AOSP image, Bluetooth can be the only app that accepts XLSX. Android then goes directly to **Choose Bluetooth device**. To confirm the attachment while this screen is visible, run `scripts/android-emulator.sh adb shell dumpsys activity permissions | grep -oE 'Fee-collection-[0-9a-f-]+\.xlsx' | wc -l` and expect a positive count. Dismiss with Back. The PDF chooser displays the filename directly. Sign out and follow the verified cleanup steps.

## Check WhatsApp on DrivingSchoolTest

Use a fresh pair, private storage and secrets from the [M7 setup](plans/M7-whatsapp.md#validation-and-acceptance). Leave `CLOCK_OVERRIDE` empty so the 60-second Undo window can pass. Keep the web run independent. Start `scripts/android-emulator.sh run` and `scripts/android-emulator.sh metro 4104 8084` in persistent sessions, verify `scripts/android-emulator.sh status` and run `scripts/android-emulator.sh open 4104 8084`.

Sign in as `owner1@example.test` using the private demo output. Open **Settings → WhatsApp settings → Continue in browser**. The emulator's browser should open `http://localhost:8084/settings/whatsapp` with nothing else in the address. Sign in there and choose **Simulate connection**. Then return through Recents: run `scripts/android-emulator.sh adb shell input keyevent KEYCODE_APP_SWITCH`, swipe to the app's card and tap it. In Expo Go, Back from the browser opens Expo Go's own home instead, while the app keeps running in its own task. The status should refresh by itself. If the image has no usable browser, expect a clear message, then finish this step in a browser on the Mac and note the missing handoff.

Start the owner test in the app and run the helper's `confirm` command. Repeat the delivery, resend and STOP steps from the [walkthrough](plans/M7-whatsapp.md#validation-and-acceptance). Check that long choices wrap and that every control is easy to tap. Sign out in the app and in the emulator's browser, which keeps its own session. To reach the browser, run `scripts/android-emulator.sh adb shell am start -a android.intent.action.VIEW -d http://localhost:8084/home -p org.chromium.webview_shell`. Then follow the verified cleanup steps. Expo Go includes the browser module, so this walkthrough needs no development build. The walkthrough passed on 25 Dec 2026, as recorded in the [M7 plan](plans/M7-whatsapp.md#artifacts-and-notes).

## Check notifications and the read-only banner on DrivingSchoolTest

Expo Go can't receive pushes on Android. This walkthrough checks that the app says so, that the new texts fit the screen and that nothing crashes. Use a fresh pair with the demo and M4 seeds as in [Disposable services](#disposable-services) and leave `CLOCK_OVERRIDE` empty. Start `scripts/android-emulator.sh run` and `scripts/android-emulator.sh metro 4104 8084` in persistent sessions, verify `scripts/android-emulator.sh status` and run `scripts/android-emulator.sh open 4104 8084`.

1. Sign in as Suresh (`9999980002`) with the private fixture password. **Notifications on this phone** at the bottom of Today says "This version of the app can't receive notifications." No card asks for permission. Sign out.
2. Sign in as `owner1@example.test`. **Settings** shows the same text.
3. In a browser on the Mac open http://localhost:8084 as the demo admin. Set Deccan's plan to **Suspended**.
4. In the emulator open Home, Students, Fee collection and Settings. Each starts with "Your school is suspended". Save buttons are grey. **Fee collection → Export PDF** still works. Dismiss the chooser.
5. Sign in as Suresh again. Today says that the school is read-only and to ask the owner. It says nothing about a plan or money.
6. Set the plan back to **Active**, reopen a page and check that the banner is gone. Sign out and follow the verified cleanup steps.

This walkthrough has not been done yet. Record the result in the [M8 plan](plans/M8-push-subscriptions-admin.md#artifacts-and-notes).

## Real push on your own phone

Do this once on the Mac, after you have chosen the Android app ID, for example `in.yourbrand.app`. The ID can't change after the first store release. The test uses demo data and needs no USB cable and no ADB. An assistant that helps you must not touch the phone itself. This test has not been done yet either.

**Accounts, once, in the browser**

1. In your Expo account create a project and copy its project ID.
2. In the Firebase console create a project and add an Android app with your app ID. Download `google-services.json` into `apps/app/`. Git ignores it there.
3. In Firebase open **Project settings → Service accounts** and generate a private key. In Expo open the project's **Credentials**, choose Android and your app ID, and upload it as the **FCM V1 service account key**. Then delete the key file from the Mac, because it is a secret.
4. Fill in `EAS_PROJECT_ID`, `ANDROID_PACKAGE` and `GOOGLE_SERVICES_JSON=./google-services.json` in your own `.env`. Leave `PUSH_DRIVER=fake` there.

**Build and install the app**

```sh
export ANDROID_HOME="$HOME/Library/Android/sdk"
export JAVA_HOME="$HOME/Library/Java/JavaVirtualMachines/ds-temurin-21.jdk/Contents/Home"
pnpm exec dotenv -e .env -- pnpm --filter @ds/app exec expo prebuild --platform android
(cd apps/app/android && ./gradlew app:assembleDebug)
```

The app is `apps/app/android/app/build/outputs/apk/debug/app-debug.apk`. Send it to your phone yourself, for example through your own cloud drive, and open it there to install it.

**Run the test.** Put the phone and the Mac on the same Wi-Fi. Use the normal development database with the demo seed and three terminals. Only the first one switches the real push driver on, and only while it runs.

```sh
# 1. API and worker
APP_URL=http://localhost:8084 PUSH_DRIVER=expo pnpm exec dotenv -e .env -- pnpm --filter @ds/api --filter @ds/worker --parallel dev
```

```sh
# 2. The web app for the owner, at http://localhost:8084
EXPO_PUBLIC_API_URL=http://localhost:4000 pnpm exec dotenv -e .env -- pnpm --filter @ds/app exec expo start --web --localhost --port 8084
```

```sh
# 3. The code for the app on the phone
EXPO_PUBLIC_API_URL="http://$(ipconfig getifaddr en0):4000" pnpm exec dotenv -e .env -- pnpm --filter @ds/app exec expo start --lan --port 8081
```

1. On the phone open the app and sign in as the demo trainer `9999910010` with the initial demo password. Choose a new password. If the app can't find its code, open the developer menu and set the bundle location to the address that terminal 3 prints.
2. Tap **Turn on notifications** and allow them.
3. On the Mac sign in as `owner1@example.test`. In **Schedule** open a class of Demo trainer 1 and reschedule it.
4. The phone gets a push with the student's name and the new time, and no amount. Tap it. The app opens the trainer's screen. Try it once with the app closed and once with the phone locked.
5. Sign out on the phone and move the class again. Nothing arrives.
6. Stop the three terminals and check that `.env` still says `PUSH_DRIVER=fake`. Record the result in the [M8 plan](plans/M8-push-subscriptions-admin.md#artifacts-and-notes), without the token or the project ID.

If nothing arrives, open the event's reason: `docker compose exec postgres psql -U postgres -d driving_school -c "SELECT kind, status, reason FROM push_events ORDER BY created_at DESC LIMIT 5"`. `no_device` means that the phone is not registered. Expo can report wrong Firebase credentials up to 15 minutes later. The event then says `failed` with a reason, and the admin's page of the school counts it under **Failed pushes**.

## Installation and troubleshooting

This Mac uses Apple M4, 16 GiB RAM and Hypervisor.Framework. The AVD uses the Pixel 6 hardware profile with a 1080 × 2400 display, 400 dpi, four virtual CPUs, 3072 MiB RAM, a 6 GiB data partition and host graphics. Keyboard input is enabled. Cameras, audio and snapshots are disabled for testing. Android 15 AOSP ARM64 has no Google Play services. Real notifications need a [build on a phone](#real-push-on-your-own-phone).

The verified SDK is under `$HOME/Library/Android/sdk`. It contains command-line tools 24.0, Android CLI 1.1.17205650, emulator 37.3.10, platform-tools 37.0.3 and API 35 platform and default arm64-v8a image revision 2. Temurin 21.0.13.1+2 lives under `$HOME/Library/Java/JavaVirtualMachines/ds-temurin-21.jdk/Contents/Home`. The AVD is under `~/.android/avd/DrivingSchoolTest.avd`. Shell profiles and the project's .env are unchanged.

- Check acceleration with `"$HOME/Library/Android/sdk/emulator/emulator" -accel-check`. Expect status 0. See [Android acceleration](https://developer.android.com/studio/run/emulator-acceleration).
- If the AVD is missing, install the stable packages through the [Android CLI](https://developer.android.com/tools/agents/android-cli). Extracted archives alone can lack package metadata. Recreate only a missing AVD with the profile above. Never wipe a different device.
- If Expo Go is missing, use `scripts/android-emulator.sh install-expo`. It verifies the SHA-256 of the cached [Expo Go 58.0.7 APK](https://github.com/expo/expo-go-releases/releases/tag/Expo-Go-58.0.7) in `~/Library/Caches/driving-school/` and reinstalls on the verified emulator. Check [Expo Go compatibility](https://expo.dev/go?sdkVersion=58&platform=android&device=false) before upgrading SDKs and update the pinned version and checksum together.
- For connection errors, check API health and `curl -fsS http://localhost:8084/status`, then run `connect` and `open`. If Expo Go returns to the Android launcher on a cold start, repeat `open`. Wait for bundling before inspecting.
- If the emulator is offline, let it finish booting. Use `status` and inspect the private boot log printed by `start`. If the name cannot be verified, stop automation. Leave other devices and forwards alone.

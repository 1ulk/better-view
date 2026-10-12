# Dash Cam

An Android app for Garmin dash cams, built by reverse engineering the Garmin Drive app. One tap does what Garmin Drive makes painful:

1. finds the camera over Bluetooth (pairing if needed),
2. reads its Wi-Fi hotspot name and password and switches the hotspot on,
3. joins the hotspot for this app only (the rest of the phone stays on mobile data),
4. shows your footage: grouped by day, playable, deletable, plus save-clip, take-photo and camera settings.

The Bluetooth and Wi-Fi details were worked out on a Dash Cam Mini 2. Other Garmin dash cams appear to use the same Bluetooth services and Wi-Fi API.

## Build and install

Needs Node 20+, Java 21 and the Android SDK (platform 36).

```sh
npm install
npm run android            # web build → Capacitor sync → Gradle → app-debug.apk
npm run android:install    # adb install onto a phone with USB debugging on
```

The APK ends up at `android/app/build/outputs/apk/debug/app-debug.apk`.

## Develop

```sh
npm run dev        # the UI in a desktop browser, at http://localhost:5173
npm test           # all tests (Vitest)
npm run typecheck
```

A browser can't join Wi-Fi networks or talk to the camera directly (CORS), so in the browser use **Demo camera**: a simulated dash cam that answers the same API.

## How it fits together

```text
src/
  bluetooth/   Dash cam GATT map (dashcamGatt), hotspot details (cameraWifi), connecting (cameraBluetooth)
  camera/      Connect flow, VIRB client and protocol, simulated camera, media helpers
  platform/    What only the Android app can do (joining the camera's Wi-Fi)
  ui/          React components
android/       Capacitor's Android project; app/src/main/java/.../CameraWifiPlugin.java joins the hotspot
docs/PROTOCOL.md   Everything learned from the APK, with evidence
```

The app is the same React code in both places: Capacitor packages it into the APK and adds native Bluetooth, native HTTP (no CORS) and the Wi-Fi plugin.

## Reverse engineering

See [docs/PROTOCOL.md](docs/PROTOCOL.md). To reproduce the decompiled output (kept out of git, in `decompiled/`):

```sh
unzip <garmin-drive>.apkm -d decompiled/apkm
jadx -d decompiled/jadx decompiled/apkm/base.apk                                 # Java side
unzip decompiled/apkm/split_config.arm64_v8a.apk 'lib/*' -d decompiled/native    # native libgecko.so
```

The native library only ships in the **arm64-v8a** APKM variant, not the "noarch" one.

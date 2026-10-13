# Dash Cam

An Android app for Garmin dash cams, built by reverse engineering the Garmin Drive app. One tap does what Garmin Drive makes painful:

1. finds the camera over Bluetooth (pairing if needed),
2. reads its Wi-Fi hotspot name and password and switches the hotspot on,
3. joins the hotspot for this app only (the rest of the phone stays on mobile data),
4. shows your footage: grouped by day and by category (events, parking, loop recordings, photos), played back drive by drive, saved to the phone's gallery or shared.

Also: how full the card is (with a warning when it's nearly full), select-and-delete and "delete all loop recordings", switching between the cameras of a multi-camera set-up (front, rear, interior…), taking a photo or keeping the current clip over Bluetooth without joining Wi-Fi, a warning when a VPN would get in the way, and the camera's settings in plain English.

The Bluetooth and Wi-Fi details were worked out on a Dash Cam Mini 2. Other Garmin dash cams appear to use the same Bluetooth services and Wi-Fi API.

## Build and install

Needs Node 20+, Java 21 and the Android SDK (platform 36).

```sh
npm install
npm run android            # web build → Capacitor sync → Gradle → app-debug.apk
npm run android:install    # adb install onto a phone with USB debugging on
```

The APK ends up at `android/app/build/outputs/apk/debug/app-debug.apk`. Android 10 or newer is needed.

### Release build

```sh
npm run android:release    # → android/app/build/outputs/apk/release/app-release.apk
```

It's signed with the key in `android/keystore/`, using the passwords in `android/keystore.properties`. Neither is in git. **Back both up**: Android only installs an update over an app signed with the same key. To start fresh on another machine, make your own:

```sh
keytool -genkeypair -keystore android/keystore/dashcam-release.jks -alias dashcam -keyalg RSA -keysize 4096 -validity 10000
# then write android/keystore.properties with storeFile=keystore/dashcam-release.jks, storePassword, keyAlias=dashcam, keyPassword
```

Without `keystore.properties`, release builds come out unsigned. A debug and a release build can't be installed over each other (different keys), so uninstall one first.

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
  bluetooth/   Dash cam GATT map (dashcamGatt), hotspot details (cameraWifi), connecting (cameraBluetooth),
               photo / save-clip triggers (cameraTriggers)
  camera/      Connect flow, VIRB client and protocol, simulated camera, media helpers
  platform/    What only the Android app can do (joining the camera's Wi-Fi, saving to the gallery)
  ui/          React components
android/       Capacitor's Android project; app/src/main/java/app/dashcam/viewer/ has the native plugins:
               CameraWifiPlugin (joins the hotspot) and MediaSaverPlugin (saves footage to the gallery)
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

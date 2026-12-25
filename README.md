# Better View Dash

Better View Dash is an Android app for Garmin dash cams, built by reverse engineering the Garmin Drive app. One tap does what Garmin Drive makes painful:

1. finds the camera over Bluetooth (pairing if needed),
2. reads its Wi-Fi hotspot name and password and switches the hotspot on,
3. joins the hotspot for this app only (the rest of the phone stays on mobile data),
4. shows your footage: grouped by day and by category (events, parking, loop recordings, photos), played back drive by drive, saved to the phone's gallery or shared. Clips start instantly from the camera's low-res preview while full quality loads, with the speed and route from the clip's own GPS.

Also: how full the card is (with a warning when it's nearly full), select-and-delete and "delete all loop recordings", switching between the cameras of a multi-camera set-up (front, rear, interior…), taking a photo or keeping the current clip over Bluetooth without joining Wi-Fi, a warning when a VPN would get in the way, and the camera's settings in plain English.

## Offline, private, open source

- **Works offline.** The app talks to nothing but your camera, over Bluetooth and the camera's own Wi-Fi. No internet connection is needed, ever.
- **No account, no cloud, no tracking.** No sign-in, no analytics, no ads, no crash reporting, no Google services. The only outside addresses in the app source are OpenStreetMap, for "Open in maps" in a browser, and DVLA's official vehicle checker; both are used only when tapped (check with `grep -rn "https\?://" src`).
- **Browse without the camera.** The last list from each camera, with thumbnails, is kept on the phone ("On this phone" on the connect screen). Clips you've watched in full quality or saved play with the camera switched off, speed and route included.
- **Your footage and locations stay on your phone.** Thumbnails, the clip list and cached clips are kept in the app's private storage. Speed and route are read from the clip's own GPS track, on the phone, and drawn without map tiles. "Open in maps" hands one spot to a map app of your choice, only when you tap it; open-source apps like [Organic Maps](https://organicmaps.app) and [OsmAnd](https://osmand.net) work offline too. Android cloud backup is disabled for the app, so this data is not uploaded or restored onto another phone.
- **No location permission** on Android 12 and later. Android 10–11 require it for any Bluetooth scan; the app never reads your location.
- **Plates are read on the phone, one clip at a time.** "Read plates" lists the plates in a clip you choose, with pictures and car colours, using open-source models inside the app. There's no scanning of all footage and no list across clips; results stay with that clip and go when it's deleted. "Tax & MOT" opens DVLA's official checker in your browser, only when you tap it. See [docs/PLATES.md](docs/PLATES.md).
- **Open source.** All of it, including the reverse-engineered protocol in [docs/PROTOCOL.md](docs/PROTOCOL.md). Third-party licences are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Clips saved or shared from the app are the camera's original files, and include its GPS track.

The Bluetooth and Wi-Fi details were worked out on a Dash Cam Mini 2. Other Garmin dash cams appear to use the same Bluetooth services and Wi-Fi API.

## Build and install

Needs Node 22+, Java 21 and the Android SDK (platform 36).

```sh
npm install
npm run android            # web build → Capacitor sync → Gradle → app-debug.apk
npm run android:install    # adb install onto a phone with USB debugging on
```

The APK ends up at `android/app/build/outputs/apk/debug/app-debug.apk`. Android 10 or newer is needed.

**Rename migration:** Better View Dash uses `app.betterview.dash`, replacing `app.dashcam.viewer`. It is a separate app, not a direct update. Uninstall the old Dash Cam app before installing this one; its local data and cache do not migrate.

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

### GitHub builds and phone updates

GitHub Actions builds a debug APK for pushes, pull requests and manual runs. A version tag such as `v1.2.0` also builds a signed release APK and publishes it as a GitHub Release. See [GitHub APK builds and releases](docs/RELEASES.md) for the one-time signing setup, publishing commands, and automatic update checks with Obtainium.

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
android/       Capacitor's Android project; app/src/main/java/app/betterview/dash/ has the native plugins:
               CameraWifiPlugin (joins the hotspot), MediaSaverPlugin (saves to the gallery),
               ClipCachePlugin (plays and keeps clips on the phone), PlateReaderPlugin (reads plates)
android/plates/  Number plate reading in plain Java, tested on the computer (docs/PLATES.md)
tools/         Helpers for development (extracting sample frames)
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

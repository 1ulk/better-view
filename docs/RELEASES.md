# Better View Dash: GitHub APK builds and releases

The workflow in `.github/workflows/android-apk.yml` builds Better View Dash on GitHub-hosted runners.

| Trigger | Result |
| --- | --- |
| Push to `main`, pull request, or manual **Run workflow** | Installable debug APK in the run's **Artifacts** section, kept for 14 days |
| Push a tag such as `v1.2.0` | Tested, signed `app-release.apk`, also published as a GitHub Release |

The display version comes from the tag. The Android `versionCode` is `1000 +` the Actions run number, so every later workflow run can upgrade the previous one. The first CI build is newer than the local default `versionCode 2`. Do not reuse or move a release tag.

## One-time release signing setup

Updates only install over an app signed with the **same key**. Use the existing release keystore, not a new CI-only key. Never paste the keystore or its passwords into chat or commit them.

Open [Settings → Secrets and variables → Actions](https://github.com/1ulk/better-view/settings/secrets/actions) and add these four **repository secrets**:

| Secret | Value |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | Base64 of `android/keystore/dashcam-release.jks` |
| `ANDROID_KEYSTORE_PASSWORD` | `storePassword` from `android/keystore.properties` |
| `ANDROID_KEY_ALIAS` | `keyAlias` from `android/keystore.properties` |
| `ANDROID_KEY_PASSWORD` | `keyPassword` from `android/keystore.properties` |

On macOS, copy the keystore encoding to the clipboard without printing it:

```sh
base64 -i android/keystore/dashcam-release.jks | pbcopy
```

Paste that clipboard value into `ANDROID_KEYSTORE_BASE64`, then enter the other three values from the local properties file. The workflow decodes the keystore only into the runner's temporary directory, uses environment variables for the passwords, and deletes the keystore afterwards. A tagged build stops with an explanation if any secret is missing; it never publishes an unsigned release.

## Publish a release

After adding the secrets, tag the commit and push the tag:

```sh
git tag v1.2.0
git push origin v1.2.0
```

Use the next appropriate semantic version rather than copying `1.2.0` literally. The workflow runs the web tests, builds both APKs, verifies the release signature with `apksigner`, and creates the GitHub Release with generated notes. Its asset is always named `app-release.apk` so update tools can find it consistently.

This repository is public, so its Actions artifacts and Releases are public too. Personal clips, samples, reports, decompiled APKs and signing files are git-ignored and are not included.

## Install and update on the phone

**Rename migration:** Better View Dash uses `app.betterview.dash`, replacing `app.dashcam.viewer`. It is a different Android app, not an update. Uninstall the old Dash Cam app first; its local data and cache do not migrate. In Obtainium, add Better View Dash as a new app rather than expecting an existing entry to change packages. The signing key is reused, but the package difference still prevents a direct update.

For the first release, download `app-release.apk` from the GitHub Release and open it on the phone, allowing installation from that source. If the currently installed app was signed with a different debug or release key, Android will require uninstalling it first; that removes its local data.

For automatic update checks, install [Obtainium](https://github.com/ImranR98/Obtainium/releases), choose **Add App**, and enter:

```text
https://github.com/1ulk/better-view
```

Select the GitHub source and, if asked for an APK filename filter, use `app-release.apk`. Obtainium can then check this repository's Releases and download newer versions automatically. Standard Android may still show a confirmation before each installation; fully silent installation requires privileged device-owner tooling or a self-hosted ADB runner, which GitHub-hosted runners cannot provide.

You can also install a downloaded release directly with USB debugging:

```sh
adb install -r app-release.apk
```

Debug artifacts are for testing only. Their signing key is not stable between hosted runners, so use the signed Release APKs for updates.

## Local release builds

Local builds continue to use `android/keystore.properties`:

```sh
npm run android:release
```

CI passes optional Gradle properties to set the version without editing the build file:

```sh
cd android
./gradlew assembleRelease -PappVersionCode=1001 -PappVersionName=1.2.0
```

The local default remains `versionCode 2`. If you alternate between local and CI installations, pass an `appVersionCode` higher than the CI build already on the phone; otherwise Android will reject the local APK as a downgrade.

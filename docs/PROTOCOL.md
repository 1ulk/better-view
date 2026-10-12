# Garmin dash cam protocol notes

Recovered from Garmin Drive for Android: the Java code in 4.29.28 (`jadx`) and the native core `libgecko.so` from 4.26.39 (arm64). Each fact is tagged with its evidence:

- **[java]**: read from decompiled Java
- **[native-sym]**: a C++ symbol name exported by libgecko.so
- **[native-str]**: a string literal in libgecko.so
- **[public]**: Garmin's published VIRB camera API, which the dash cams reuse
- **[observed]**: seen on a real camera
- **[unconfirmed]**: a reasonable guess, still to be checked in Ghidra or on a real camera

## How the official app talks to a camera

The app is a thin Java/Swift shell around one large C++ library (`libgecko.so`, 84 MB, covering the whole app: maps, Alexa, video editing, Skia, …). Java only provides platform plumbing (Bluetooth, Wi-Fi, HTTP), driven from C++ through Djinni bridges [java].

1. **Bluetooth**: pairs with the camera and uses a camera-specific GATT service for setup, including turning the camera's Wi-Fi on and fetching its hotspot details [native-str: `ABD22800-…`, `WifiModeCapability`, `GetApSSIDCommand`].
2. **Wi-Fi**: the phone is forced onto the camera's hotspot. The Java `WiFiSwitcher` uses `WifiNetworkSpecifier`, retries, pins the BSSID and checks for a Garmin MAC prefix (`WifiUtils.isGarminBSSID`) [java]. This is the slow, flaky part.
3. **VIRB JSON over HTTP** for everything else: media, settings, snapshots [native-sym, native-str].

## Wi-Fi: VIRB JSON API

- Endpoint: `POST http://<camera>/virb` [native-str: `/virb`].
- Default camera address on its own hotspot: `192.168.0.1`, with `192.168.1.1` as a fallback, port 80 [native-str].
- Discovery on other networks: mDNS service `_garmin-virb._tcp` [native-str].
- Request: `{"command": "<name>", …arguments}`; reply: a JSON object with `"result": 1` on success [public].

### Commands

Each has a `camera::<Name>Command(...)` builder in libgecko.so [native-sym]. The wire name was confirmed as a string literal where marked ✓.

| Command | ✓ | Arguments (from the builder's signature) | Used by this app |
| --- | --- | --- | --- |
| `deviceInfo` | ✓ | — | yes |
| `status` | ✓ | — | — |
| `commandList` | ✓ | — | — |
| `features` | ✓ | — | yes |
| `updateFeature` | ✓ | feature, value (string or bool) | yes |
| `mediaDirList` | ✓ | — | — |
| `mediaList` | ✓ | optional path | yes |
| `thumbQuery` | ✓ | one string (path?) [unconfirmed] | — |
| `deleteFile` | ✓ | list of files; key `files` [unconfirmed] | yes |
| `snapPicture` | ✓ | optional delay | yes |
| `saveVideo` | ✓ | optional duration | yes |
| `startRecording` / `stopRecording` / `stopStillRecording` | ✓ | — | — |
| `livePreview` | ✓ | port, start/stop; `streamType: "rtp"` → RTSP URL | — (browsers can't play RTSP) |
| `locate` | ✓ | — | — |
| `sensors` | ✓ | — | — |
| `standby` | ✓ | — | — |
| `wifiOff` | ✓ | — | — |
| `getApSSID` | ✓ | — | — |
| `getScannedNetworks` / `getConfiguredNetworks` / `getCurrentNetworkInfo` | ✓ | — | — |
| `configureNetwork` | ✓ | four strings (ssid, password, security, …) [unconfirmed] | — |
| `connectNetwork` / `removeNetwork` | ✓ | one string (the SSID?) [unconfirmed] | — |
| `deleteErrorLog` | ✓ | — | — |
| `vaultUploadFullResMedia` | ✓ | media id | — |
| also: `favoriteFile`, `getErrorLogUrl`, `sessionLapMediaList`, `softwareUpdate*`, `exportService*`, incident-messaging contacts | | | — |

### Reply fields

Keys present as string literals [native-str]: `media`, `url`, `name`, `type`, `date`, `duration`, `size`, `path`, `favorite`, `thumbnailUrl`, `thumbnail`, `lowResVideoPath`, `features`, `feature`, `value`, `options`, `enabled`, `deviceInfo`, `model`, `firmware`, `serialNumber`, `deviceId`, `partNumber`, `result`.

Notably **absent** compared with VIRB action cams: `thumbUrl`, `fileSize`, `fileType`. The parser in `src/camera/virbProtocol.ts` is lenient about these.

## Bluetooth

### What a Dash Cam Mini 2 advertises

Synthetic example values based on the Mini 2 scan format; real identifiers and clock values are redacted:

| Field | Value | Notes |
| --- | --- | --- |
| Service UUID | `0xFE1F` | Garmin's Bluetooth SIG-assigned 16-bit service |
| Service data (FE1F) | `20 06 40 00 00 00 00 … 00` (19 bytes, synthetic) | Meaning not decoded yet |
| Manufacturer data, company `0x0087` (Garmin) | `F7 0E 20 00 00 00 00 10` (synthetic) | u16 product number (`0x0EF7` = 3831), u8 flags (`0x20`), u32 device clock in Garmin time (seconds since 1989-12-31), then one more byte (`0x10`). |

### Pairing comes first

The app bonds with the camera before anything else: its connect code logs "Ensuring we are bonded" and calls `createBond()` if the camera isn't bonded yet [java: `f34.java`]. An unpaired phone only sees the *Generic Access* service [observed]. Web Bluetooth can't start pairing, so pair the camera in the phone's own Bluetooth settings first.

### Services

- Cameras advertise a product UUID that identifies the product line (`DriveCam` = `3421ac37-338a-434c-818c-363ee67a3767`, plus dēzl Cam, RV Cam and codenamed lines). The app also accepts each UUID with its 16 bytes reversed [java: `am2`].
- `ABD22800-81B1-4429-BC15-EB4869827151` is `multilink::cAutomotiveMultilinkBleServiceId` [native-sym]: Garmin's multi-link transport (the same one watches use under `6A4E2800`) for automotive devices. `ABD2xxxx` UUIDs are built at runtime as `"ABD2" + 16-bit id + "-81B1-4429-BC15-EB4869827151"` [native code]. About 80 such ids appear as characteristics `ABD231xx-81B1-4429-BC15-EB4869827151` (`3100–3111`, `3120–3123`, `3130–3149`, `3150–3152`, `3170–3178`, `3180–3182`, `3190–3191`, `31B0–31B3`, `31C0–31C6`) [native-str].
- Each setting or feature appears to be its own characteristic. The code has `CharacteristicBaseCapability_t` and `BaseRequest_t::GetRequestCharacteristic` [native-sym], plus one capability class per feature: `WifiModeCapability`, `ScannedWifiNetworksCapability`, `ConfigureWifiNetworkCapability`, `CurrentWifiNetworkInfoCapability`, `DefaultAccessPointIpAddressCapability`, `AudioModeCapability`, `SaveVideoCapability`, `FormatSDCapability`, `DateTimeCapability`, `DeviceEncryptKeyCapability`, parking-guard settings, … [native-str].
- Some requests carry JSON (`JsonRequestString`, `Long Command Response`) or protobuf (`proto.device.Response`, `proto.device.fileio.*`) [native-str].

**Still to do (Ghidra):** map each `ABD231xx` characteristic to its capability, work out the value encodings, and find out what `DeviceEncryptKeyCapability` protects. That turns the Bluetooth tab into one-click setup.

## Not dash cam related

The app also contains Garmin's general device protocol (GFDI: COBS framing, CRC-16, protobuf services, multi-link BLE) for navigators and watches. An implementation was written and then removed once it was clear dash cams don't use it. It's in git history at commit `cba452c`.

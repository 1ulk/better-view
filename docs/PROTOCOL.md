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

### Joining the hotspot

The official app joins with a `WifiNetworkSpecifier` request and binds to that network, with retries and a BSSID check [java: `cx.java`, `WifiUtils.isGarminBSSID`]. This app does the same in `CameraWifiPlugin.java`: one `requestNetwork` with the SSID and WPA2 password, then `bindProcessToNetwork`, so only this app uses the camera's network.

## Bluetooth

### What a Dash Cam Mini 2 advertises

Synthetic example values based on the Mini 2 scan format; real identifiers and clock values are redacted:

| Field | Value | Notes |
| --- | --- | --- |
| Service UUID | `0xFE1F` | Garmin's Bluetooth SIG-assigned 16-bit service |
| Service data (FE1F) | `20 06 40 00 00 00 00 … 00` (19 bytes, synthetic) | Meaning not decoded yet |
| Manufacturer data, company `0x0087` (Garmin) | `F7 0E 20 00 00 00 00 10` (synthetic) | u16 product number (`0x0EF7` = 3831), u8 flags (`0x20`), u32 device clock in Garmin time (seconds since 1989-12-31), then one more byte (`0x10`). |

### Pairing comes first

The app bonds with the camera before anything else: its connect code logs "Ensuring we are bonded" and calls `createBond()` if the camera isn't bonded yet [java: `f34.java`]. An unpaired phone only sees the *Generic Access* service [observed]. The app pairs with `createBond()` the same way (via the Capacitor Bluetooth plugin).

### Services and characteristics

Every service and characteristic has a named constant, `dashcam::device::request::ble::c<Name>ServiceId` / `c<Name>CharacteristicId` [native-sym]. One static initialiser loads each constant next to its UUID string, which gives the mapping below [native code]. It checks out against the standard entries: GAP service = `0x1800`, friendly name = `0x2A00`. All UUIDs are `ABD2xxxx-81B1-4429-BC15-EB4869827151`; the table lists `xxxx`. The full table lives in `src/bluetooth/dashcamGatt.ts`.

| Service | Id | Characteristics |
| --- | --- | --- |
| GAP | `1800` | `2A00` friendly name |
| Audio & video | `3100` | `3101` audio mode, `3102` snapshot trigger, `3103` video recording trigger, `3104` RTC date/time, `3105` UTC offset, `3106` resolution, `3107`–`3109` speed/location/date-time overlays, `310A` speed units, `310B` date format, `310C` time format, `310D` promptly delete videos, `310E` flip, `310F` mirror, `3110` exposure, `3111` video status |
| Wireless | `3120` | `3121` **Wi-Fi on**, `3122` BLE power, `3123` BLE pairing mode |
| Misc | `3130` | `3131` firmware, `3132` volume, `3133` brightness, `3134` colour mode, `3135` sync camera, `3136` format SD, `3137` restore defaults, `3138` travelapse, `3139` event detection, `313A` record after power loss, `313B`–`313D` parking mode valid/on/duration, `313E` incident sensitivity, `313F` DCx5 presence, `3140` friendly name, `3141` SD error, `3142` incident detected, `3143` voice locale, `3144` reboot, `3145` safety camera alerts, `3146` notify, `3147` wake word, `3148` parking sensitivity, `3149` theft alert |
| Network | `3150` | `3151` **network info**, `3152` network member info |
| ADAS | `3170` | `3171` horizontal placement, `3172` vehicle height, `3173` collision sensitivity, `3174` go alert, `3175` lane departure, `3176` blind spot, `3177` turn signal, `3178` proximity side |
| File system | `3180` | `3181` file size, `3182` file read |
| GPS | `3190` | `3191` position injection |
| Bluetooth | `31B0` | `31B1` MAC address, `31B2` pairing, `31B3` status |
| Parking guard | `31C0` | `31C1` auto start, `31C2` detect motion, `31C3` monitor time, `31C4` record before incident, `31C5` status, `31C6` run on battery |

Also named, but with UUIDs not spelled out as strings: `MultiLensResolution`, `MultiExposureValue`.

Separately, `ABD22800` is `multilink::cAutomotiveMultilinkBleServiceId` [native-sym]: Garmin's multi-link transport for automotive devices (watches use `6A4E2800`). A paired Mini 2 doesn't expose it [observed].

### The hotspot: Wi-Fi on + network info

This is the step the official app does before it switches your phone onto the camera's Wi-Fi.

- **Wi-Fi on** (`3121`): one byte, `0` off, `1` on. Readable, writable, notifies [observed].
- **Network info** (`3151`), from the app's converter (the call operator of the function object passed to `ReadRequest_t` in `CreateReadNetworkInfoRequest`) [native code]:

  | Bytes | Field |
  | --- | --- |
  | 0–5 | MAC address of the camera's Wi-Fi |
  | 6–15 | password, 10 characters, **plain text** |
  | 16… | network name, up to a zero byte |

  The app caches it as `NetworkInfo_t { MacAddress, SSID, Password }` [native code].
- **Network member info** (`3152`): the same layout for each linked camera, after a two-byte header. A Mini 2 linked with a 67W reports the 67W's network here [observed].

Example from a Mini 2: network `DC Mini2-<5 digits>`, password 10 printable ASCII characters including punctuation.

**Still to do:** encodings of the remaining settings (most are a single byte; the values seen match the app's option lists), and the file system service.

## Not dash cam related

The app also contains Garmin's general device protocol (GFDI: COBS framing, CRC-16, protobuf services, multi-link BLE) for navigators and watches. An implementation was written and then removed once it was clear dash cams don't use it. It's in git history at commit `cba452c`.

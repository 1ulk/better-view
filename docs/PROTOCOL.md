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

### Confirmed on a Dash Cam Mini 2 (firmware 3.80)

`commandList` on the camera returns: `stopRecording`, `stopStillRecording`, `startRecording`, `snapPicture`, `saveVideo`, `status`, `deleteFile`, `deleteFileGroup`, `mediaList`, `mediaDirList`, `deviceInfo`, `thumbQuery` (v6), `networks`, `updateFeature`, `features`, `commandList` [observed].

| Request | Reply / notes |
| --- | --- |
| `{"command":"deviceInfo"}` | `{"deviceInfo":[{"model":"Dash Cam Mini 2","firmware":380,"type":"primary","partNumber":"006-B3831-00","deviceId":…,"macAddress":…}],"result":1}`. Firmware is an integer in hundredths. |
| `{"command":"status"}` | `batteryLevel`, `totalSpace`, `availableSpace`, `wifiMode` (`"AP"`), `state` (`"idle"`), `time` (ISO 8601). Used as a keep-alive. |
| `{"command":"mediaList"}` | `media[]` items: `type` (`video`/`photo`), `subtype` (`unsaved` loop recording, `saved`, `incident`, `parking`), `url` (full `http://192.168.0.1:80/DCIM/…`), `lowResVideoPath` (`.GLV`), `thumbInfo` (`{"type":"JPEG"}`), `name`, `fileSize`, `date` (Unix seconds), `duration` (seconds), `groupId`, `index`, `lensMode`. |
| `{"command":"thumbQuery","file":"<full URL>"}` | `{"thumbnail":"<base64 JPEG>"}`. A path, a bare name, or other keys give `{"result":0}`. |
| `{"command":"deleteFile","files":["/DCIM/…/GRMN0009.JPG"]}` | `{"result":1}`. Paths only: a full URL gives `{"result":0}`. (Tested by taking a photo and deleting it.) How many paths one request takes isn't known, so the app sends 25 at a time. |
| `{"command":"snapPicture"}` | `{"result":1}`; a new photo appears in `mediaList` within a few seconds. |
| `{"command":"features"}` | `features[]` with `type` 0 = capability flag (no value), 1 = choice (`options[]`), 2 = on/off (`"1"`/`"0"`), plus `enabled` and `value`. Includes `powerSave` (`"1m"`/`"Never"`), `units`, `language`, `tones`, `recordingLED`, `microphoneAdvanced`. |

The camera runs nginx; unknown commands get an HTML error page rather than JSON.

**Wi-Fi power save:** with `powerSave: "1m"` the camera drops its hotspot about a minute after the last request (Android logs a "nonlocal disconnection"). The app polls `status` every 20 s while connected.

**Video files and speed** [observed, Mini 2]:

- Each clip has a low-res copy at `lowResVideoPath` (`…/GRMNxxxx.GLV`): a 640×368 MP4 about 14× smaller, which plays in a browser `<video>` and starts in well under a second. A few clips lack one (404).
- The full `.MP4` stores its index (`moov`) after the media data, and the file on the card is padded with zeros past the real size (`fileSize`). For example, a synthetic 58,000,000-byte clip might occupy a 67,108,864-byte file. A player has to fetch the start, jump to the end for the index, then come back.
- The camera answers each HTTP request slowly (0.1–5 s to first byte) and sends about 1.9 MB/s on one connection, 2.2 MB/s across two, while clips are recorded at about 1.85–1.94 MB/s. Streaming full quality therefore has almost no headroom.
- **Open-ended byte ranges only.** `Range: bytes=0-` runs at full speed; a bounded `Range: bytes=0-49999999` ran about 75× slower in the local test.
- The camera refuses `deleteFile` for a file that's open (playing or downloading) and accepts it once closed.

The app plays the preview first while its clip cache (`android/…/clipcache/`) copies the full file, then switches over.

**GPS in the clip** [observed, Mini 2]: the MP4 has a third track, `hdlr` type `text`, named "Ambarella EXT", with one sample per second (timescale 1000, 1000 ms each). Each sample is 22 bytes: a u16 length (20), the tag `PNDM`, then big-endian fields:

| Bytes after `PNDM` | Field |
| --- | --- |
| 0–3 | always 0 in the sample; unknown |
| 4–5 | speed, km/h (matches distance over time; not mph) |
| 6 | 1 throughout (perhaps GPS fix) |
| 7 | 1 for a single second mid-clip, likely the incident trigger |
| 8–11 | latitude, signed, Garmin semicircles (degrees = value × 180 / 2³¹) |
| 12–15 | longitude, same units |

Positions repeat for 1–3 s between fixes. The track's `stco`/`stsz` give each sample's offset and size, and these come after the media data, in `moov` at the end of the file.

**Bluetooth after joining:** not needed. With Bluetooth disconnected the hotspot stayed up and throughput was unchanged (~69 Mbit/s either way, against 14.8 Mbit/s per clip), so the app releases Bluetooth once it has joined [observed].

**Rejected joins:** right after an earlier session, the camera can refuse association (`assoc_reject_status 56`, four times in a row) until the old connection times out; a retry ~20 s later succeeded [observed]. The app retries once.

**VPNs:** with a VPN active (a VPN was active), `bindProcessToNetwork` still succeeds but app traffic to `192.168.0.1` can leave over mobile data and time out. The app warns about a running VPN before connecting.

**Multi-camera set-ups:** each camera has its own hotspot. The app reads every linked camera's details from network member info (`3152`) and can switch between them directly; a camera whose hotspot is off has to be woken over Bluetooth first. Cameras are labelled by model once the app has connected to them, with the Wi-Fi name's number added when two share a model.

**Drives:** clips recorded in one go share a `groupId` and are numbered by `index` (per `subtype`). The viewer plays them in order.

### Commands found in the app

Each has a `camera::<Name>Command(...)` builder in libgecko.so [native-sym]. Others in the library, not all supported by the Mini 2: `livePreview`, `locate`, `sensors`, `standby`, `wifiOff`, `getApSSID`, `getScannedNetworks`, `getConfiguredNetworks`, `getCurrentNetworkInfo`, `configureNetwork`, `connectNetwork`, `removeNetwork`, `deleteErrorLog`, `vaultUploadFullResMedia`, `favoriteFile`, `getErrorLogUrl`, `sessionLapMediaList`, `softwareUpdate*`, `exportService*`.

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
- **Network member info** (`3152`): the other cameras in a multi-camera set-up, as a `vector<NetworkInfo_t>`. From the app's decoder [native code]:

  | Bytes | Field |
  | --- | --- |
  | 0 | total length; the read is rejected if fewer bytes arrive |
  | 1 | number of cameras |
  | 2… | that many network-info entries back to back, each ending at its zero byte |

  If the number of entries decoded doesn't equal byte 1, the app discards the whole list. Trailing zero bytes are padding. A Mini 2 linked with one other camera reported `1E 01` and that camera's entry [observed]; layouts with more cameras follow from the decoder but haven't been seen.

Example from a Mini 2: network `DC Mini2-<5 digits>`, password 10 printable ASCII characters including punctuation.

### Triggers: photo and save clip over Bluetooth

From the converters for the two trigger characteristics [native code]:

- **Snapshot trigger** (`3102`): a bool; write `01` to take a photo.
- **Video recording trigger** (`3103`): one byte, `engage | (parameter & 0x0F) << 1`. The app writes it to keep the clip being recorded. What `parameter` selects isn't known; the app sends `01` (engage, parameter 0). **Unconfirmed on a camera.**

The app's "Without Wi-Fi" card uses these, so a clip can be kept without joining the hotspot.

**Still to do:** encodings of the remaining settings (most are a single byte; the values seen match the app's option lists), and the file system service.

## Not dash cam related

The app also contains Garmin's general device protocol (GFDI: COBS framing, CRC-16, protobuf services, multi-link BLE) for navigators and watches. An implementation was written and then removed once it was clear dash cams don't use it. It's in git history at commit `cba452c`.

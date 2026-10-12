/**
 * Wi-Fi setup over GFDI: ask the device to scan for networks, list the
 * networks it has saved, and give it new ones (home Wi-Fi or a phone hotspot).
 *
 * Messages travel in `wifi_setup_service` (Smart extension 11). Every request
 * and reply carries an `encrypted_wifi_protobuf` blob containing a
 * `fitness.WifiSetupAgent` (phone → device) or `fitness.WifiSetupDevice`
 * (device → phone). Schemas: protocol/proto/GDIWifiSetup.proto and wifiSetup.proto.
 *
 * ⚠ The cipher for that blob is applied in the app's native library, which
 * isn't in the APKM bundle. `WifiPayloadCipher` is the seam where it plugs in.
 * Until it's known, real devices will return payloads we can't read, and we
 * say so instead of guessing.
 */
import type { GfdiSession } from '../session/gfdiSession';
import { decodeProto, encodeProto } from '../protocol/smartProto';

export type SecurityType = 'OPEN' | 'WEP' | 'WPA' | 'WPA2';

export type ConnectionStatus =
  | 'Unknown'
  | 'ConnectionSuccess'
  | 'InvalidCredentials'
  | 'NotFound'
  | 'NoDHCP'
  | 'NoInternet'
  | 'CaptivePortal';

export interface ScannedNetwork {
  ssid: string;
  security: SecurityType;
  /** dBm, when the device reports it. */
  signalStrength?: number;
}

export interface SavedNetwork {
  ssid: string;
  security: SecurityType;
  status?: ConnectionStatus;
}

export interface WifiPayloadCipher {
  encrypt(plain: Uint8Array): Uint8Array;
  decrypt(encrypted: Uint8Array): Uint8Array;
}

/** No encryption. Correct for the simulator; a placeholder for real devices. */
export const PLAINTEXT_CIPHER: WifiPayloadCipher = {
  encrypt: (plain) => plain,
  decrypt: (encrypted) => encrypted,
};

export class WifiPayloadUnreadableError extends Error {
  constructor(readonly byteLength: number) {
    super(
      `The device sent ${byteLength} bytes of encrypted Wi-Fi data that this app can't read yet. ` +
        'The cipher lives in the native part of the Garmin app, which wasn\'t in the APK bundle.',
    );
  }
}

interface WifiSetupDeviceMessage {
  scanned_aps?: Array<{ ssid: string; security_type: SecurityType; signal_strength?: number }>;
  stored_aps?: Array<{ ssid: string; security_type: SecurityType; status_type?: ConnectionStatus }>;
}

export class WifiSetupClient {
  constructor(
    private readonly session: GfdiSession,
    private readonly cipher: WifiPayloadCipher = PLAINTEXT_CIPHER,
  ) {}

  /** Ask the device to scan and return the networks it can see, strongest first. */
  async scan(): Promise<ScannedNetwork[]> {
    const reply = await this.call({ access_point_scan_request: {} }, 'access_point_scan_response', 30_000);
    return (reply.scanned_aps ?? [])
      .map((ap) => ({ ssid: ap.ssid, security: ap.security_type, signalStrength: ap.signal_strength }))
      .sort((a, b) => (b.signalStrength ?? -999) - (a.signalStrength ?? -999));
  }

  async savedNetworks(): Promise<SavedNetwork[]> {
    const reply = await this.call({ access_point_request: {} }, 'access_point_response');
    return toSavedNetworks(reply);
  }

  /** Save a network on the device. The device answers with its updated list. */
  async saveNetwork(ssid: string, password: string, security: SecurityType): Promise<SavedNetwork[]> {
    const passwordBytes = new TextEncoder().encode(password);
    const agent = encodeProto('fitness.WifiSetupAgent', {
      stored_aps: [
        {
          ssid,
          security_type: security,
          password: passwordBytes,
          password_len: passwordBytes.length,
          password_is_hex: false,
          timestamp: Math.floor(Date.now() / 1000),
        },
      ],
    });
    const reply = await this.call(
      { update_access_point_request: { encrypted_wifi_protobuf: this.cipher.encrypt(agent) } },
      'update_access_point_response',
    );
    return toSavedNetworks(reply);
  }

  /** Ask the device to try its saved networks and report how each went. */
  async verifyConnection(): Promise<SavedNetwork[]> {
    const reply = await this.call({ verify_connection_request: {} }, 'verify_connection_response', 60_000);
    return toSavedNetworks(reply);
  }

  private async call(
    request: Record<string, unknown>,
    responseField: string,
    timeoutMs?: number,
  ): Promise<WifiSetupDeviceMessage> {
    const reply = await this.session.sendProtobuf({ wifi_setup_service: request }, timeoutMs);
    const body = reply.wifi_setup_service?.[responseField] as { encrypted_wifi_protobuf?: Uint8Array } | undefined;
    if (!body?.encrypted_wifi_protobuf) {
      throw new Error(`The device replied without ${responseField}`);
    }
    return this.readDevicePayload(body.encrypted_wifi_protobuf);
  }

  private readDevicePayload(encrypted: Uint8Array): WifiSetupDeviceMessage {
    try {
      return decodeProto<WifiSetupDeviceMessage>('fitness.WifiSetupDevice', this.cipher.decrypt(encrypted));
    } catch {
      throw new WifiPayloadUnreadableError(encrypted.length);
    }
  }
}

function toSavedNetworks(message: WifiSetupDeviceMessage): SavedNetwork[] {
  return (message.stored_aps ?? []).map((ap) => ({ ssid: ap.ssid, security: ap.security_type, status: ap.status_type }));
}

/** Map dBm to 1–4 bars, roughly how phones do it (0 when unknown). */
export function signalBars(dbm: number | undefined): number {
  if (dbm === undefined) return 0;
  if (dbm >= -55) return 4;
  if (dbm >= -65) return 3;
  if (dbm >= -75) return 2;
  return 1;
}

/** Plain-English text for a device's connection status. */
export function describeConnectionStatus(status: ConnectionStatus | undefined): string {
  switch (status) {
    case 'ConnectionSuccess':
      return 'Connected';
    case 'InvalidCredentials':
      return 'Wrong password';
    case 'NotFound':
      return 'Network not found';
    case 'NoDHCP':
      return 'No IP address from router';
    case 'NoInternet':
      return 'Connected, but no internet';
    case 'CaptivePortal':
      return 'Needs a sign-in page (captive portal)';
    default:
      return 'Not checked yet';
  }
}

import { nameLookup } from '../enumNames';

/**
 * System Event (5030): a one-byte event code followed by a zero value byte.
 * Event codes come from the app's `yv9` enum; the payload from `aw9.java`.
 */
export const SystemEvent = {
  SyncComplete: 0,
  SyncFail: 1,
  FactoryReset: 2,
  PairStart: 3,
  PairComplete: 4,
  PairFail: 5,
  HostDidEnterForeground: 6,
  HostDidEnterBackground: 7,
  HandshakeComplete: 8,
  NewDownloadAvailable: 9,
  DeviceSoftwareUpdate: 10,
  DeviceDisconnect: 11,
  TutorialComplete: 12,
  SetupWizardStart: 13,
  SetupWizardComplete: 14,
  SetupWizardSkipped: 15,
  TimeUpdated: 16,
  RequestReboot: 17,
} as const;

export type SystemEventCode = (typeof SystemEvent)[keyof typeof SystemEvent];

export function encodeSystemEvent(event: SystemEventCode): Uint8Array {
  return Uint8Array.of(event, 0);
}

export const systemEventName = nameLookup(SystemEvent);

/**
 * Plain-English names for the camera's settings (the `features` command).
 * Unknown features fall back to a cleaned-up version of their id, so new
 * firmware still shows something sensible.
 */
import { humanizeFeatureName } from './virbProtocol';

const NAMES: Record<string, string> = {
  powerSave: 'Wi-Fi sleeps when idle',
  units: 'Units',
  microphoneAdvanced: 'Record audio',
  recordingLED: 'Recording light',
  tones: 'Sounds',
  friendlyName: 'Camera name',
  livePreviewLens: 'Live view lens',
  language: 'Voice language',
  videoModeRes: 'Video resolution',
  videoResolution: 'Video resolution',
  audioRecording: 'Record audio',
  gSensorSensitivity: 'Impact sensitivity',
  parkingGuard: 'Parking guard',
  dateTimeStamp: 'Date and time on video',
};

const VALUES: Record<string, Record<string, string>> = {
  powerSave: { '1m': 'After 1 minute', Never: 'Never' },
  units: { Statute: 'Miles', Metric: 'Kilometres' },
  microphoneAdvanced: { Off: 'Off', Internal: 'On' },
};

export function featureName(id: string): string {
  return NAMES[id] ?? humanizeFeatureName(id);
}

/** A readable value: known labels, language codes as language names, otherwise as-is. */
export function featureValueLabel(id: string, value: string): string {
  const known = VALUES[id]?.[value];
  if (known) return known;
  if (id === 'language' || id === 'voiceLanguage') return languageName(value);
  return value;
}

function languageName(code: string): string {
  try {
    const name = new Intl.DisplayNames(undefined, { type: 'language' }).of(code.replace('_', '-'));
    return name ?? code;
  } catch {
    return code;
  }
}

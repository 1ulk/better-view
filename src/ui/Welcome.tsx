import type { ReactNode } from 'react';
import { BluetoothIcon, CameraIcon, ChipIcon, SearchIcon } from './icons';

interface WelcomeProps {
  busy: boolean;
  onConnectBluetooth(): void;
  onBrowseCamera(): void;
  onConnectSimulator(): void;
  onExplore(): void;
}

const hasWebBluetooth = typeof navigator !== 'undefined' && 'bluetooth' in navigator;

export function Welcome({ busy, onConnectBluetooth, onBrowseCamera, onConnectSimulator, onExplore }: WelcomeProps) {
  return (
    <section className="welcome">
      <div className="welcome-intro">
        <h1>Talk to your Garmin, minus the app.</h1>
        <p>
          Connects straight from the browser, using the protocols recovered from the Garmin Drive APK. Every byte is
          shown in the packet log.
        </p>
      </div>

      {!hasWebBluetooth && (
        <p className="callout warning">
          This browser can't use Bluetooth. Open the page in Chrome or Edge on a computer or Android phone. Footage
          browsing and the simulator work everywhere.
        </p>
      )}

      <div className="choice-grid">
        <Choice
          primary
          icon={<CameraIcon />}
          title="Browse dash cam footage"
          detail="Play, download and delete clips over the camera's Wi-Fi"
          onClick={onBrowseCamera}
          disabled={busy}
        />
        <Choice
          icon={<BluetoothIcon />}
          title="Connect over Bluetooth"
          detail="Device info, Wi-Fi setup and the raw protocol"
          onClick={onConnectBluetooth}
          disabled={busy || !hasWebBluetooth}
        />
        <Choice
          icon={<ChipIcon />}
          title="Try the simulator"
          detail="A pretend Dash Cam 67W that speaks real GFDI"
          onClick={onConnectSimulator}
          disabled={busy}
        />
        <Choice
          icon={<SearchIcon />}
          title="Explore Bluetooth"
          detail="See which services and characteristics any device offers"
          onClick={onExplore}
          disabled={busy || !hasWebBluetooth}
        />
      </div>
    </section>
  );
}

interface ChoiceProps {
  icon: ReactNode;
  title: string;
  detail: string;
  primary?: boolean;
  disabled: boolean;
  onClick(): void;
}

function Choice({ icon, title, detail, primary, disabled, onClick }: ChoiceProps) {
  return (
    <button className={primary ? 'choice primary' : 'choice'} onClick={onClick} disabled={disabled}>
      {icon}
      <span className="choice-title">{title}</span>
      <span className="choice-detail">{detail}</span>
    </button>
  );
}

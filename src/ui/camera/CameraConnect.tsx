import { useState, type FormEvent } from 'react';
import { Card, ErrorCallout } from '../shared';
import { DEFAULT_CAMERA_ADDRESS, type CameraState } from './useCamera';

export function CameraConnect({ camera }: { camera: CameraState }) {
  const [address, setAddress] = useState(DEFAULT_CAMERA_ADDRESS);
  const busy = camera.pending !== null;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void camera.connect(address);
  };

  return (
    <div className="stack">
      <Card
        title="Connect to your dash cam over Wi-Fi"
        description="Browse, play, download and delete footage straight from the camera's memory card."
      >
        <ol className="steps">
          <li>
            Get the camera's Wi-Fi name and password. Cameras with a screen show them under <strong>Wi-Fi</strong> or{' '}
            <strong>Share Gallery</strong>. Screenless cameras such as the Mini 2 only hand them out over Bluetooth;
            reading them from the <strong>Bluetooth</strong> tab is still being worked out.
          </li>
          <li>Join that network from this computer, then connect below. Most cameras live at {DEFAULT_CAMERA_ADDRESS}.</li>
          <li>
            If the camera is already on your home Wi-Fi, use <strong>Find cameras</strong> instead. No hotspot needed.
          </li>
        </ol>

        <form className="inline-form" onSubmit={submit}>
          <label className="grow">
            Camera address
            <input value={address} onChange={(event) => setAddress(event.target.value)} spellCheck={false} required />
          </label>
          <button type="submit" disabled={busy}>
            {camera.pending === 'connect' ? 'Connecting…' : 'Connect'}
          </button>
          <button type="button" className="secondary" onClick={camera.discover} disabled={busy}>
            {camera.pending === 'discover' ? 'Searching…' : 'Find cameras'}
          </button>
          <button type="button" className="secondary" onClick={camera.connectDemo} disabled={busy}>
            Demo camera
          </button>
        </form>

        {camera.discovered?.length === 0 && (
          <p className="muted small">No cameras answered. Check that this computer and the camera share a network.</p>
        )}
        {camera.discovered && camera.discovered.length > 0 && (
          <ul className="found-list">
            {camera.discovered.map((found) => (
              <li key={found.address}>
                <button className="secondary" onClick={() => camera.connect(`${found.address}:${found.port}`)} disabled={busy}>
                  {found.name} <span className="muted">{found.address}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <ErrorCallout error={camera.error} />
      </Card>
    </div>
  );
}

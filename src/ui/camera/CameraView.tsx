import { useState } from 'react';
import { Tabs } from '../shared';
import { CameraConnect } from './CameraConnect';
import { CameraSettings } from './CameraSettings';
import { MediaBrowser } from './MediaBrowser';
import type { CameraState } from './useCamera';

type CameraTab = 'media' | 'settings';

/** The dash cam's Wi-Fi side: connect, then browse footage or change settings. */
export function CameraView({ camera }: { camera: CameraState }) {
  const [tab, setTab] = useState<CameraTab>('media');
  if (!camera.connection) return <CameraConnect camera={camera} />;
  // Wi-Fi can disappear while Settings is open; don't leave an unavailable tab selected.
  const selected = camera.connection.offline && tab === 'settings' ? 'media' : tab;

  return (
    <>
      <Tabs<CameraTab>
        tabs={[
          ['media', 'Footage', camera.media.length],
          // Settings are read from the camera itself.
          ...(camera.connection.offline ? [] : [['settings', 'Settings'] as const]),
        ]}
        selected={selected}
        onSelect={setTab}
      />
      {selected === 'media' && <MediaBrowser camera={camera} />}
      {selected === 'settings' && <CameraSettings client={camera.connection.client} />}
    </>
  );
}

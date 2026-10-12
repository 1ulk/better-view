import { useEffect, useState } from 'react';
import { humanizeFeatureName, type CameraFeature } from '../../camera/virbProtocol';
import type { VirbClient } from '../../camera/virbClient';
import { Card, ErrorCallout, useAsyncAction } from '../shared';

/** Every setting the camera exposes through `features`, editable in place. */
export function CameraSettings({ client }: { client: VirbClient }) {
  const [features, setFeatures] = useState<CameraFeature[] | null>(null);
  const { pending, error, run } = useAsyncAction<string>();

  useEffect(() => {
    void run('load', async () => setFeatures(await client.features()));
  }, [client, run]);

  const update = (feature: CameraFeature, value: string) =>
    run(feature.id, async () => setFeatures(await client.updateFeature(feature.id, value)));

  return (
    <Card title="Camera settings" description="Read from and written to the camera over Wi-Fi.">
      {features === null && pending === 'load' && <p className="muted">Reading settings…</p>}
      {features?.length === 0 && <p className="muted">The camera didn't report any settings.</p>}
      {features && features.length > 0 && (
        <dl className="settings-list">
          {features.map((feature) => (
            <div key={feature.id}>
              <dt>
                <label htmlFor={`feature-${feature.id}`}>{humanizeFeatureName(feature.id)}</label>
              </dt>
              <dd>
                {feature.options.length > 0 ? (
                  <select
                    id={`feature-${feature.id}`}
                    value={feature.value}
                    disabled={!feature.enabled || pending !== null}
                    onChange={(event) => update(feature, event.target.value)}
                  >
                    {feature.options.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span id={`feature-${feature.id}`}>{feature.value}</span>
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}
      <ErrorCallout error={error} />
    </Card>
  );
}

import { useEffect, useState } from 'react';
import { featureName, featureValueLabel } from '../../camera/featureLabels';
import type { CameraFeature } from '../../camera/virbProtocol';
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
                <label htmlFor={`feature-${feature.id}`}>{featureName(feature.id)}</label>
              </dt>
              <dd>
                <FeatureControl feature={feature} disabled={pending !== null} onChange={(value) => update(feature, value)} />
              </dd>
            </div>
          ))}
        </dl>
      )}
      <ErrorCallout error={error} />
    </Card>
  );
}

interface FeatureControlProps {
  feature: CameraFeature;
  disabled: boolean;
  onChange(value: string): void;
}

function FeatureControl({ feature, disabled, onChange }: FeatureControlProps) {
  const id = `feature-${feature.id}`;
  switch (feature.kind) {
    case 'choice':
      return (
        <select id={id} value={feature.value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
          {feature.options.map((option) => (
            <option key={option} value={option}>
              {featureValueLabel(feature.id, option)}
            </option>
          ))}
        </select>
      );
    case 'toggle':
      return (
        <input
          id={id}
          type="checkbox"
          className="switch"
          checked={feature.value === '1'}
          disabled={disabled}
          onChange={(event) => onChange(event.target.checked ? '1' : '0')}
        />
      );
    case 'readonly':
      return (
        <span id={id} className="muted">
          {feature.value === '1' ? 'On' : feature.value === '0' ? 'Off' : featureValueLabel(feature.id, feature.value)}
        </span>
      );
  }
}

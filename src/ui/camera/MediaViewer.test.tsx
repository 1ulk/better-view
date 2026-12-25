import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { CameraMediaItem } from '../../camera/virbProtocol';
import { MediaViewer } from './MediaViewer';

const clip: CameraMediaItem = {
  id: 'clip',
  name: 'GRMN0001.MP4',
  kind: 'video',
  url: 'http://192.168.0.1/DCIM/GRMN0001.MP4',
  durationSeconds: 60,
  canQueryThumbnail: false,
  favorite: false,
};

function viewer(items: CameraMediaItem[]) {
  return (
    <MediaViewer
      items={items}
      openId={clip.id}
      isDemo={true}
      deleting={false}
      onNavigate={vi.fn()}
      onClose={vi.fn()}
      onDelete={vi.fn()}
    />
  );
}

describe('MediaViewer', () => {
  it('unmounts cleanly when the open clip leaves the media list', () => {
    const { rerender } = render(viewer([clip]));
    expect(screen.getByRole('dialog', { name: clip.name })).toBeInTheDocument();

    rerender(viewer([]));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('renders nothing for an unknown open id', () => {
    render(viewer([]));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

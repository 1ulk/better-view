import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadPlates, type PlateFound } from '../../camera/plateStore';
import type { CameraMediaItem } from '../../camera/virbProtocol';
import { PlatesPanel, type ReadPlates } from './PlatesPanel';

const clip: CameraMediaItem = {
  id: 'clip',
  name: 'GRME0001.MP4',
  kind: 'video',
  url: 'http://192.168.0.1:80/DCIM/100EVENT/GRME0001.MP4',
  sizeBytes: 58_000_000,
  canQueryThumbnail: true,
  favorite: true,
};

// Made-up plates: tests never carry real ones.
const clearPlate: PlateFound = {
  text: 'AB12CDE',
  display: 'AB12 CDE',
  confidence: 0.92,
  region: 'United Kingdom',
  firstSeen: 14.6,
  lastSeen: 14.9,
  bestTime: 14.7,
  sightings: 3,
  colour: 'white',
  picture: 'data:image/jpeg;base64,AAAA',
  box: [0.4, 0.5, 0.45, 0.53],
};
const blurredPlate: PlateFound = { ...clearPlate, text: 'XY64ZTR', display: 'XY64 ZTR', confidence: 0.33, colour: 'black', bestTime: 19.7, firstSeen: 18.9 };

describe('PlatesPanel', () => {
  beforeEach(() => localStorage.clear());

  it('reads the clip, shows progress, then the plates', async () => {
    let finish: (plates: PlateFound[]) => void = () => undefined;
    const read: ReadPlates = vi.fn((_item, onProgress) => {
      onProgress({ stage: 'reading', fraction: 0.4 });
      return new Promise<PlateFound[]>((resolve) => (finish = resolve));
    });
    const user = userEvent.setup();
    render(<PlatesPanel item={clip} read={read} onShow={() => undefined} />);

    await user.click(screen.getByRole('button', { name: 'Read plates' }));
    expect(screen.getByText('Reading plates 40%')).toBeInTheDocument();
    finish([clearPlate, blurredPlate]);

    expect(await screen.findByRole('button', { name: 'AB12 CDE, show in the video' })).toHaveTextContent('white car · at 0:15');
    // Unsure readings are labelled as such.
    expect(screen.getByRole('button', { name: 'XY64 ZTR, show in the video' })).toHaveTextContent('best guess');
    expect(loadPlates(clip)?.plates).toHaveLength(2);
  });

  it('starts only one read when the button is double-clicked', async () => {
    let finish: (plates: PlateFound[]) => void = () => undefined;
    const read: ReadPlates = vi.fn(
      () =>
        new Promise<PlateFound[]>((resolve) => {
          finish = resolve;
        }),
    );
    render(<PlatesPanel item={clip} read={read} onShow={() => undefined} />);
    const button = screen.getByRole('button', { name: 'Read plates' });

    act(() => {
      button.click();
      button.click();
    });
    expect(read).toHaveBeenCalledOnce();

    await act(async () => finish([]));
    expect(await screen.findByText('No plates found in this clip.')).toBeInTheDocument();
  });

  it('jumps the video to where a plate was clearest', async () => {
    const onShow = vi.fn();
    const user = userEvent.setup();
    render(<PlatesPanel item={clip} read={async () => [clearPlate]} onShow={onShow} />);
    await user.click(screen.getByRole('button', { name: 'Read plates' }));
    await user.click(await screen.findByRole('button', { name: /AB12 CDE/ }));
    expect(onShow).toHaveBeenCalledWith(14.7);
  });

  it('offers the official tax and MOT check for British plates, copying the plate to paste in', async () => {
    const user = userEvent.setup(); // also gives the page a working clipboard
    render(<PlatesPanel item={clip} read={async () => [clearPlate, { ...clearPlate, text: 'B123ABC', display: 'B123ABC', region: 'Germany', firstSeen: 3 }]} onShow={() => undefined} />);
    await user.click(screen.getByRole('button', { name: 'Read plates' }));
    const checks = await screen.findAllByRole('link', { name: 'Tax & MOT' });
    expect(checks).toHaveLength(1); // the German plate isn't on the DVLA's register
    expect(checks[0]).toHaveAttribute('href', 'https://vehicleenquiry.service.gov.uk/');
    await user.click(checks[0]!);
    expect(await navigator.clipboard.readText()).toBe('AB12CDE');
    expect(await screen.findByText(/AB12CDE copied/)).toBeInTheDocument();
  });

  it('shows plates read before, and removes them on request', async () => {
    const user = userEvent.setup();
    const first = render(<PlatesPanel item={clip} read={async () => [clearPlate]} onShow={() => undefined} />);
    await user.click(screen.getByRole('button', { name: 'Read plates' }));
    await screen.findByRole('button', { name: /AB12 CDE/ });
    first.unmount();

    render(<PlatesPanel item={clip} read={async () => []} onShow={() => undefined} />);
    expect(screen.getByRole('button', { name: /AB12 CDE/ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remove plates' }));
    expect(screen.getByRole('button', { name: 'Read plates' })).toBeInTheDocument();
    expect(loadPlates(clip)).toBeUndefined();
  });

  it('can be cancelled, and says when nothing was found', async () => {
    const read: ReadPlates = (_item, _onProgress, signal) =>
      new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('Cancelled'))));
    const user = userEvent.setup();
    const { rerender } = render(<PlatesPanel item={clip} read={read} onShow={() => undefined} />);
    await user.click(screen.getByRole('button', { name: 'Read plates' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByRole('button', { name: 'Read plates' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    rerender(<PlatesPanel item={clip} read={async () => []} onShow={() => undefined} />);
    await user.click(screen.getByRole('button', { name: 'Read plates' }));
    expect(await screen.findByText('No plates found in this clip.')).toBeInTheDocument();
  });
});

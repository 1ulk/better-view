import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from './App';

const CONNECT_TIMEOUT = { timeout: 5000 };

async function openDemoCamera() {
  const user = userEvent.setup();
  render(<App />);
  await user.click(screen.getByRole('button', { name: /demo camera/i }));
  await screen.findByRole('heading', { name: 'Dash Cam 67W' }, CONNECT_TIMEOUT);
  return user;
}

describe('App', () => {
  it('opens on the camera connect screen', () => {
    render(<App />);
    expect(screen.getByRole('status')).toHaveTextContent('Not connected');
    expect(screen.getByLabelText('Camera address')).toHaveValue('192.168.0.1');
    expect(screen.getByRole('tab', { name: 'Footage' })).toHaveAttribute('aria-selected', 'true');
  });

  it('explains when the browser has no Bluetooth', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('tab', { name: 'Bluetooth' }));
    // jsdom has no Web Bluetooth, just like Safari or Firefox.
    expect(screen.getByRole('button', { name: /pick a device/i })).toBeDisabled();
    expect(screen.getByText(/this browser can't use bluetooth/i)).toBeInTheDocument();
  });

  it('shows the camera in the header once connected', async () => {
    await openDemoCamera();
    expect(screen.getByRole('status')).toHaveTextContent(/Connected.*Dash Cam 67W · demo/);
  });
});

describe('footage', () => {
  it('groups footage by day and filters it', async () => {
    const user = await openDemoCamera();
    expect(screen.getByRole('heading', { name: 'Today' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Video GRMN/ }).length).toBeGreaterThan(3);

    await user.click(screen.getByRole('radio', { name: /photos/i }));
    expect(screen.queryAllByRole('button', { name: /^Video GRMN/ })).toHaveLength(0);
    expect(screen.getAllByRole('button', { name: /^Photo GRMN/ })).toHaveLength(2);
  });

  it('opens a clip, steps through items, and deletes after confirming', async () => {
    const user = await openDemoCamera();
    await user.click(screen.getByRole('button', { name: 'Video GRMN0118.MP4' }));
    const viewer = screen.getByRole('dialog', { name: 'GRMN0118.MP4' });
    expect(within(viewer).getByRole('link', { name: 'Download' })).toHaveAttribute('download', 'GRMN0118.MP4');

    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('dialog', { name: 'GRMN0117.MP4' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: /really delete/i }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Video GRMN0117.MP4' })).not.toBeInTheDocument();
  });

  it('closes the viewer with Escape', async () => {
    const user = await openDemoCamera();
    await user.click(screen.getByRole('button', { name: 'Video GRMN0118.MP4' }));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('saves the current clip', async () => {
    const user = await openDemoCamera();
    const before = screen.getAllByRole('button', { name: /^Video GRMN/ }).length;
    await user.click(screen.getByRole('button', { name: /save current clip/i }));
    await vi.waitFor(() => expect(screen.getAllByRole('button', { name: /^Video GRMN/ })).toHaveLength(before + 1));
  });

  it('changes a camera setting', async () => {
    const user = await openDemoCamera();
    await user.click(screen.getByRole('tab', { name: 'Settings' }));
    const resolution = await screen.findByLabelText('Video resolution');
    await user.selectOptions(resolution, '720p');
    await vi.waitFor(() => expect(screen.getByLabelText('Video resolution')).toHaveValue('720p'));
  });

  it('returns to the connect screen on disconnect', async () => {
    const user = await openDemoCamera();
    await user.click(screen.getByRole('button', { name: 'Disconnect' }));
    expect(screen.getByLabelText('Camera address')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Not connected');
  });

  it('shows a readable error when no camera answers', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 502 })));
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Connect' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The camera at 192.168.0.1 answered with HTTP 502');
    vi.unstubAllGlobals();
  });
});

describe('Bluetooth report', () => {
  it('lists services, characteristics and the values read', async () => {
    const { buildReport } = await import('./BluetoothExplorer');
    const report = buildReport(
      'Dash Cam Mini 2',
      [
        {
          uuid: '6a4e3500-667b-11e3-949a-0800200c9a66',
          name: 'Garmin service (purpose unknown)',
          characteristics: [
            { uuid: '6a4e3501-667b-11e3-949a-0800200c9a66', properties: ['read', 'notify'], characteristic: {} as BluetoothRemoteGATTCharacteristic },
          ],
        },
      ],
      { '6a4e3501-667b-11e3-949a-0800200c9a66': ['48 69   Hi'] },
    );
    expect(report).toContain('Device: Dash Cam Mini 2');
    expect(report).toContain('Service 6a4e3500-667b-11e3-949a-0800200c9a66  Garmin service (purpose unknown)');
    expect(report).toContain('  6a4e3501-667b-11e3-949a-0800200c9a66  Unknown characteristic  [read, notify]');
    expect(report).toContain('      48 69   Hi');
  });
});

import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { FrameLogEntry } from '../session/gfdiSession';
import { App } from './App';
import { matchesFilter } from './PacketLog';
import { signalBars } from '../features/wifiSetup';

const CONNECT_TIMEOUT = { timeout: 5000 };

async function startSimulator() {
  const user = userEvent.setup();
  render(<App />);
  await user.click(screen.getByRole('button', { name: /try the simulator/i }));
  await screen.findByRole('heading', { name: 'Garmin Dash Cam 67W' }, CONNECT_TIMEOUT);
  return user;
}

describe('App with the simulator', () => {
  it('starts on the welcome screen, with Bluetooth disabled where the browser lacks it', () => {
    render(<App />);
    expect(screen.getByText(/not connected/i)).toBeInTheDocument();
    // jsdom has no Web Bluetooth, just like Safari or Firefox.
    expect(screen.getByRole('button', { name: /connect over bluetooth/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /browse dash cam footage/i })).toBeEnabled();
    expect(screen.getByText(/this browser can't use bluetooth/i)).toBeInTheDocument();
  });

  it('connects and shows the device details', async () => {
    await startSimulator();
    expect(screen.getByRole('status')).toHaveTextContent('Connected');
    expect(screen.getByText('Unit ID').nextSibling).toHaveTextContent('0000000001');
    expect(screen.getByText('4.10', { selector: 'dd' })).toBeInTheDocument();
  });

  it('asks the device for its protobuf capabilities', async () => {
    const user = await startSimulator();
    await user.click(screen.getByRole('button', { name: /ask for capabilities/i }));
    expect(await screen.findByText(/"guid_status":"UNSET"/)).toBeInTheDocument();
  });

  it('scans for Wi-Fi and saves a network', async () => {
    const user = await startSimulator();
    await user.click(screen.getByRole('tab', { name: 'Wi-Fi' }));
    await user.click(screen.getByRole('button', { name: 'Scan' }));
    await user.click(await screen.findByRole('button', { name: /pixel hotspot/i }));
    expect(screen.getByLabelText('Network name')).toHaveValue('Pixel Hotspot');

    await user.type(screen.getByLabelText('Password'), 'correct horse');
    await user.click(screen.getByRole('button', { name: /save to device/i }));
    expect(await screen.findByText('Not checked yet', { selector: '.status-tag' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /test connection/i }));
    expect(await screen.findByText('Connected', { selector: '.status-tag' })).toBeInTheDocument();
  });

  it('logs every packet and can filter them', async () => {
    const user = await startSimulator();
    await user.click(screen.getByRole('tab', { name: /packets/i }));
    const log = screen.getByRole('log');
    expect(within(log).getAllByText('DeviceInformation').length).toBeGreaterThan(0);

    await user.type(screen.getByLabelText('Filter packets'), 'Configuration');
    expect(within(log).queryByText('DeviceInformation')).not.toBeInTheDocument();
    expect(within(log).getAllByText('Configuration').length).toBeGreaterThan(0);
  });

  it('returns to the welcome screen on disconnect', async () => {
    const user = await startSimulator();
    await user.click(screen.getByRole('button', { name: 'Disconnect' }));
    expect(screen.getByRole('button', { name: /try the simulator/i })).toBeInTheDocument();
  });
});

describe('App footage browser with the demo camera', () => {
  async function openDemoCamera() {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: /browse dash cam footage/i }));
    await user.click(screen.getByRole('button', { name: /demo camera/i }));
    await screen.findByRole('heading', { name: 'Dash Cam 67W' }, CONNECT_TIMEOUT);
    return user;
  }

  it('shows footage grouped by day with filters', async () => {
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

  it('goes back to the connect screen on disconnect', async () => {
    const user = await openDemoCamera();
    await user.click(screen.getByRole('button', { name: 'Disconnect' }));
    expect(screen.getByLabelText('Camera address')).toHaveValue('192.168.0.1');
  });
});

describe('UI helpers', () => {
  it('turns dBm into signal bars', () => {
    expect([-40, -60, -70, -90, undefined].map(signalBars)).toEqual([4, 3, 2, 1, 0]);
  });

  it('filters packets by name, id or note', () => {
    const frame = { name: 'Response', type: 5000, note: 'Ack for SystemEvent', direction: 'in' } as FrameLogEntry;
    expect(matchesFilter(frame, 'systemevent')).toBe(true);
    expect(matchesFilter(frame, '5000')).toBe(true);
    expect(matchesFilter(frame, 'wifi')).toBe(false);
  });
});

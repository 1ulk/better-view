import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { saveMediaList } from '../camera/mediaListCache';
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
    expect(screen.getByText('Better View Dash')).toBeInTheDocument();
    expect(screen.getByLabelText('Camera address')).toHaveValue('192.168.0.1');
    // Bluetooth + Wi-Fi joining needs the Android app; the browser offers the demo instead.
    expect(screen.getByRole('button', { name: 'Connect' })).toBeDisabled();
    expect(screen.getByText(/needs the Android app/)).toBeInTheDocument();
  });

  it('shows the camera in the header once connected', async () => {
    await openDemoCamera();
    expect(screen.getByRole('status')).toHaveTextContent(/Connected.*Dash Cam 67W · demo/);
  });
});

describe('offline', () => {
  it('browses the last list from a camera with no camera, and says which clips need it', async () => {
    saveMediaList({ model: 'Dash Cam Mini 2', deviceId: '0000000001' }, [
      {
        id: 'http://192.168.0.1:80/DCIM/100UNSVD/GRMN0001.MP4',
        name: 'GRMN0001.MP4',
        kind: 'video',
        url: 'http://192.168.0.1:80/DCIM/100UNSVD/GRMN0001.MP4',
        date: new Date(),
        favorite: false,
        subtype: 'unsaved',
        canQueryThumbnail: true,
      },
    ]);
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Browse' }));

    expect(screen.getByRole('status')).toHaveTextContent('Offline');
    expect(screen.queryByRole('tab', { name: 'Settings' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /save current clip/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Video GRMN0001.MP4' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('This clip is on the camera');
    expect(within(screen.getByRole('dialog')).queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    localStorage.clear();
  });
});

describe('footage', () => {
  it('groups footage by day and filters it', async () => {
    // Midday, so the demo's newest clips (minutes old) are on "Today" whenever the test runs.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 9, 13, 12, 0) });
    const user = await openDemoCamera();
    expect(screen.getByRole('heading', { name: 'Today' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Video GRMN/ }).length).toBeGreaterThan(3);

    await user.click(screen.getByRole('radio', { name: /photos/i }));
    expect(screen.queryAllByRole('button', { name: /^Video GRMN/ })).toHaveLength(0);
    expect(screen.getAllByRole('button', { name: /^Photo GRMN/ })).toHaveLength(2);

    // The demo camera has two saved events among its clips.
    await user.click(screen.getByRole('radio', { name: /events/i }));
    expect(screen.getAllByRole('button', { name: /^Video GRMN/ })).toHaveLength(2);
    await user.click(screen.getByRole('radio', { name: /loop recordings/i }));
    expect(screen.getAllByRole('button', { name: /^Video GRMN/ })).toHaveLength(6);
    vi.useRealTimers();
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

  it('labels events and shows where a clip sits in its drive', async () => {
    const user = await openDemoCamera();
    const incident = screen.getByRole('button', { name: 'Video GRMN0117.MP4' });
    expect(within(incident).getByText('Incident')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Video GRMN0115.MP4' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Clip 2 of 2 in this drive');
  });

  it('selects several items and deletes them together', async () => {
    const user = await openDemoCamera();
    await user.click(screen.getByRole('button', { name: 'Select' }));
    await user.click(screen.getByRole('button', { name: 'Video GRMN0118.MP4' }));
    await user.click(screen.getByRole('button', { name: 'Photo GRMN0116.JPG' }));
    expect(screen.getByText(/2 selected/)).toBeInTheDocument();
    // Selecting doesn't open the viewer.
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Delete 2' }));
    await user.click(screen.getByRole('button', { name: 'Really delete 2 items?' }));
    await vi.waitFor(() => expect(screen.queryByRole('button', { name: 'Video GRMN0118.MP4' })).not.toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Photo GRMN0116.JPG' })).not.toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Select' })).toBeInTheDocument();
  });

  it('warns when the card is nearly full and clears loop recordings', async () => {
    const user = await openDemoCamera();
    // The demo camera has 1.2 GB of 16 GB free.
    expect(await screen.findByRole('meter', { name: 'Card space used' })).toHaveAttribute('aria-valuenow', '93');
    expect(screen.getByText(/card is nearly full/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Review loop recordings' }));
    expect(screen.getByRole('radio', { name: /loop recordings/i })).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Delete 6' }));
    await user.click(screen.getByRole('button', { name: 'Delete 6 items (672 MB)?' }));

    await vi.waitFor(() => expect(screen.queryAllByRole('button', { name: /^Video GRMN/ })).toHaveLength(0));
    await vi.waitFor(() => expect(screen.queryByText(/card is nearly full/)).not.toBeInTheDocument());
  });

  it('switches between the cameras of a multi-camera set-up', async () => {
    const user = await openDemoCamera();
    const cameras = screen.getByRole('radiogroup', { name: 'Camera' });
    expect(within(cameras).getByRole('radio', { name: 'Dash Cam 67W' })).toBeChecked();

    // Changes on one camera stay with that camera.
    await user.click(screen.getByRole('button', { name: 'Video GRMN0118.MP4' }));
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: /really delete/i }));
    await vi.waitFor(() => expect(screen.queryByRole('button', { name: 'Video GRMN0118.MP4' })).not.toBeInTheDocument());

    // Switching waits until the delete has finished (it also re-reads the card's free space).
    const rear = within(cameras).getByRole('radio', { name: 'Dash Cam Mini 2' });
    await vi.waitFor(() => expect(rear).toBeEnabled());
    await user.click(rear);
    // Nothing happens until the switch is confirmed.
    expect(screen.getByRole('heading', { name: 'Dash Cam 67W' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Switch' }));
    await screen.findByRole('heading', { name: 'Dash Cam Mini 2' }, CONNECT_TIMEOUT);
    expect(screen.getByRole('button', { name: 'Video GRMN0118.MP4' })).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: 'Dash Cam 67W' }));
    await user.click(screen.getByRole('button', { name: 'Switch' }));
    await screen.findByRole('heading', { name: 'Dash Cam 67W' }, CONNECT_TIMEOUT);
    expect(screen.queryByRole('button', { name: 'Video GRMN0118.MP4' })).not.toBeInTheDocument();
  });

  it('deletes only loop recordings older than a chosen age', async () => {
    const user = await openDemoCamera();
    await user.click(screen.getByRole('radio', { name: /loop recordings/i }));
    // The demo's oldest loop recordings are two days old, so a month finds none.
    await user.selectOptions(screen.getByRole('combobox'), 'older than 1 month');
    expect(screen.getByRole('button', { name: 'None to delete' })).toBeDisabled();
    await user.selectOptions(screen.getByRole('combobox'), 'all loop recordings');
    expect(screen.getByRole('button', { name: 'Delete 6' })).toBeEnabled();
  });

  it("shows the clip's speed and route from its own GPS, and a map link", async () => {
    const user = await openDemoCamera();
    await user.click(screen.getByRole('button', { name: 'Video GRMN0118.MP4' }));
    const viewer = screen.getByRole('dialog');
    expect(within(viewer).getByLabelText('Speed')).toHaveTextContent(/\d+ (mph|km\/h)/);
    expect(within(viewer).getByRole('img', { name: 'Route' })).toBeInTheDocument();
    expect(within(viewer).getByRole('link', { name: 'Open in maps' })).toHaveAttribute(
      'href',
      expect.stringMatching(/^https:\/\/www\.openstreetmap\.org\//),
    );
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
    await user.click(screen.getByRole('button', { name: 'Connect by address' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The camera at 192.168.0.1 answered with HTTP 502');
    vi.unstubAllGlobals();
  });
});


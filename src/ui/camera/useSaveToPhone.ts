/** Save one item to the phone's gallery (Android app), tracking progress, then share it. */
import { useCallback, useState } from 'react';
import type { CameraMediaItem } from '../../camera/virbProtocol';
import { saveToPhone, shareSaved, type SavedMedia } from '../../platform/mediaSaver';

export type SaveState =
  | { stage: 'idle' }
  | { stage: 'saving'; fraction: number }
  | { stage: 'saved'; saved: SavedMedia }
  | { stage: 'failed'; error: Error };

export function useSaveToPhone(item: CameraMediaItem | undefined) {
  const [state, setState] = useState<SaveState>({ stage: 'idle' });

  const save = useCallback(async () => {
    if (!item) return;
    setState({ stage: 'saving', fraction: 0 });
    try {
      const saved = await saveToPhone(item, (fraction) => setState({ stage: 'saving', fraction }));
      setState({ stage: 'saved', saved });
    } catch (error) {
      setState({ stage: 'failed', error: error instanceof Error ? error : new Error(String(error)) });
    }
  }, [item]);

  const share = useCallback(async () => {
    if (state.stage === 'saved') await shareSaved(state.saved);
  }, [state]);

  return { state, save, share };
}

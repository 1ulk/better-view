/**
 * Copy text: Android's clipboard in the app (the WebView's own clipboard API
 * isn't reliable there), the browser's elsewhere. Resolves false if it couldn't.
 */
import { Clipboard } from '@capacitor/clipboard';
import { isNativeApp } from './nativeApp';

export async function copyText(text: string): Promise<boolean> {
  try {
    if (isNativeApp()) await Clipboard.write({ string: text });
    else await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

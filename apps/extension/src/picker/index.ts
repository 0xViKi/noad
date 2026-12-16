/**
 * Element picker page script. The background injects it into the top frame
 * (isolated world) when the user starts the picker, then calls the entry
 * point below with the session token and the UI's address.
 */
import { startPicker } from '@noad/cosmetic-engine/picker-page';

const g = globalThis as {
  __noadPicker?: (token: string, uiUrl: string, uiOrigin: string) => void;
  __noadPickerStop?: (() => void) | undefined;
};

g.__noadPicker = (token, uiUrl, uiOrigin) => {
  // A second start replaces the running session.
  g.__noadPickerStop?.();
  const stop = startPicker(document, token, uiUrl, uiOrigin);
  g.__noadPickerStop = () => {
    stop();
    g.__noadPickerStop = undefined;
  };
};

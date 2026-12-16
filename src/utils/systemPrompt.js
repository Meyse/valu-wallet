// True while the app waits for a system prompt (Face ID, Touch ID or the passcode). iOS makes the app
// "inactive" while such a prompt shows, as it does for the app switcher. The native app switcher
// cover (ios/verusMobile/SceneDelegate.mm) reads this flag, so it does not cover the screen behind a
// prompt.
import {NativeModules, Platform} from 'react-native';

let open = 0;

const tellNative = value => {
  if (Platform.OS !== 'ios') return;
  try {
    NativeModules.ValuAppCover?.setPromptOpen?.(value);
  } catch (e) {
    // A native build without the module: nothing to tell.
  }
};

export const systemPromptOpen = () => open > 0;

// Runs fn (which shows a system prompt) and marks the prompt open until fn ends.
export async function withSystemPrompt(fn) {
  open += 1;
  if (open === 1) tellNative(true);
  try {
    return await fn();
  } finally {
    open -= 1;
    if (open === 0) tellNative(false);
  }
}

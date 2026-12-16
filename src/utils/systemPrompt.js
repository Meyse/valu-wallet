// True while the app waits for a system prompt (Face ID, Touch ID or the passcode). iOS makes the app
// "inactive" while such a prompt shows, as it does for the app switcher. The app switcher cover
// (redesign/home/AppSwitcherCover.js) reads this, so it does not cover the screen behind a prompt.
let open = 0;

export const systemPromptOpen = () => open > 0;

// Runs fn (which shows a system prompt) and marks the prompt open until fn ends.
export async function withSystemPrompt(fn) {
  open += 1;
  try {
    return await fn();
  } finally {
    open -= 1;
  }
}

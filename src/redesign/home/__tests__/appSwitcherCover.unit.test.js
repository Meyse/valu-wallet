// The app switcher cover hides the wallet when the app leaves, but never behind a Face ID or
// passcode prompt of the app (iOS makes the app "inactive" for both).
jest.mock('react-native-reanimated', () => ({useSharedValue: value => ({value})}));
jest.mock('../../components/OnboardingBackground', () => () => null);
jest.mock('../../components/gradientMorph', () => ({SCENES: {hero: {}}}));
jest.mock('../../components/Icon', () => () => null);
import {coverOn} from '../AppSwitcherCover';
import {systemPromptOpen, withSystemPrompt} from '../../../utils/systemPrompt';

describe('app switcher cover', () => {
  it('covers in the app switcher and in the background; not while active', () => {
    expect(coverOn('inactive', false)).toBe(true);
    expect(coverOn('background', false)).toBe(true);
    expect(coverOn('active', false)).toBe(false);
  });

  it('stays off behind a system prompt, but still covers when the app goes to the background', () => {
    expect(coverOn('inactive', true)).toBe(false);
    expect(coverOn('background', true)).toBe(true);
  });

  it('the prompt mark ends with the prompt, also when it fails', async () => {
    let during;
    await expect(
      withSystemPrompt(async () => {
        during = systemPromptOpen();
        throw new Error('cancel');
      }),
    ).rejects.toThrow('cancel');
    expect(during).toBe(true);
    expect(systemPromptOpen()).toBe(false);
  });
});

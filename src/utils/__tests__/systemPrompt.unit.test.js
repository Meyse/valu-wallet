// The native app switcher cover (iOS) stays off while a Face ID or passcode prompt of the app is open:
// JS tells it when the first prompt opens and when the last one ends, also when a prompt fails.
import {NativeModules, Platform} from 'react-native';
import {systemPromptOpen, withSystemPrompt} from '../systemPrompt';

describe('system prompt flag', () => {
  beforeEach(() => {
    Platform.OS = 'ios';
    NativeModules.ValuAppCover = {setPromptOpen: jest.fn()};
  });

  it('marks the prompt open for its run, and tells the native cover', async () => {
    let during;
    await withSystemPrompt(async () => {
      during = systemPromptOpen();
    });
    expect(during).toBe(true);
    expect(systemPromptOpen()).toBe(false);
    expect(NativeModules.ValuAppCover.setPromptOpen.mock.calls).toEqual([[true], [false]]);
  });

  it('a nested prompt (one read inside another) keeps it open until the outer one ends', async () => {
    await withSystemPrompt(async () => {
      await withSystemPrompt(async () => {});
      expect(systemPromptOpen()).toBe(true);
    });
    expect(NativeModules.ValuAppCover.setPromptOpen.mock.calls).toEqual([[true], [false]]);
  });

  it('a cancelled prompt also ends the mark', async () => {
    await expect(
      withSystemPrompt(async () => {
        throw new Error('cancel');
      }),
    ).rejects.toThrow('cancel');
    expect(systemPromptOpen()).toBe(false);
    expect(NativeModules.ValuAppCover.setPromptOpen).toHaveBeenLastCalledWith(false);
  });
});

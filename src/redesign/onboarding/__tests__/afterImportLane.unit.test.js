// Re-review finding 3: an import lane that ends before the phone lock probe answered waits for it
// (OnboardingContext.afterImport). A lane the user leaves during that wait (Back from QR to Key,
// another lane) must not navigate later: useAfterImport cancels the wait on blur and on unmount.
import React from 'react';
import {act, create} from 'react-test-renderer';
import {OnboardingProvider, useOnboarding} from '../OnboardingContext';
import {useAfterImport} from '../import/afterImport';

const makeNavigation = () => {
  const listeners = {};
  return {
    navigate: jest.fn(),
    addListener: (name, fn) => {
      listeners[name] = fn;
      return () => delete listeners[name];
    },
    fire: name => listeners[name]?.(),
  };
};

const renderLanes = () => {
  const ob = {current: null};
  const lanes = {};
  function Lane({name, navigation}) {
    const onboarding = useOnboarding();
    const afterImport = useAfterImport(onboarding, navigation);
    lanes[name] = () => afterImport(name, step => navigation.navigate(step));
    return null;
  }
  function Probe() {
    ob.current = useOnboarding();
    return null;
  }
  const qr = makeNavigation();
  const key = makeNavigation();
  let renderer;
  const tree = showQr => (
    <OnboardingProvider>
      <Probe />
      <Lane name="ImportKey" navigation={key} />
      {showQr ? <Lane name="ScanQr" navigation={qr} /> : null}
    </OnboardingProvider>
  );
  act(() => {
    renderer = create(tree(true));
  });
  return {ob, lanes, qr, key, closeQr: () => act(() => renderer.update(tree(false))), unmount: () => act(() => renderer.unmount())};
};

const answer = ob => act(async () => ob.current.setDeviceLock({supported: true, reason: null, biometric: true}));

describe('import lane: a wait of a lane that was left never navigates', () => {
  it('Back from QR to Key during the wait: the QR wait is cancelled (unmount)', async () => {
    const {ob, lanes, qr, key, closeQr, unmount} = renderLanes();
    act(() => lanes.ScanQr());
    closeQr();
    await answer(ob);
    expect(qr.navigate).not.toHaveBeenCalled();
    expect(key.navigate).not.toHaveBeenCalled();
    unmount();
  });

  it('a lane that loses focus during the wait: cancelled (blur)', async () => {
    const {ob, lanes, qr, unmount} = renderLanes();
    act(() => lanes.ScanQr());
    act(() => qr.fire('blur'));
    await answer(ob);
    expect(qr.navigate).not.toHaveBeenCalled();
    unmount();
  });

  it('another lane that ends later routes, once; the older wait does not', async () => {
    const {ob, lanes, qr, key, unmount} = renderLanes();
    act(() => lanes.ScanQr());
    act(() => qr.fire('blur'));
    act(() => lanes.ImportKey());
    await answer(ob);
    expect(qr.navigate).not.toHaveBeenCalled();
    expect(key.navigate).toHaveBeenCalledTimes(1);
    unmount();
  });

  it('a lane that stays routes when the probe answers', async () => {
    const {ob, lanes, qr, unmount} = renderLanes();
    act(() => ob.current.setBiometry({biometry: true}));
    act(() => lanes.ScanQr());
    await answer(ob);
    expect(qr.navigate).toHaveBeenCalledWith('LockWallet');
    unmount();
  });
});

// Final review, finding 2: the key or the words edited during the wait after Continue. The lane
// gives useAfterImport the value it would import now (ImportKey, ImportPhrase); a change of it
// cancels the wait, so the value submitted earlier never goes on.
describe('import lane: an edit of the input during the wait cancels it', () => {
  const renderInput = () => {
    const ob = {current: null};
    const nav = makeNavigation();
    let submit;
    function Lane({input}) {
      const onboarding = useOnboarding();
      const afterImport = useAfterImport(onboarding, nav, input);
      submit = () => afterImport('ImportKey', step => nav.navigate(step));
      return null;
    }
    function Probe() {
      ob.current = useOnboarding();
      return null;
    }
    let renderer;
    const tree = input => (
      <OnboardingProvider>
        <Probe />
        <Lane input={input} />
      </OnboardingProvider>
    );
    act(() => {
      renderer = create(tree('key-A'));
    });
    return {ob, nav, submit: () => act(() => submit()), setInput: v => act(() => renderer.update(tree(v))), unmount: () => act(() => renderer.unmount())};
  };

  it.each([
    ['another valid value', 'key-B'],
    ['a value that cannot go on', null],
  ])('Continue, then the input changes to %s: the wait never navigates', async (_, edited) => {
    const {ob, nav, submit, setInput, unmount} = renderInput();
    submit();
    setInput(edited);
    await answer(ob);
    expect(nav.navigate).not.toHaveBeenCalled();
    unmount();
  });

  it('Continue, a render with the same input: the wait still routes; Continue after an edit routes once', async () => {
    const {ob, nav, submit, setInput, unmount} = renderInput();
    submit();
    setInput('key-A');
    await answer(ob);
    expect(nav.navigate).toHaveBeenCalledTimes(1);
    unmount();

    const second = renderInput();
    second.submit();
    second.setInput('key-B');
    second.submit();
    await answer(second.ob);
    expect(second.nav.navigate).toHaveBeenCalledTimes(1);
    second.unmount();
  });
});

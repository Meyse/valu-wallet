// The cases of scripts/check-delegated-signer-gate.js in Verus Mobile.
import {
  DELEGATED_SIGNER_GATE_OUTCOMES as OUTCOMES,
  DELEGATED_SIGNER_SELECTION_MODES as MODES,
  createDelegatedSignerAccountError,
  getDelegatedSignerUnlockPlan,
  requestDelegatedSignerWallet,
  validateWithDelegatedSignerGate,
} from '../../deeplink/delegatedSignerGate';

const CANCELLED = 'WALLET_UNLOCK_CANCELLED';
const mainnet = accountHash => ({accountHash, testnetOverrides: {}});
const testnet = accountHash => ({accountHash, testnetOverrides: {VRSCTEST: true}});

const signedOut = async (accounts, requestUnlock) => {
  const validateRequest = jest.fn(async () => {});
  const {outcome} = await validateWithDelegatedSignerGate({
    requiresDelegatedSignerCheck: true,
    signedIn: false,
    validateRequest,
    unlockForDelegatedSigner: () => requestDelegatedSignerWallet({
      accounts,
      requestIsTestnet: true,
      requestUnlock,
      unlockCancelledCode: CANCELLED,
      unlockOptions: {reason: 'test'},
    }),
  });
  return {outcome, validateRequest};
};

it('opens no unlock when no profile is on the network of the request', async () => {
  const unlock = jest.fn();
  const {outcome, validateRequest} = await signedOut([mainnet('main')], unlock);
  expect(outcome).toBe(OUTCOMES.NO_MATCHING_PROFILES);
  expect(unlock).not.toHaveBeenCalled();
  expect(validateRequest).not.toHaveBeenCalled();
});

it.each([
  [[mainnet('main'), testnet('a')], MODES.SINGLE_PROFILE, ['a']],
  [[testnet('a'), mainnet('main'), testnet('b')], MODES.CHOOSE_PROFILE, ['a', 'b']],
])('offers only the profiles on the network of the request (%#)', async (accounts, mode, hashes) => {
  const unlock = jest.fn(async () => {});
  const {outcome, validateRequest} = await signedOut(accounts, unlock);
  expect(getDelegatedSignerUnlockPlan(accounts, true).selectionMode).toBe(mode);
  expect(unlock).toHaveBeenCalledWith({reason: 'test', accountHashes: hashes});
  expect(outcome).toBe(OUTCOMES.VALIDATED);
  expect(validateRequest).toHaveBeenCalledTimes(1);
});

it.each([
  ['chooser', [testnet('a'), testnet('b')]],
  ['unlock', [testnet('a')]],
])('validates nothing after a cancel in the %s', async (_, accounts) => {
  const {outcome, validateRequest} = await signedOut(accounts, async () => {
    throw Object.assign(new Error('cancel'), {code: CANCELLED});
  });
  expect(outcome).toBe(OUTCOMES.CANCELLED);
  expect(validateRequest).not.toHaveBeenCalled();
});

it.each([
  ['an acceptable', 0],
  ['the wrong', 1],
])('signed in with %s wallet', async (_, refusals) => {
  const validateRequest = jest.fn(async () => {
    if (validateRequest.mock.calls.length <= refusals) throw createDelegatedSignerAccountError();
  });
  const unlockForDelegatedSigner = jest.fn(async () => ({outcome: OUTCOMES.UNLOCKED}));
  await expect(validateWithDelegatedSignerGate({
    requiresDelegatedSignerCheck: true, signedIn: true, validateRequest, unlockForDelegatedSigner,
  })).resolves.toEqual({outcome: OUTCOMES.VALIDATED});
  expect(validateRequest).toHaveBeenCalledTimes(refusals + 1);
  expect(unlockForDelegatedSigner).toHaveBeenCalledTimes(refusals);
});

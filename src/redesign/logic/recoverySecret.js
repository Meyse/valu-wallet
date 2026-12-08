// One rule for every recover way (phrase, QR, private key, NFC chip, cloud backup). The ways call
// setRecoverySecret in OnboardingContext, which applies this.
import {isValid24WordBip39Mnemonic} from '../../utils/seedDetails/seedDetails';

// A 24-word BIP39 phrase also gives the shielded (Z) seed, as the old NFC import (useSeedAsZ): a new
// Valu wallet makes its Z address from its 24 words, so a restore of them must give it back. A
// shorter phrase or a private key does not.
export const secretHasShieldedSeed = secret => isValid24WordBip39Mnemonic(secret);

// The onboarding values that follow from a new recovery secret. The cloud file id belongs to the
// secret: only the cloud way gives one.
export const recoverySecretChange = (secret, cloudBackupId = null) => ({
  secret,
  seedHasZ: secretHasShieldedSeed(secret),
  cloudBackupId,
});

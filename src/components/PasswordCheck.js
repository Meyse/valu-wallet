import * as React from 'react';
import { Dialog, Portal } from 'react-native-paper';
import Button from './Button';
import { checkPinForUser } from '../utils/asyncStore/asyncStore';
import { getSupportedBiometryType } from '../utils/keychain/keychain';
import PasswordInput from './PasswordInput';
import { getBiometricPassword } from '../utils/keychain/biometrics';
import { DEVICE_LOCK_ERRORS, readDeviceLockSecret } from '../utils/keychain/deviceLock';

// "Lock your wallet" (option B): the account's password is the secret behind the phone lock; there
// is nothing to type. The system prompt gives it, and it goes to the same check, never into a field.
const isDeviceLockAccount = account => account?.deviceLock === true;

const PasswordCheck = (props) => {
  const { visible, title, submit, cancel, userName, account, allowBiometry } = props;
  const [password, setPassword] = React.useState({
    text: "",
    usingBiometry: false
  });
  const [freeze, setFreeze] = React.useState(false);
  const [biometryType, setBiometryType] = React.useState(null);

  async function setSupportedBiometry() {
    if (allowBiometry && account.biometry) {
      setBiometryType(await getSupportedBiometryType())
    }
  }

  async function clearPasswordIfAppropriate() {
    if (visible == false) {
      setPassword({
        text: "",
        usingBiometry: false,
      });
    }
  }

  async function submitBiometricIfAble() {
    if (password.usingBiometry) {      
      submit(await validatePassword())
      setPassword({
        text: password.text,
        usingBiometry: false,
      });
    }
  }

  React.useEffect(() => {
    setSupportedBiometry()
  }, [account, allowBiometry]);

  React.useEffect(() => {
    clearPasswordIfAppropriate()
  }, [visible]);

  const validatePassword = async () => {
    setFreeze(true)

    try {
      await checkPinForUser(password.text, userName, false)
      setFreeze(false)
      return {
        password: password.text,
        valid: true
      }
    } catch(e) {
      setFreeze(false)
      return {
        password: password.text,
        valid: false
      }
    }
  }

  React.useEffect(() => {
    submitBiometricIfAble();
  }, [password.text]);

  // A result counts only while this dialog is still open for the same account.
  const openRef = React.useRef({visible, userName});
  openRef.current = {visible, userName};
  const stillOpen = forUser => openRef.current.visible && openRef.current.userName === forUser;

  const tryDeviceLock = async () => {
    const forUser = userName;
    let secret = null;
    try {
      secret = await readDeviceLockSecret("Authenticate to unlock");
    } catch (e) {
      if (e?.code !== DEVICE_LOCK_ERRORS.CANCELLED && stillOpen(forUser)) submit({password: null, valid: false});
      return;
    }
    if (!stillOpen(forUser)) return;
    setFreeze(true);
    try {
      await checkPinForUser(secret, forUser, false);
      setFreeze(false);
      if (stillOpen(forUser)) submit({password: secret, valid: true});
    } catch (e) {
      setFreeze(false);
      if (stillOpen(forUser)) submit({password: null, valid: false});
    }
  };

  const tryBiometricAuth = async () => {
    if (biometryType != null && biometryType.biometry) {
      try {
        setPassword({
          text: await getBiometricPassword(account.accountHash, "Authenticate to unlock"),
          usingBiometry: true
        });
      } catch (e) {
        console.warn(e);
      }
    }
  };

  return (
    <Portal>
      <Dialog dismissable={!freeze} visible={visible} onDismiss={cancel}>
        {/* A phone lock account has no password: the callers' "Enter password" title does not fit. */}
        <Dialog.Title>{isDeviceLockAccount(account) ? "Use your phone lock" : title}</Dialog.Title>
        {isDeviceLockAccount(account) ? null : (
          <Dialog.Content>
            <PasswordInput
              value={password.text}
              onChangeText={(text) => setPassword({ text, usingBiometry: password.usingBiometry })}
            />
          </Dialog.Content>
        )}
        <Dialog.Actions>
          <Button disabled={freeze} onPress={cancel}>
            Cancel
          </Button>
          {isDeviceLockAccount(account) ? (
            <Button disabled={freeze} onPress={() => tryDeviceLock()}>
              Unlock
            </Button>
          ) : null}
          {!isDeviceLockAccount(account) && allowBiometry && biometryType != null && biometryType.biometry && (
            <Button disabled={freeze} onPress={() => tryBiometricAuth()}>
              {biometryType.display_name}
            </Button>
          )}
          {isDeviceLockAccount(account) ? null : (
            <Button disabled={freeze} onPress={async () => submit(await validatePassword())}>
              Done
            </Button>
          )}
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
};

export default PasswordCheck;
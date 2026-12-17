// The hidden testnet switch (7 taps on the Welcome logo, or on the title of the Add profile sheet).
// One confirm sheet, one rule: the wallet then uses testnet or mainnet currencies.
import React from 'react';
import Sheet from '../components/Sheet';

export const TESTNET_TAPS = 7;

export default function TestnetSheet({visible, onClose, onDismiss, testProfile, onConfirm, testID, children}) {
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      onDismiss={onDismiss}
      title={testProfile ? 'Use mainnet?' : 'Use testnet?'}
      body={
        testProfile
          ? 'The profile will use mainnet currencies.'
          : 'The profile will use testnet currencies. Testnet coins have no value.'
      }
      buttons={[
        {
          label: testProfile ? 'Use mainnet' : 'Use testnet',
          variant: 'accent',
          testID,
          onPress: () => {
            onConfirm(!testProfile);
            onClose();
          },
        },
        {label: 'Cancel', onPress: onClose},
      ]}>
      {children}
    </Sheet>
  );
}

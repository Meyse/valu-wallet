// "Nothing to send" (M03): why Send and Convert cannot open now.
import React from 'react';
import PartSheet from './PartSheet';
import {Paragraph} from './ui';

const TEXT = {
  syncing: 'Your private address still syncs. You can send when it is ready.',
  loading: 'Your balances are still loading. Try again in a moment.',
  empty: 'You have no coins you can send or convert now.',
  none: 'You have no coins you can send or convert now.',
};

// reason: transferAvailability. coin: {ticker} of a coin page. onReceive: opens Receive once this sheet is gone.
export default function NothingSheet({visible, onClose, onDismiss, reason, ticker, convert = false, onReceive}) {
  const waits = reason === 'syncing' || reason === 'loading';
  return (
    <PartSheet
      visible={visible}
      onClose={onClose}
      onDismiss={onDismiss}
      title={convert ? 'Nothing to convert' : 'Nothing to send'}
      buttons={waits || !onReceive ? [{label: 'Close', onPress: onClose}] : [{label: 'Receive', onPress: onReceive, testID: 'transfer-nothing-receive'}, {label: 'Close', onPress: onClose}]}
      testID="transfer-nothing">
      <Paragraph>{waits || !ticker ? TEXT[reason] ?? TEXT.none : convert ? `You have no ${ticker} that you can convert now.` : `You have no ${ticker} that you can send now.`}</Paragraph>
    </PartSheet>
  );
}

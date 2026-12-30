// What the private address step says on a page, between the ID and the rows (approved mock-ups 01, 04, 05, 14). step:
// usePrivateStep(). why: the sentence that says what is missing.
import React from 'react';
import {FactsCard, LoadingState, Notice} from '../requests/parts';
import {TxList} from '../money/TxRows';

export default function StepNotices({step, why}) {
  const {phase, error} = step;
  if (phase === 'checking') return <LoadingState testID="private-loading" />;
  if (phase === 'added') return <Notice testID="private-added" text="Private address added." />;
  if (phase === 'waiting') {
    return (
      <>
        <Notice testID="private-waiting" text={step.text} />
        <TxList list={step.tx} testID="private-tx" />
      </>
    );
  }
  const again = {label: 'Try again', onPress: step.retry, testID: 'private-retry'};
  if (phase === 'failed') return <Notice testID="private-failed" text={step.text} action={again} />;
  // The screen looked again and still says that something is missing.
  if (phase === 'nothing') return <Notice testID="private-unclear" text="The private address could not be checked. Try again." action={again} />;
  if (phase === 'refused') return <Notice testID="private-refused" text={step.text} />;
  if (phase !== 'offer' || (!why && !error)) return null;
  return (
    <>
      <Notice testID={error ? 'private-error' : 'private-why'} text={error ? error.text : why} action={error ? again : null} alert={error} />
      {error?.address ? <FactsCard copy testID="private-pay-to" rows={[{label: 'Your address', value: error.address}]} /> : null}
    </>
  );
}

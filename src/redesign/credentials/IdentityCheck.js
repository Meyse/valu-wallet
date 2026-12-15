// Identity check screen (plan E): to start, finish or retry the check (S0, S1, S4) after
// onboarding. Home no longer opens it (Home has its own row and sheet, design A3); the route stays. A thin screen on useIdentityCheck: the native Sumsub screens, the
// session guard, the offline check and the error sheet are there. iOS: a pushed screen with the
// shared glass back button. Android: a full-screen page with the back arrow and the page title.
// The check is free: no purchase, no VerusID step, no old-UI hand-off.
import React, {useCallback, useRef} from 'react';
import {useFocusEffect} from '@react-navigation/native';
import StepScreen from '../components/StepScreen';
import StepIcon from '../components/StepIcons';
import Icon from '../components/Icon';
import Sheet from '../components/Sheet';
import ValuButton from '../components/ValuButton';
import {useIdentityCheck} from './useIdentityCheck';
import {CAN_VERIFY, IDENTITY} from './proofOfPersonhoodStatus';
import {identityRowFor} from './identityRow';

export const PAGE_TITLE = 'Identity check';

const COPY = {
  loading: 'Checking your progress.',
  statusError: 'The wallet could not reach Valu. Check your connection and try again.',
  verified: 'Your identity is verified.',
};

export default function IdentityCheck({navigation}) {
  const check = useIdentityCheck({navigation});

  // Read on open and on each return; a read in flight ends with the focus.
  const loadedOnce = useRef(false);
  useFocusEffect(
    useCallback(() => {
      check.reload({minGap: loadedOnce.current ? 2000 : 0});
      loadedOnce.current = true;
      return check.cancelReads;
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []),
  );

  const back = () => navigation.goBack();
  let title = 'Verify your identity';
  let body;
  let action;
  let icon = null;
  if (!check.status) {
    body = check.loadError ? COPY.statusError : COPY.loading;
    action = check.loadError ? (
      <ValuButton label="Try again" onPress={() => check.reload()} testID="identity-reload" />
    ) : (
      <ValuButton label="Continue" loading testID="identity-loading" />
    );
  } else {
    const {state} = check.status;
    // The same title and text as the Home identity sheet.
    const row = identityRowFor({state, reasonCode: check.status.reasonCode});
    const card = row ? {title: row.title, body: row.sheet.body, button: row.sheet.primary} : {title: 'Identity verified', body: COPY.verified};
    title = card.title;
    body = card.body;
    if (CAN_VERIFY.includes(state)) {
      icon = <StepIcon name="profile" />;
      action = <ValuButton label={card.button?.label ?? 'Verify now'} onPress={check.verify} loading={check.busy} testID="identity-verify" />;
    } else {
      icon = state === IDENTITY.REJECTED ? <Icon name="shieldAlertYellow" /> : <StepIcon name="verify" />;
      action = <ValuButton label="Done" onPress={back} testID="identity-done" />;
    }
  }

  return (
    <>
      <StepScreen onBack={back} pageTitle={PAGE_TITLE} done={[]} next={[]} icon={icon} title={title} body={body} actions={action} />
      <Sheet {...check.sheetProps} icon={<Icon name="shieldAlert" />} />
    </>
  );
}

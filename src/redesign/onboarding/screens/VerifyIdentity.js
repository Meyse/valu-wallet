// Onboarding step "Verify your identity" (identity check with the native Sumsub screens, plan F
// Phase 1). It comes after Creating: the wallet is saved and signed in, so a failed or skipped check
// never loses it. The check is free. "Do it later" and every outcome go on: onboarding never waits
// for the review (plan C.5 option 1); Home shows the state afterwards. "I'm new to Valu" (create
// path) goes on to Customize your profile; recover ends with Create 07 Wallet ready (sheet), then
// Home. States here: S0 ready, S1 not finished, S2/S3 submitted, S4 try
// again, S5 rejected, approved, and the S10 error sheet (useIdentityCheck).
// S0 is the intro (design "A Fan", approved 2026-12-15): the pass-card fan, "Get your HumanPass",
// one sentence, Verify now and Do it later; no step rows. The fan opens once, when the screen has
// ended its transition in (passFanMotion.js). The state is local until the user presses Verify now: no Valu sign-in before
// (sign-in only when needed, state/identityState.js).
import React, {useEffect, useRef, useState} from 'react';
import {BackHandler, StyleSheet, View, useWindowDimensions} from 'react-native';
import StepScreen from '../../components/StepScreen';
import Icon from '../../components/Icon';
import Sheet from '../../components/Sheet';
import ValuButton, {TextLink} from '../../components/ValuButton';
import {setHoldOnboarding} from '../../state/redesignState';
import {useOnboarding} from '../OnboardingContext';
import {ROUTES, nextRoute} from '../../logic/steps';
import {useIdentityCheck} from '../../credentials/useIdentityCheck';
import {IDENTITY, reasonText} from '../../credentials/proofOfPersonhoodStatus';
import {identityRowFor} from '../../credentials/identityRow';
import PassFan from '../../credentials/PassFan';
import {introFanWidth} from '../../components/shortScreen';
import {usePassFanMotion} from '../../credentials/passFanMotion';
import {useSelector} from 'react-redux';
import {Text} from '../../components/Text';
import {colors, type} from '../../theme/tokens';
import ValuIdHex from '../../credentials/ValuIdHex';
import {VALU_ID_ROW} from '../../credentials/valuIdRow';
import {breakableId} from '../../credentials/breakableId';
import {useProfileLook} from '../../state/profileLook';
import {readySheetValuId, useValuIdSearchState} from '../../state/valuIdSearch';

// Plain fixed texts (C.4). Never a server or SDK text.
export const VERIFY_COPY = {
  title: 'Get your HumanPass',
  ready: 'Check your ID once. Then prove you are a real person without showing it. It is free.',
  started: 'You did not finish the check. You can go on and finish it later.',
  inReview: 'We are checking your ID. This takes a few minutes. You can go on.',
  retry: 'Check your ID again.',
  rejected: 'We could not verify your identity. You can go on and use your profile.',
  verified: 'Your identity is verified.',
};

// What the step shows for a state: title, body, primary button label and whether it opens the
// check. After S0 the title is the state title of the Home row (identityRow.js).
const viewOf = (state, reasonCode) => {
  const title = identityRowFor({state, reasonCode})?.title ?? 'Identity verified';
  return {title: state && state !== IDENTITY.NOT_STARTED ? title : VERIFY_COPY.title, ...bodyOf(state, reasonCode)};
};
const bodyOf = (state, reasonCode) => {
  switch (state) {
    case IDENTITY.STARTED:
      return {body: VERIFY_COPY.started, button: 'Continue check', check: true};
    case IDENTITY.IN_REVIEW:
    case IDENTITY.ON_HOLD:
      return {body: VERIFY_COPY.inReview, button: 'Continue', check: false};
    case IDENTITY.RETRY:
      return {body: `${VERIFY_COPY.retry} ${reasonText(reasonCode)}`, button: 'Try again', check: true};
    case IDENTITY.REJECTED:
      return {body: VERIFY_COPY.rejected, button: 'Continue', check: false};
    case IDENTITY.APPROVED:
    case IDENTITY.PROOF_READY:
    case IDENTITY.DONE:
      return {body: VERIFY_COPY.verified, button: 'Continue', check: false};
    default:
      return {body: VERIFY_COPY.ready, button: 'Verify now', check: true};
  }
};

export default function VerifyIdentity({navigation}) {
  const ob = useOnboarding();
  // Set by "Do it later" and Continue: a token that arrives after that does not open the SDK.
  const went = useRef(false);
  const check = useIdentityCheck({navigation, canLaunch: () => !went.current});
  const [ready, setReady] = useState(false);
  const leaving = useRef(false);
  // The Valu ID of a restored or recovered profile (state/valuIdSearch.js, started at Creating): the
  // ready sheet shows it only when the search has already found exactly one when the sheet opens.
  // The sheet never waits for the search.
  const accountHash = useSelector(state => state.authentication.activeAccount?.accountHash ?? null);
  const valuSearch = useValuIdSearchState(accountHash);
  const look = useProfileLook(accountHash);
  const [readyId, setReadyId] = useState(null);
  // The intro size (300), smaller on a narrow phone (the step column) and on a short one, where the
  // title and the text must still show above the pinned buttons (QA 2, 360 x 640; shortScreen.js).
  const {width: screenW, height: screenH, fontScale} = useWindowDimensions();
  const fanWidth = introFanWidth({width: screenW, height: screenH, fontScale});
  const motion = usePassFanMotion({width: fanWidth, navigation});

  // No way back: the wallet is made (as on Creating). The step ends with the ready sheet.
  useEffect(
    () =>
      navigation.addListener('beforeRemove', e => {
        if (!leaving.current) e.preventDefault();
      }),
    [navigation],
  );

  // Android back: this step is the first route of the stack now (the earlier steps hold secrets and
  // are gone). Back would leave the app in the middle of onboarding; it does nothing here, as on
  // Creating's "no way back". The buttons go on.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, []);

  // The first read: local for a profile that never pressed Verify now (no Valu request), so the
  // intro shows at once. Verify waits for it (Do it later does not). A failed read keeps S0.
  useEffect(() => {
    check.reload();
    return check.cancelReads;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // "Do it later" and every outcome: the wallet is ready. Create path: Customize your profile next;
  // recover: onboarding ends. The check result does not block it.
  const after = nextRoute(ob.path, ROUTES.verifyIdentity);
  const finish = () => {
    went.current = true;
    if (after) {
      leaving.current = true;
      navigation.replace(after);
      return;
    }
    setReadyId(readySheetValuId(valuSearch, look?.valuId));
    setReady(true);
  };
  const goToWallet = () => {
    leaving.current = true;
    setReady(false);
    ob.reset();
    setHoldOnboarding(false);
  };

  const view = viewOf(check.state, check.status?.reasonCode);
  const icon = (
    <PassFan state={check.state ?? IDENTITY.NOT_STARTED} loadError={false} size="intro" width={fanWidth} testID="verify-art" {...motion} />
  );

  return (
    <>
      <StepScreen
        icon={<View style={styles.art}>{icon}</View>}
        title={view.title}
        body={view.body}
        pinActions
        compact
        actions={
          view.check ? (
            <>
              <ValuButton
                label={view.button}
                onPress={check.verify}
                loading={check.busy || !check.settled}
                testID="verify-now"
              />
              <TextLink label="Do it later" onPress={finish} testID="verify-later" />
            </>
          ) : (
            <ValuButton label={view.button} onPress={finish} testID="verify-continue" />
          )
        }
      />
      <Sheet {...check.sheetProps} icon={<Icon name="shieldAlert" />} />
      <Sheet
        visible={ready}
        onClose={goToWallet}
        icon={<Icon name="key" />}
        title="Your profile is ready"
        body="You can now receive and send funds."
        testID="ready-sheet"
        buttons={[{label: 'Go to Home', variant: 'accent', onPress: goToWallet, testID: 'ready-go'}]}>
        {readyId ? (
          <View style={styles.idLine} accessible accessibilityLabel={`Your Valu ID, ${readyId}`} testID="ready-valu-id">
            <ValuIdHex state={VALU_ID_ROW.READY} size="tile" />
            <View style={styles.idTexts}>
              <Text style={[type.bodySmall, styles.idLabel]}>Your Valu ID</Text>
              <Text style={[type.label, styles.idText]}>{breakableId(readyId)}</Text>
            </View>
          </View>
        ) : null}
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  // The fan sits centred above the left-aligned title (design "A Fan").
  art: {alignSelf: 'center', marginBottom: 8},
  // The found Valu ID on the ready sheet: the hexagon tile, "Your Valu ID" and the ID.
  idLine: {flexDirection: 'row', alignItems: 'center', gap: 12, alignSelf: 'stretch'},
  idTexts: {flex: 1, gap: 2},
  idLabel: {color: colors.textSecondary},
  idText: {color: colors.text},
});

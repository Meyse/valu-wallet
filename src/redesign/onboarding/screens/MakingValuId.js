// "Making your Valu ID" (Max, 2026-12-18, idea A): the calm page between the name screen and the
// "Get your HumanPass" sheet. The Home identity check row of a profile with no Valu ID leads to the
// name screen (CreateValuId.js, then: 'identityCheck'); Continue there starts the claim and
// replaces itself with this page (the name cannot be changed now, so Back never returns to it). Home
// stack route MAKING_VALU_ID_ROUTE, param fqn: the full ID the user chose.
// A full-screen page in the form of the name screen (DenseScreen: top bar, scrolling content, the
// bottom action area), centred: the hexagon of the Valu ID in its "being made" look, the title, the
// ID, the moving bar of the Valu ID sheet, one line. Buttons: the white "Next: identity check" (back to
// Home, then the tall "Get your HumanPass" sheet rises over it) and the text button "Back to Home".
// The top bar's Back and the system Back go to Home too (no sheet). The page follows the ID record
// while it is open: ready (testnet can be fast): "Your Valu ID is ready", no bar, the ready hexagon;
// not made: the words of the Valu ID sheet for it. The buttons stay in every state. Words:
// credentials/valuIdRow.js (valuIdMakingPage), the same as the Home row and the Valu ID sheet.
import React, {useEffect, useRef, useState} from 'react';
import {AccessibilityInfo, Keyboard, Platform, View, findNodeHandle} from 'react-native';
import {useSelector} from 'react-redux';
import {Text} from '../../components/Text';
import ValuButton, {TextLink} from '../../components/ValuButton';
import MovingBar from '../../components/MovingBar';
import {useReduceMotion} from '../../components/stackMotion';
import {DenseScreen, TopBar, useFocusOnArrival} from '../../components/Layout';
import ValuIdHex from '../../credentials/ValuIdHex';
import {breakableId} from '../../credentials/breakableId';
import {IDENTITY_INTRO_SHEET} from '../../credentials/identityRow';
import {VALU_ID_MAKING_PAGE, valuIdMakingPage} from '../../credentials/valuIdRow';
import {useProfileLook} from '../../state/profileLook';
import {useValuIdRecheck} from '../../state/valuIdClaim';
import {type} from '../../theme/tokens';
import {themedStyles} from '../../theme/theme';

const IS_IOS = Platform.OS === 'ios';

// No single word alone on the last line: a no-break space joins the last two words. Render only on
// this page; the shared string (the Valu ID sheet uses it) and the screen reader text stay as they are.
const noOrphan = line => line.replace(/ (\S+)$/, '\u00A0$1');

export default function MakingValuId({navigation, route}) {
  const styles = useStyles();
  const fqn = route?.params?.fqn ?? '';
  // Home loses the focus to this page, so the page runs the chain check of the pending ID (as the
  // Valu ID sheet does).
  useValuIdRecheck();
  const accountHash = useSelector(state => state.authentication.activeAccount?.accountHash);
  const look = useProfileLook(accountHash);
  // Making turns into Taking longer after 10 minutes.
  const [now, setNow] = useState(() => Date.now());
  const page = valuIdMakingPage(look, fqn, now);
  const making = page.phase === 'making';
  useEffect(() => {
    if (!making) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, [making]);
  const reduceMotion = useReduceMotion();

  // A new state while the page is open is said once (iOS; Android reads the live region).
  const said = useRef(page.phase);
  useEffect(() => {
    if (said.current === page.phase) return;
    said.current = page.phase;
    if (IS_IOS) AccessibilityInfo.announceForAccessibility?.(`${page.title}. ${page.detail}`);
  }, [page]);

  // The title is the screen reader's first stop once the page has arrived.
  const title = useRef(null);
  useFocusOnArrival(() => {
    const tag = title.current ? findNodeHandle(title.current) : null;
    if (tag) AccessibilityInfo.setAccessibilityFocus?.(tag);
  });

  // Back to Home and the sheet rise: one tap only (a second tap while it leaves must not go back
  // past Home). The sheet is a screen of the sheet stack around the Home stack (HomeShell.js): the
  // page leaves the Home stack, then the sheet stack raises the sheet over Home.
  const leaving = useRef(false);
  const toHome = openSheet => {
    if (leaving.current) return;
    leaving.current = true;
    const sheets = navigation.getParent?.();
    Keyboard.dismiss();
    navigation.goBack();
    if (openSheet) (sheets ?? navigation).navigate(IDENTITY_INTRO_SHEET);
  };

  return (
    <DenseScreen
      topBar={<TopBar onBack={() => toHome(false)} />}
      footer={
        <View style={styles.footer}>
          <ValuButton label={VALU_ID_MAKING_PAGE.next} onPress={() => toHome(true)} testID="making-next" />
          <TextLink label={VALU_ID_MAKING_PAGE.home} onPress={() => toHome(false)} testID="making-home" />
        </View>
      }>
      <View style={styles.content}>
        <ValuIdHex state={page.hex} size="sheet" reveal={page.phase === 'ready' && !reduceMotion} testID="making-hex" />
        {/* One live region: Android reads the change from making to ready. */}
        <View style={styles.text} accessibilityLiveRegion="polite">
          <Text ref={title} style={[type.titleSmall, styles.title]} accessibilityRole="header" testID="making-title">
            {page.title}
          </Text>
          {fqn ? (
            // The full ID, the main fact of the page: type.label (16, one step under the title),
            // primary colour. One screen reader element with the plain ID (the break points show
            // nothing).
            <Text style={[type.label, styles.id]} accessibilityLabel={fqn} testID="making-id">
              {breakableId(fqn)}
            </Text>
          ) : null}
        </View>
        {making ? (
          <View style={styles.bar}>
            <MovingBar testID="making-bar" />
          </View>
        ) : null}
        <Text style={[type.bodySmall, styles.muted]} accessibilityLiveRegion="polite" testID="making-detail">
          {noOrphan(page.detail)}
        </Text>
      </View>
    </DenseScreen>
  );
}

const useStyles = themedStyles(colors => ({
  content: {alignItems: 'center', gap: 24, paddingTop: 24},
  text: {alignItems: 'center', gap: 8, alignSelf: 'stretch'},
  bar: {alignSelf: 'stretch'},
  title: {color: colors.text, textAlign: 'center'},
  id: {color: colors.text, textAlign: 'center'},
  muted: {color: colors.textSecondary, textAlign: 'center'},
  footer: {gap: 6},
}));

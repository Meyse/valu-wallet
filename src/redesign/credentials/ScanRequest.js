// Scan QR from Home (Figma "Scan QR" 2078:28871): the onboarding scanner (R03d) with the Home
// task. A verus:// request goes to the deeplink parser (sagas/deeplink.js), the same path as an
// opened deeplink; the parsed request then opens its sheet (state/useDeeplinkForward.js).
// Paste takes a copied request the same way. A payment request or a plain address opens Send (transfer/).
// Anything else says why it cannot be used.
import React, {useEffect, useRef, useState} from 'react';
import {Clipboard, Platform, StyleSheet, View, useWindowDimensions} from 'react-native';
import {Text} from '../components/Text';
import {useIsFocused} from '@react-navigation/native';
import {useDispatch, useStore} from 'react-redux';
import {CameraScope, SafeCamera} from '../components/safeCamera';
import Svg, {Path} from 'react-native-svg';
import {BackButton, BACK_SIZE, useTopBarTop} from '../components/Layout';
import {NATIVE_SHEET, NATIVE_SHEET_TOP} from '../components/nativeSheet';
import ValuButton from '../components/ValuButton';
import {type} from '../theme/tokens';
import {SheetColors, themedStyles, useColors} from '../theme/theme';
import {setDeeplinkUrl} from '../../actions/actionCreators';
import {classifyScan} from './credentialRequests';
import Sheet from '../components/Sheet';
import {useAfterDismiss} from '../components/useAfterDismiss';
import {addScannedCoin, readPayment} from '../transfer/scanPayment';
import {openTransfer} from '../transfer/openTransfer';

const WINDOW = 218;
const TITLE_LEFT = Platform.OS === 'android';

function Corner({style, rotate}) {
  const styles = useStyles();
  return (
    <Svg width={18} height={18} style={[styles.corner, style, {transform: [{rotate}]}]}>
      <Path d="M1.5 18V5.5A4 4 0 0 1 5.5 1.5H18" stroke="#FFFFFF" strokeWidth={3} fill="none" />
    </Svg>
  );
}

// Asks for the camera once per visit while it is not allowed. requestPermission never rejects.
function AskPermission({focused, hasPermission, requestPermission}) {
  useEffect(() => {
    if (focused && !hasPermission) requestPermission();
  }, [focused, hasPermission, requestPermission]);
  return null;
}

export default function ScanRequest({navigation}) {
  const colors = useColors();
  const styles = useStyles();
  const focused = useIsFocused();
  // iOS: a system sheet with its own grabber, below the status bar (components/nativeSheet.js).
  // Android: a full-screen page; the title sits next to the close mark, on the left (Material 3).
  const barTop = useTopBarTop();
  const top = NATIVE_SHEET ? NATIVE_SHEET_TOP : barTop;
  const dispatch = useDispatch();
  const store = useStore();
  // What a code cannot do: {title, message, addCoinId}. adding: 'busy' or 'failed'.
  const [problem, setProblem] = useState(null);
  const [adding, setAdding] = useState(null);
  const next = useAfterDismiss();
  const {width, height} = useWindowDimensions();
  const [error, setError] = useState(null);
  const handled = useRef(false);
  // One number per visit: leaving the screen (Close, Back, the swipe down of the iOS sheet, blur,
  // unmount) changes it, so a paste that resolves later does nothing.
  const visit = useRef(0);
  useEffect(() => {
    visit.current += 1;
    return () => {
      visit.current += 1;
    };
  }, [focused]);
  useEffect(
    () =>
      navigation.addListener?.('beforeRemove', () => {
        visit.current += 1;
      }),
    [navigation],
  );

  const scan = {
    codeTypes: ['qr'],
    onCodeScanned: codes => {
      if (handled.current) return;
      if (codes?.length > 1) {
        setError('More than one QR code is in view. Show one code only.');
        return;
      }
      const value = codes?.[0]?.value;
      if (value) take(value);
    },
  };

  useEffect(() => {
    if (focused) {
      handled.current = false;
      setError(null);
    }
  }, [focused]);

  // One request per visit: a paste that resolves after a scan closed the screen does nothing.
  const take = text => {
    if (handled.current) return;
    const found = classifyScan(text);
    if (found.kind === 'tooLong') {
      setError('This text is too long to be a Verus request.');
      return;
    }
    if (found.kind !== 'deeplink') {
      handled.current = true;
      const payment = readPayment(text, store.getState());
      // The same place in the stack: closing Send goes back to where the scan started.
      if (payment.entry) openTransfer(navigation, payment.entry, {replace: true});
      else setProblem(payment);
      return;
    }
    handled.current = true;
    navigation.goBack();
    dispatch(setDeeplinkUrl(found.value));
  };

  const paste = async () => {
    const mine = visit.current;
    let text = '';
    try {
      text = await Clipboard.getString();
    } catch (e) {
      text = '';
    }
    if (visit.current !== mine) return;
    if (text.trim()) take(text);
    else setError('The clipboard is empty.');
  };
  const scanAgain = () => {
    setProblem(null);
    setAdding(null);
    handled.current = false;
  };
  const add = async () => {
    const mine = visit.current;
    const {raw, addCoinId} = problem;
    setAdding('busy');
    const added = await addScannedCoin(addCoinId, store);
    if (visit.current !== mine) return;
    if (!added) {
      setAdding('failed');
      return;
    }
    setAdding(null);
    setProblem(null);
    next.after('problem', () => {
      handled.current = false;
      take(raw);
    });
  };
  const leave = () => {
    visit.current += 1;
    navigation.goBack();
  };

  const left = (width - WINDOW) / 2;
  // The frame stays below the top band (on a small screen the band is a larger part of the height).
  const [bandHeight, setBandHeight] = useState(0);
  const winTop = Math.max(Math.round(height * (328 / 874)), bandHeight + 32);
  const hintOf = (device, hasPermission) => error ?? (!device ? 'No camera found on this device.' : !hasPermission ? 'Allow the camera to scan a QR code.' : 'Hold the QR code inside the frame.');

  return (
    <CameraScope position="back" scan={scan}>
      {({device, hasPermission, requestPermission, scanner, fail}) => (
    <View style={styles.root} testID="scan-request">
      <AskPermission focused={focused} hasPermission={hasPermission} requestPermission={requestPermission} />
      {device && focused && hasPermission ? (
        <SafeCamera
          onFail={fail}
          style={StyleSheet.absoluteFill}
          device={device}
          isActive={focused}
          codeScanner={scanner}
        />
      ) : null}
      <Svg width={width} height={height} style={StyleSheet.absoluteFill} pointerEvents="none">
        <Path
          fillRule="evenodd"
          fill="#000000"
          opacity={0.5}
          d={`M0 0H${width}V${height}H0Z M${left} ${winTop}V${winTop + WINDOW}H${left + WINDOW}V${winTop}Z`}
        />
      </Svg>
      <Corner style={{left, top: winTop}} rotate="0deg" />
      <Corner style={{left: left + WINDOW - 18, top: winTop}} rotate="90deg" />
      <Corner style={{left: left + WINDOW - 18, top: winTop + WINDOW - 18}} rotate="180deg" />
      <Corner style={{left, top: winTop + WINDOW - 18}} rotate="270deg" />
      <View style={styles.paste}>
        <ValuButton label="Paste a request" variant="subtle" onPress={paste} testID="scan-request-paste" />
      </View>
      {/* Figma "Scan QR code": a dark band on top with the close mark, the title and the hint. */}
      <View style={[styles.band, {paddingTop: top}]} onLayout={e => setBandHeight(Math.round(e.nativeEvent.layout.height))}>
        <View style={styles.bandRow}>
          {/* Light set: the band is white, so the Android close circle takes the grey of a sheet. */}
          <SheetColors>
            <BackButton onPress={leave} icon="close" label="Close" testID="scan-request-close" systemSheet={NATIVE_SHEET} />
          </SheetColors>
          <Text style={[type.label, styles.title, TITLE_LEFT && styles.titleLeft]} accessibilityRole="header" numberOfLines={1}>
            Scan QR code
          </Text>
          {TITLE_LEFT ? null : <View style={styles.bandSide} />}
        </View>
        <Text
          style={[type.body, styles.hint, TITLE_LEFT && styles.hintLeft, error && {color: colors.error}]}
          accessibilityLiveRegion="polite"
          testID="scan-request-hint">
          {hintOf(device, hasPermission)}
        </Text>
      </View>
      <ProblemSheet problem={problem} adding={adding} onAdd={add} onClose={() => adding !== 'busy' && scanAgain()} onDismiss={() => next.dismissed('problem')} />
    </View>
      )}
    </CameraScope>
  );
}

// The words stay while the sheet slides away.
function ProblemSheet({problem, adding, onAdd, onClose, onDismiss}) {
  const colors = useColors('sheet');
  const kept = useRef(problem);
  if (problem) kept.current = problem;
  const {title = '', message = '', addCoinId, action} = kept.current ?? {};
  return (
    <Sheet
      visible={problem != null}
      onClose={onClose}
      onDismiss={onDismiss}
      // While a coin is added the sheet stays: a failure shows on it.
      swipe={adding !== 'busy'}
      holdsAction={Boolean(addCoinId)}
      title={title}
      body={message}
      buttons={
        addCoinId
          ? [
              {label: action, variant: 'accent', onPress: onAdd, loading: adding === 'busy', testID: 'scan-add-coin'},
              {label: 'Not now', onPress: onClose, disabled: adding === 'busy', testID: 'scan-not-now'},
            ]
          : [{label: 'Scan again', onPress: onClose, testID: 'scan-again'}]
      }
      testID="scan-problem">
      {adding === 'failed' ? (
        <Text style={[type.body, {color: colors.error}]} accessibilityRole="alert" accessibilityLiveRegion="polite">
          The coin could not be added. Check your connection and try again.
        </Text>
      ) : null}
    </Sheet>
  );
}

const useStyles = themedStyles(colors => ({
  root: {flex: 1, backgroundColor: colors.cameraBackdrop},
  corner: {position: 'absolute'},
  band: {position: 'absolute', left: 0, right: 0, top: 0, paddingHorizontal: 20, paddingBottom: 24, gap: 16, backgroundColor: colors.surfaceCard},
  // Android: the close circle, the title row and the hint share the left edge (the band's 20).
  bandRow: {flexDirection: 'row', alignItems: 'center', gap: 8, ...(TITLE_LEFT ? {minHeight: BACK_SIZE} : null)},
  bandSide: {width: BACK_SIZE},
  title: {flex: 1, textAlign: 'center', color: colors.text},
  titleLeft: {...type.titlePage, textAlign: 'left', marginLeft: 8},
  hintLeft: {textAlign: 'left', paddingHorizontal: 0},
  hint: {textAlign: 'center', color: colors.textSecondary, paddingHorizontal: 40},
  paste: {position: 'absolute', left: 40, right: 40, bottom: 56},
}));

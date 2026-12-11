// Scan QR from Home (Figma "Scan QR" 2078:28871): the onboarding scanner (R03d) with the Home
// task. A verus:// request goes to the deeplink parser (sagas/deeplink.js), the same path as an
// opened deeplink; the parsed request then opens its sheet (state/useDeeplinkForward.js).
// Paste takes a copied request the same way. Anything else gives one plain line.
import React, {useEffect, useRef, useState} from 'react';
import {Clipboard, Platform, StyleSheet, Text, View, useWindowDimensions} from 'react-native';
import {useIsFocused} from '@react-navigation/native';
import {useDispatch} from 'react-redux';
import {Camera, useCameraDevice, useCameraPermission, useCodeScanner} from 'react-native-vision-camera';
import Svg, {Path} from 'react-native-svg';
import {BackButton, BACK_SIZE, useTopBarTop} from '../components/Layout';
import {NATIVE_SHEET, NATIVE_SHEET_TOP} from '../components/nativeSheet';
import ValuButton from '../components/ValuButton';
import {colors, type} from '../theme/tokens';
import {setDeeplinkUrl} from '../../actions/actionCreators';
import {classifyScan} from './credentialRequests';

const WINDOW = 218;
const TITLE_LEFT = Platform.OS === 'android';
const UNKNOWN = 'This QR code has no Verus request.';

function Corner({style, rotate}) {
  return (
    <Svg width={18} height={18} style={[styles.corner, style, {transform: [{rotate}]}]}>
      <Path d="M1.5 18V5.5A4 4 0 0 1 5.5 1.5H18" stroke="#FFFFFF" strokeWidth={3} fill="none" />
    </Svg>
  );
}

export default function ScanRequest({navigation}) {
  const focused = useIsFocused();
  const device = useCameraDevice('back');
  const {hasPermission, requestPermission} = useCameraPermission();
  // iOS: a system sheet with its own grabber, below the status bar (components/nativeSheet.js).
  // Android: a full-screen page; the title sits next to the close mark, on the left (Material 3).
  const barTop = useTopBarTop();
  const top = NATIVE_SHEET ? NATIVE_SHEET_TOP : barTop;
  const dispatch = useDispatch();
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

  useEffect(() => {
    if (focused) {
      handled.current = false;
      setError(null);
      if (!hasPermission) requestPermission();
    }
  }, [focused, hasPermission, requestPermission]);

  // One request per visit: a paste that resolves after a scan closed the screen does nothing.
  const take = (text, unknownMessage) => {
    if (handled.current) return;
    const found = classifyScan(text);
    if (found.kind === 'tooLong') {
      setError('This text is too long to be a Verus request.');
      return;
    }
    if (found.kind !== 'deeplink') {
      setError(unknownMessage);
      return;
    }
    handled.current = true;
    navigation.goBack();
    dispatch(setDeeplinkUrl(found.value));
  };

  const scanner = useCodeScanner({
    codeTypes: ['qr'],
    onCodeScanned: codes => {
      if (handled.current) return;
      if (codes?.length > 1) {
        setError('More than one QR code is in view. Show one code only.');
        return;
      }
      const value = codes?.[0]?.value;
      if (value) take(value, UNKNOWN);
    },
  });

  const paste = async () => {
    const mine = visit.current;
    let text = '';
    try {
      text = await Clipboard.getString();
    } catch (e) {
      text = '';
    }
    if (visit.current !== mine) return;
    take(text, 'The copied text has no Verus request.');
  };
  const leave = () => {
    visit.current += 1;
    navigation.goBack();
  };

  const left = (width - WINDOW) / 2;
  // The frame stays below the top band (on a small screen the band is a larger part of the height).
  const [bandHeight, setBandHeight] = useState(0);
  const winTop = Math.max(Math.round(height * (328 / 874)), bandHeight + 32);
  const hint = error ?? (!device ? 'No camera found on this device.' : !hasPermission ? 'Allow the camera to scan a QR code.' : 'Hold the QR code inside the frame.');

  return (
    <View style={styles.root} testID="scan-request">
      {device && focused && hasPermission ? (
        <Camera style={StyleSheet.absoluteFill} device={device} isActive={focused} codeScanner={scanner} />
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
          <BackButton onPress={leave} icon="close" label="Close" testID="scan-request-close" ownGlass />
          <Text style={[type.label, styles.title, TITLE_LEFT && styles.titleLeft]} accessibilityRole="header" numberOfLines={1}>
            Scan QR code
          </Text>
          {TITLE_LEFT ? null : <View style={styles.bandSide} />}
        </View>
        <Text
          style={[type.body, styles.hint, TITLE_LEFT && styles.hintLeft, error && {color: colors.error}]}
          accessibilityLiveRegion="polite"
          testID="scan-request-hint">
          {hint}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: colors.surfaceRaised},
  corner: {position: 'absolute'},
  band: {position: 'absolute', left: 0, right: 0, top: 0, paddingHorizontal: 20, paddingBottom: 24, gap: 16, backgroundColor: colors.surfaceCard},
  bandRow: {flexDirection: 'row', alignItems: 'center', gap: 8},
  bandSide: {width: BACK_SIZE},
  title: {flex: 1, textAlign: 'center', color: colors.text},
  titleLeft: {textAlign: 'left', fontSize: 22, lineHeight: 28, marginLeft: 8},
  hintLeft: {textAlign: 'left', paddingHorizontal: 4},
  hint: {textAlign: 'center', color: colors.textSecondary, paddingHorizontal: 40},
  paste: {position: 'absolute', left: 40, right: 40, bottom: 56},
});

// R03d Scan QR code: camera view, dim overlay with a 218 x 218 window, corner marks, close mark
// and one hint line. A valid phrase or key goes on to the password step.
import React, {useEffect, useRef, useState} from 'react';
import {Platform, StatusBar, StyleSheet, View, useWindowDimensions} from 'react-native';
import {Text} from '../../components/Text';
import {useIsFocused} from '@react-navigation/native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {CameraScope, SafeCamera} from '../../components/safeCamera';
import Svg, {Path} from 'react-native-svg';
import {BACK_LEFT_ANDROID, BackButton, FadeView, useTopBarTop} from '../../components/Layout';
import {classifyScannedText} from '../../logic/importValidation';
import {ROUTES} from '../../logic/steps';
import {radius, type} from '../../theme/tokens';
import {themedStyles, useColors} from '../../theme/theme';
import {useOnboarding} from '../OnboardingContext';
import {useAfterImport} from '../import/afterImport';

const WINDOW = 218;

function Corner({style, rotate}) {
  const styles = useStyles();
  return (
    <Svg width={18} height={18} style={[styles.corner, style, {transform: [{rotate}]}]}>
      <Path d="M1.5 18V5.5A4 4 0 0 1 5.5 1.5H18" stroke="#FFFFFF" strokeWidth={3} fill="none" />
    </Svg>
  );
}

const IS_ANDROID = Platform.OS === 'android';

export default function ScanQr({navigation}) {
  const colors = useColors();
  const styles = useStyles();
  const ob = useOnboarding();
  const afterImport = useAfterImport(ob, navigation);
  const focused = useIsFocused();
  const top = useTopBarTop();
  const {width, height} = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [hintHeight, setHintHeight] = useState(0);
  const [error, setError] = useState(null);
  const handled = useRef(false);
  // Back from the password step returns here: scan again.
  useEffect(() => {
    if (focused) {
      handled.current = false;
      setError(null);
    }
  }, [focused]);

  const scan = {
    codeTypes: ['qr'],
    onCodeScanned: codes => {
      if (handled.current) return;
      // Only one code at a time: with two codes in view, the wallet read could be the wrong one.
      if (codes?.length > 1) {
        setError('More than one QR code is in view. Show one code only.');
        return;
      }
      const value = codes?.[0]?.value;
      if (!value) return;
      const found = classifyScannedText(value);
      if (found.kind === 'invalid') {
        setError('This QR code has no recovery phrase or key.');
        return;
      }
      handled.current = true;
      // The same rule as the typed way: a 24-word phrase also gives the shielded (Z) seed.
      ob.setRecoverySecret(found.secret);
      afterImport(ROUTES.scanQr, step => navigation.navigate(step));
    },
  };

  // Window position: centred, as in Paper (x 92, y 328 on 402 x 874).
  const left = (width - WINDOW) / 2;
  // The hint sits 54 under the window. Large text (200 %) on a short phone makes it taller: it moves up
  // to 16 under the window so that it ends above the gesture bar (bottom inset + 16) and shows whole
  // (accessibility rule 6). When that is still too low, the window moves up too, but never under the
  // close button. At the default size both stay at the design's place.
  const hintEnd = height - insets.bottom - 16;
  const winTop = Math.max(top + 64, Math.min(Math.round(height * (328 / 874)), hintEnd - hintHeight - 16 - WINDOW));
  const hintTop = Math.max(winTop + WINDOW + 16, Math.min(winTop + WINDOW + 54, hintEnd - hintHeight));

  return (
    <CameraScope position="back" scan={scan}>
      {({device, scanner, fail}) => (
    <View style={styles.flex} testID="scan-qr">
      {/* The camera under a dark scrim, in both sets: light status bar icons. */}
      {focused ? <StatusBar barStyle="light-content" /> : null}
      <FadeView style={styles.root}>
      {device && focused ? (
        <SafeCamera style={StyleSheet.absoluteFill} device={device} isActive={focused} codeScanner={scanner} onFail={fail} />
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
      <Text
        style={[type.bodyLarge, styles.hint, {top: hintTop}, error && {color: colors.error}]}
        onLayout={e => setHintHeight(Math.ceil(e.nativeEvent.layout.height))}
        accessibilityLiveRegion="polite">
        {error ?? (device ? 'Hold the QR code inside the frame.' : 'No camera found on this device.')}
      </Text>
      </FadeView>
      <View style={[styles.close, IS_ANDROID ? styles.closeAndroid(top) : {top}]}>
        <BackButton onPress={() => navigation.goBack()} icon="close" label="Close" testID="scan-close" />
      </View>
    </View>
      )}
    </CameraScope>
  );
}

const useStyles = themedStyles(colors => ({
  flex: {flex: 1},
  root: {...StyleSheet.absoluteFill, backgroundColor: colors.cameraBackdrop},
  corner: {position: 'absolute'},
  // The hint and the errors sit on an opaque backing: over live camera video a scrim alone cannot
  // keep 4.5:1 (a white frame gave 3.3:1 for the hint, 1.4:1 for an error; accessibility rule 1).
  hint: {
    position: 'absolute',
    left: 36,
    right: 36,
    textAlign: 'center',
    color: colors.textSecondary,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    overflow: 'hidden',
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  close: {position: 'absolute', left: 20},
  // Android: a 48 dp high centred row at the top of every top row; the circle's left edge is BACK_LEFT_ANDROID.
  closeAndroid: top => ({top, left: BACK_LEFT_ANDROID, height: 48, justifyContent: 'center'}),
}));

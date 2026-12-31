// Scan a QR code for the field "To" or for a saved address: a page of the sheet, with a light and plain words
// for a phone without a camera or without the permission (mockups S06, S07).
import React, {useEffect, useRef, useState} from 'react';
import {Linking, StyleSheet, View} from 'react-native';
import {useIsFocused} from '@react-navigation/native';
import {useStore} from 'react-redux';
import {Text} from '../components/Text';
import ValuButton from '../components/ValuButton';
import {CameraScope, cameraPermissionStatus, SafeCamera} from '../components/safeCamera';
import {type} from '../theme/tokens';
import {themedStyles} from '../theme/theme';
import TransferPage from './TransferPage';
import {Chip, Message} from './ui';
import LineIcon from './icons';

// take(raw, state): {text} closes the page, {problem} stays on it (engine recipientFromCode).
export default function ScanAddress({navigation, take, onText}) {
  const styles = useStyles();
  const store = useStore();
  const focused = useIsFocused();
  const [light, setLight] = useState(false);
  const [problem, setProblem] = useState(null);
  const done = useRef(false);
  const scan = {
    codeTypes: ['qr'],
    onCodeScanned: codes => {
      const value = codes?.[0]?.value;
      if (!value || done.current) return;
      if (codes.length > 1) {
        setProblem('More than one QR code is in view. Show one code only.');
        return;
      }
      const found = take(value, store.getState());
      if (found.problem) {
        setProblem(found.problem.message);
        return;
      }
      done.current = true;
      onText(found.text);
      navigation.goBack();
    },
  };
  return (
    <TransferPage title="Scan address" testID="transfer-scan">
      <CameraScope position="back" scan={scan}>
        {({device, hasPermission, requestPermission, scanner, fail}) =>
          !device ? (
            <Off title="No camera found" body="Paste or type the address instead." action="Enter address" onPress={() => navigation.goBack()} />
          ) : !hasPermission ? (
            <Permission requestPermission={requestPermission} />
          ) : (
            <View style={styles.page}>
              <View style={styles.camera}>
                {focused ? <SafeCamera onFail={fail} style={StyleSheet.absoluteFill} device={device} isActive={focused} codeScanner={scanner} torch={light && device.hasTorch ? 'on' : 'off'} /> : null}
              </View>
              {problem ? <Message testID="transfer-scan-problem">{problem}</Message> : <Text style={[type.body, styles.hint]}>Hold the QR code inside the frame.</Text>}
              {device.hasTorch ? (
                <View style={styles.light}>
                  <Chip leading={<LineIcon name="flash" size={20} />} label={light ? 'Turn light off' : 'Turn light on'} onPress={() => setLight(l => !l)} testID="transfer-scan-light" />
                </View>
              ) : null}
            </View>
          )
        }
      </CameraScope>
    </TransferPage>
  );
}

function Permission({requestPermission}) {
  // The system asks once; after a refusal only its settings can turn it on.
  const [blocked, setBlocked] = useState(() => ['denied', 'restricted'].includes(cameraPermissionStatus()));
  const asked = useRef(false);
  const ask = async () => {
    if (!(await requestPermission())) setBlocked(true);
  };
  useEffect(() => {
    if (blocked || asked.current) return;
    asked.current = true;
    ask();
  }); // once for each visit (asked)
  return blocked ? (
    <Off title="Camera access is off" body="Turn it on in Settings to scan QR codes." action="Open Settings" onPress={() => Linking.openSettings()} />
  ) : (
    <Off title="Camera access is off" body="Allow camera access to scan QR codes." action="Allow camera" onPress={ask} />
  );
}

function Off({title, body, action, onPress}) {
  const styles = useStyles();
  return (
    <View style={styles.off} testID="transfer-scan-off">
      <Text style={[type.titlePage, styles.text, styles.center]} accessibilityRole="header">
        {title}
      </Text>
      <Text style={[type.bodyLarge, styles.quiet, styles.center]}>{body}</Text>
      <ValuButton label={action} onPress={onPress} style={styles.button} testID="transfer-scan-action" />
    </View>
  );
}

const useStyles = themedStyles(colors => ({
  text: {color: colors.text},
  quiet: {color: colors.textSecondary},
  center: {textAlign: 'center'},
  page: {gap: 12},
  camera: {width: '100%', aspectRatio: 1, maxWidth: 420, alignSelf: 'center', borderRadius: 24, overflow: 'hidden', backgroundColor: colors.cameraBackdrop},
  hint: {textAlign: 'center', color: colors.textSecondary},
  light: {alignItems: 'center'},
  off: {flex: 1, justifyContent: 'center', gap: 8, paddingHorizontal: 20, paddingVertical: 40},
  button: {marginTop: 12},
}));

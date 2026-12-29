// The camera page for the password of a claim link, one level down (the old screen's "Scan QR"). The
// text goes to the password field of the open sheet and nowhere else. Typing is the other way.
import React, {useEffect, useRef, useState} from 'react';
import {StyleSheet, View} from 'react-native';
import {Text} from '../../components/Text';
import {CameraScope, SafeCamera} from '../../components/safeCamera';
import {radius, type} from '../../theme/tokens';
import {themedStyles} from '../../theme/theme';

const LONGEST = 5000; // as the old screen

function AskPermission({hasPermission, requestPermission}) {
  useEffect(() => {
    if (!hasPermission) requestPermission();
  }, [hasPermission, requestPermission]);
  return null;
}

export default function ScanPassword({onText}) {
  const styles = useStyles();
  const [error, setError] = useState(null);
  const handled = useRef(false);
  const scan = {
    codeTypes: ['qr'],
    onCodeScanned: codes => {
      if (handled.current) return;
      if (codes?.length > 1) return setError('More than one QR code is in view. Show one code only.');
      const value = codes?.[0]?.value;
      if (!value) return;
      if (value.length > LONGEST) return setError('This QR code holds no password. Try another one.');
      handled.current = true;
      onText(value);
    },
  };
  return (
    <CameraScope position="back" scan={scan}>
      {({device, hasPermission, requestPermission, scanner, fail}) => (
        <>
          <AskPermission hasPermission={hasPermission} requestPermission={requestPermission} />
          <Text style={[type.body, styles.text]} accessibilityLiveRegion="polite" testID="claim-scan-hint">
            {error ?? (!device ? 'No camera found on this device. Go back and type the password.' : !hasPermission ? 'Allow the camera to scan the password, or go back and type it.' : 'Hold the QR code of the password inside the frame.')}
          </Text>
          <View style={styles.frame}>
            {device && hasPermission ? <SafeCamera onFail={fail} style={StyleSheet.absoluteFill} device={device} isActive codeScanner={scanner} /> : null}
          </View>
        </>
      )}
    </CameraScope>
  );
}

const useStyles = themedStyles(colors => ({
  text: {color: colors.textSecondary},
  frame: {alignSelf: 'stretch', aspectRatio: 1, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: colors.cameraBackdrop},
}));

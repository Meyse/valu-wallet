// A small sheet over a page of Send and Convert: a title, content that scrolls, and up to two buttons.
import React, {useEffect, useState} from 'react';
import {Keyboard, Platform, View, useWindowDimensions} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {Text} from '../components/Text';
import {SheetDragArea, SheetFrame, SheetScroll} from '../components/Sheet';
import {IconButton} from './ui';
import ValuButton, {PairRow, pairButton} from '../components/ValuButton';
import {type} from '../theme/tokens';
import {themedStyles} from '../theme/theme';

// onBack: the sheet shows a step of its own, with a Back button before the title (iOS has no system Back).
// step: a sheet that changes its content gives each content a name, so it starts at its top. buttons: [{label, onPress,
// variant, disabled, loading, testID}]; alone it is blue, in a pair the first one is.
// With the keyboard open on a short phone there is no room for a pinned title and pinned buttons next to a field:
// then they scroll with the content.
const PINS_FROM = 420;
const IS_ANDROID = Platform.OS === 'android';
function useScrollsWhole(visible) {
  const {height, fontScale} = useWindowDimensions();
  const {top} = useSafeAreaInsets();
  const [keyboard, setKeyboard] = useState(0);
  useEffect(() => {
    if (!visible) return undefined;
    const ios = Platform.OS === 'ios';
    const subs = [
      Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', e => setKeyboard(e.endCoordinates?.height ?? 0)),
      Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboard(0)),
    ];
    return () => {
      setKeyboard(0);
      subs.forEach(sub => sub.remove());
    };
  }, [visible]);
  return keyboard > 0 && height - top - keyboard < PINS_FROM * Math.max(1, fontScale);
}

export default function PartSheet({visible, onClose, onBack, onDismiss, title, step, buttons = [], children, testID}) {
  const styles = useStyles('sheet');
  const pair = buttons.length === 2;
  const Box = pair ? PairRow : View;
  const whole = useScrollsWhole(visible);
  const top = (
    <SheetDragArea style={[styles.top, whole && IS_ANDROID && styles.topLow]}>
      {onBack ? <IconButton icon="back" label="Back" onPress={onBack} testID={`${testID}-back`} /> : null}
      <Text style={[type.titleSmall, styles.title]} accessibilityRole="header">
        {title}
      </Text>
    </SheetDragArea>
  );
  const end = buttons.length ? (
    <Box key={`${step}-buttons`} style={[styles.buttons, whole && (IS_ANDROID ? styles.buttonsLow : styles.buttonsInside)]}>
      {buttons.map((b, i) => (
        <ValuButton key={b.label} style={pair ? pairButton : undefined} variant={i === 0 ? 'accent' : 'subtle'} {...b} />
      ))}
    </Box>
  ) : null;
  // The fields keep their place in the tree, so the one that is typed in keeps the keyboard.
  return (
    <SheetFrame visible={visible} onClose={onClose} onBack={onBack} onDismiss={onDismiss} grabber fit aboveKeyboard cardStyle={[styles.sheet, whole && styles.sheetWhole]} testID={testID}>
      {whole ? null : top}
      <SheetScroll key={step} style={styles.scroll} contentContainerStyle={styles.content} plain keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {whole ? top : null}
        <View>{children}</View>
        {whole ? end : null}
      </SheetScroll>
      {whole ? null : end}
    </SheetFrame>
  );
}

const useStyles = themedStyles(colors => ({
  sheet: {paddingTop: 8, paddingHorizontal: 20, paddingBottom: 24},
  top: {flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 40, marginTop: 4, marginBottom: 8},
  title: {color: colors.text, flexShrink: 1},
  scroll: {flexShrink: 1},
  content: {paddingBottom: 4},
  buttons: {gap: 8, marginTop: 20},
  buttonsInside: {marginTop: 12},
  // 360 x 640 dp with the keyboard: two fields and the buttons fit without a scroll.
  topLow: {minHeight: 36, marginTop: 0, marginBottom: 4},
  buttonsLow: {marginTop: 4},
  sheetWhole: {paddingTop: 0, paddingBottom: 0},
}));

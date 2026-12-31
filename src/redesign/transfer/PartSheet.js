// A small sheet over a page of Send and Convert: a title, content that scrolls, and up to two buttons.
import React from 'react';
import {View} from 'react-native';
import {Text} from '../components/Text';
import {SheetDragArea, SheetFrame, SheetScroll} from '../components/Sheet';
import {IconButton} from './ui';
import ValuButton, {PairRow, pairButton} from '../components/ValuButton';
import {type} from '../theme/tokens';
import {themedStyles} from '../theme/theme';

// onBack: the sheet shows a step of its own, with a Back button before the title (iOS has no system Back).
// step: a sheet that changes its content gives each content a name, so it starts at its top. buttons: [{label, onPress,
// variant, disabled, loading, testID}]; alone it is blue, in a pair the first one is.
export default function PartSheet({visible, onClose, onBack, onDismiss, title, step, buttons = [], children, testID}) {
  const styles = useStyles('sheet');
  const pair = buttons.length === 2;
  const Box = pair ? PairRow : View;
  return (
    <SheetFrame visible={visible} onClose={onClose} onBack={onBack} onDismiss={onDismiss} grabber fit cardStyle={styles.sheet} testID={testID}>
      <SheetDragArea style={styles.top}>
        {onBack ? <IconButton icon="back" label="Back" onPress={onBack} testID={`${testID}-back`} /> : null}
        <Text style={[type.titleSmall, styles.title]} accessibilityRole="header">
          {title}
        </Text>
      </SheetDragArea>
      <SheetScroll key={step} style={styles.scroll} contentContainerStyle={styles.content} plain keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {children}
      </SheetScroll>
      {buttons.length ? (
        <Box key={`${step}-buttons`} style={styles.buttons}>
          {buttons.map((b, i) => (
            <ValuButton key={b.label} style={pair ? pairButton : undefined} variant={i === 0 ? 'accent' : 'subtle'} {...b} />
          ))}
        </Box>
      ) : null}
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
}));

// The pick list of "Choose your Valu ID" (Home, a restored or recovered profile whose address owns
// several free Valu IDs; state/valuIdSearch.js). One row per ID, newest first; the newest says
// "Newest". The selected row has the soft fill and the full outline (never a bar on the left edge)
// and a filled radio mark, so the choice reads without colour. Screen readers: a radio group, each
// row a radio with its ID (and "Newest") and its selected state.
import React from 'react';
import {Pressable, View} from 'react-native';
import {Text} from '../components/Text';
import {pressedStyle, rippleClip, useRipples} from '../components/press';
import {radius, type} from '../theme/tokens';
import {themedStyles} from '../theme/theme';
import {breakableId} from './breakableId';
import ValuIdHex from './ValuIdHex';
import {VALU_ID_ROW} from './valuIdRow';

export const NEWEST = 'Newest';

// ids: [{fqn, identityAddress}] newest first. selected: the chosen identityAddress.
export default function ValuIdChoiceList({ids, selected, onSelect, testID = 'valu-id-choice'}) {
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  return (
    <View accessibilityRole="radiogroup" style={styles.list} testID={testID}>
      {ids.map((id, i) => {
        const on = id.identityAddress === selected;
        const newest = i === 0;
        return (
          <Pressable
            key={id.identityAddress}
            onPress={() => onSelect(id.identityAddress)}
            accessibilityRole="radio"
            accessibilityLabel={newest ? `${id.fqn}, ${NEWEST}` : id.fqn}
            accessibilityState={{selected: on, checked: on}}
            android_ripple={RIPPLE}
            testID={`${testID}-${i}`}
            style={({pressed}) => [rippleClip, styles.row, on && styles.rowOn, pressedStyle(pressed, styles.pressed)]}>
            <ValuIdHex state={VALU_ID_ROW.CHOOSE} size="tile" />
            <View style={styles.texts}>
              <Text style={[type.label, styles.id]}>{breakableId(id.fqn)}</Text>
              {newest ? <Text style={[type.bodySmall, styles.newest]}>{NEWEST}</Text> : null}
            </View>
            <View style={[styles.radio, on && styles.radioOn]}>{on ? <View style={styles.dot} /> : null}</View>
          </Pressable>
        );
      })}
    </View>
  );
}

const useStyles = themedStyles(colors => ({
  list: {gap: 8, alignSelf: 'stretch'},
  // minHeight, not height: the ID wraps at larger text sizes.
  row: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  // Selected: the soft fill and the full outline.
  rowOn: {backgroundColor: colors.fillIconButton, borderColor: colors.accent},
  pressed: {opacity: 0.7},
  texts: {flex: 1, gap: 2},
  id: {color: colors.text},
  newest: {color: colors.textSecondary},
  radio: {width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: colors.textSecondary, alignItems: 'center', justifyContent: 'center'},
  radioOn: {borderColor: colors.accent},
  dot: {width: 10, height: 10, borderRadius: 5, backgroundColor: colors.accent},
}));

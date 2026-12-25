// M1 "Manage profiles": reorder or add accounts (Paper page "Accounts - switcher and Add account",
// draft 2026-12-08). A drag on the handle changes the order; the stored list is the order of the
// sheet and of this screen. A tap on the row of another profile switches to it, through the same
// `switchTo` as "Select profile" (unlock prompt, "Opening" overlay, result, then Home); the open
// profile's row does nothing and gives no press feedback ("Select profile" closes its sheet there;
// this page has none). The handle and the Move buttons sit outside the row's press. "Reorder" in the top bar shows a
// "Move up" and a "Move down" button on each row (accessibility rule 12: a visible way without a
// drag); "Done" hides them, so at rest the name keeps its width. The handle drags in both states;
// screen readers always get the two moves as actions of the handle.
// The rows are as high as their content (they grow with the system text size); the drag places
// them on one step, the highest row. Figma "Manage your Accounts" (Screens V4, Settings): one card,
// the rows split by a thin line, no outline per row, "Add profile" as the last row.
import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {AccessibilityInfo, Platform, Pressable, ScrollView, View} from 'react-native';
import {Text, useStacked} from '../components/Text';
import {useDispatch} from 'react-redux';
import {Gesture, GestureDetector, GestureHandlerRootView} from 'react-native-gesture-handler';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import Animated, {runOnJS, useAnimatedStyle, useSharedValue, withSpring} from 'react-native-reanimated';
import {setAccounts} from '../../actions/actionCreators';
import {setAccountOrder} from '../../utils/asyncStore/authDataStorage';
import {BACK_SIZE, HeaderButton, TopBar, useTopBarTop} from '../components/Layout';
import Icon from '../components/Icon';
import {type} from '../theme/tokens';
import {themedStyles, useColors} from '../theme/theme';
import {AccountRow, ProfileIcon, ProfilePhoto} from './AccountUi';
import {moveAccount, movedText, storeRowHeight} from './accountList';
import {useAccountRows, useAccounts} from './AccountsContext';
import {pressedStyle, useRipples} from '../components/press';

const IS_ANDROID = Platform.OS === 'android';
const ORDER_NOT_SAVED = 'The order was not saved. Try again.';
// The least slot of a row (its height at the default text size, with room around it).
const ROW = 72;
// Touch area of a move button: 44 pt on iOS, 48 dp on Android (accessibility rule 4).
const MOVE = IS_ANDROID ? 48 : 44;

// "Move up" / "Move down": an icon with no fill (DESIGN.md, Press feedback: round ripple).
function MoveButton({up, name, disabled, onPress, testID}) {
  const {RIPPLE_ICON} = useRipples();
  const styles = useStyles();
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      accessibilityRole="button"
      accessibilityLabel={`Move ${name} ${up ? 'up' : 'down'}`}
      accessibilityState={{disabled}}
      android_ripple={disabled ? undefined : RIPPLE_ICON}
      testID={testID}
      style={({pressed}) => [styles.move, disabled && styles.moveOff, pressedStyle(pressed, styles.movePressed)]}>
      <Icon name="chevronDownSmall" size={20} style={up ? styles.flip : undefined} />
    </Pressable>
  );
}

// dragFrom, dragTo: the index of the dragged row and the index it would land on (-1: no drag).
// step: the distance between two rows. onHeight: the row's own height, to set the step.
function DraggableRow({row, index, count, step, dragFrom, dragTo, onDrop, onMove, onHeight, reordering, onPick}) {
  const colors = useColors();
  const styles = useStyles();
  const STEP = step;
  const offset = useSharedValue(0);
  const active = useSharedValue(false);
  const top = useSharedValue(index * STEP);

  useEffect(() => {
    if (!active.value) top.value = withSpring(index * STEP, {damping: 20, stiffness: 260});
  }, [index, STEP, top, active]);

  const pan = Gesture.Pan()
    .activeOffsetY([-4, 4])
    .onStart(() => {
      active.value = true;
      dragFrom.value = index;
      dragTo.value = index;
    })
    .onUpdate(e => {
      offset.value = e.translationY;
      dragTo.value = Math.max(0, Math.min(count - 1, Math.round((index * STEP + e.translationY) / STEP)));
    })
    .onFinalize(() => {
      if (!active.value) return;
      const to = dragTo.value;
      top.value = withSpring(to * STEP, {damping: 20, stiffness: 260});
      offset.value = 0;
      active.value = false;
      dragFrom.value = -1;
      dragTo.value = -1;
      runOnJS(onDrop)(index, to);
    });

  const style = useAnimatedStyle(() => {
    // Make room for the row that is being dragged.
    const from = dragFrom.value;
    const to = dragTo.value;
    let shift = 0;
    if (!active.value && from >= 0 && to >= 0) {
      if (from < to && index > from && index <= to) shift = -STEP;
      if (from > to && index >= to && index < from) shift = STEP;
    }
    return {
      top: active.value ? index * STEP + offset.value : top.value + shift,
      zIndex: active.value ? 10 : 1,
      transform: [{scale: active.value ? 1.02 : 1}],
      // The rows have no fill of their own: the dragged one gets one, so it does not mix with the row under it.
      backgroundColor: active.value ? colors.surfaceRaised : 'transparent',
    };
  });

  return (
    <Animated.View style={[styles.slot, style]} onLayout={e => onHeight(row.accountHash, e.nativeEvent.layout.height)}>
      <AccountRow
        row={{...row, line: row.valuId}}
        leading={<ProfilePhoto size={40} uri={row.photo} name={row.name} />}
        showBackup={false}
        style={styles.row}
        trailingControls
        rowPress
        onPress={row.open ? undefined : () => onPick(row)}
        testID={`manage-row-${row.name}`}
        trailing={
          <View style={styles.trailing}>
            <ProfileIcon icon={row.icon} size={32} />
            {reordering ? (
              <>
                <MoveButton up name={row.name} disabled={index === 0} onPress={() => onMove(index, index - 1)} testID={`manage-up-${row.name}`} />
                <MoveButton name={row.name} disabled={index === count - 1} onPress={() => onMove(index, index + 1)} testID={`manage-down-${row.name}`} />
              </>
            ) : null}
            <GestureDetector gesture={pan}>
              <View
                style={styles.handle}
                accessible
                accessibilityRole="adjustable"
                accessibilityLabel={`Reorder ${row.name}`}
                accessibilityActions={[
                  {name: 'increment', label: 'Move down'},
                  {name: 'decrement', label: 'Move up'},
                ]}
                onAccessibilityAction={e => onMove(index, e.nativeEvent.actionName === 'increment' ? index + 1 : index - 1)}
                testID={`manage-handle-${row.name}`}>
                <Icon name="dragHandle" />
              </View>
            </GestureDetector>
          </View>
        }
      />
    </Animated.View>
  );
}

export default function ManageAccounts({navigation}) {
  const colors = useColors();
  const styles = useStyles();
  const top = useTopBarTop();
  const insets = useSafeAreaInsets();
  const stacked = useStacked();
  const dispatch = useDispatch();
  const ctx = useAccounts();
  const rows = useAccountRows();
  const [order, setOrder] = useState(() => rows.map(r => r.accountHash));
  const [error, setError] = useState(null);
  // The reorder state: the Move buttons show (top bar "Reorder", out with "Done").
  const [reordering, setReordering] = useState(false);
  const dragFrom = useSharedValue(-1);
  const dragTo = useSharedValue(-1);
  // The measured height of each row (by account); the step is the highest one.
  const [heights, setHeights] = useState({});
  const onHeight = useCallback((hash, h) => setHeights(prev => storeRowHeight(prev, hash, h)), []);

  useEffect(() => {
    setOrder(rows.map(r => r.accountHash));
  }, [rows]);

  const byHash = useMemo(() => Object.fromEntries(rows.map(r => [r.accountHash, r])), [rows]);
  const shown = order.map(h => byHash[h]).filter(Boolean);
  const STEP = Math.max(ROW, ...shown.map(r => heights[r.accountHash] ?? 0)) 

  const commit = async (from, to) => {
    if (from === to) return;
    const next = moveAccount(order, from, to);
    setOrder(next);
    setError(null);
    // Screen readers hear the new place once it is saved (TalkBack round, 2026-12-14): the move
    // button keeps the focus and says nothing new. The same for the handle's actions and a drag.
    const name = byHash[order[from]]?.name;
    try {
      dispatch(setAccounts(await setAccountOrder(next)));
      if (name) AccessibilityInfo.announceForAccessibility?.(movedText(name, to, next.length));
    } catch (e) {
      setOrder(rows.map(r => r.accountHash));
      setError(ORDER_NOT_SAVED);
      AccessibilityInfo.announceForAccessibility?.(ORDER_NOT_SAVED);
    }
  };

  return (
    <GestureHandlerRootView style={styles.root}>
      {/* Large system text: the scroll area starts under the status bar, so the large title never
          scrolls under the clock (same place at rest). The default size keeps its layout. */}
      <ScrollView
        style={stacked ? {marginTop: insets.top} : null}
        contentContainerStyle={{paddingTop: top - (stacked ? insets.top : 0) + BACK_SIZE + 24, paddingHorizontal: 16, paddingBottom: 48}}>
        <View style={styles.head}>
          <View style={styles.badge}>
            <Icon name="personCheckWhite" onFill />
          </View>
          <Text style={[type.titleSmall, styles.text]} accessibilityRole="header">
            Manage profiles
          </Text>
          <Text style={[type.body, styles.sub]}>Reorder or add profiles here.</Text>
        </View>
        <Text style={[type.titleSmall, styles.text, styles.section]} accessibilityRole="header">
          Your profiles
        </Text>
        <View style={styles.card}>
          <View style={{height: shown.length * STEP}}>
            {shown.map((row, index) => (
              <DraggableRow
                key={row.accountHash}
                row={row}
                index={index}
                count={shown.length}
                step={STEP}
                onHeight={onHeight}
                reordering={reordering}
                onPick={r => ctx?.switchTo(r.accountHash)}
                dragFrom={dragFrom}
                dragTo={dragTo}
                onDrop={commit}
                onMove={(from, to) => to >= 0 && to < shown.length && commit(from, to)}
              />
            ))}
          </View>
          <AccountRow
            row={{name: 'Add profile', initial: ''}}
            leading={
              <View style={styles.plusDisc}>
                <Icon name="plus" color={colors.text} />
              </View>
            }
            onPress={() => ctx?.openAdd()}
            showBackup={false}
            style={styles.row}
            testID="manage-add"
          />
          {error ? <Text style={[type.body, styles.error]}>{error}</Text> : null}
        </View>
      </ScrollView>
      <TopBar
        onBack={() => navigation.goBack()}
        right={
          shown.length > 1 ? (
            <HeaderButton
              label={reordering ? 'Done' : 'Reorder'}
              onPress={() => setReordering(r => !r)}
              testID="manage-reorder"
            />
          ) : null
        }
      />
    </GestureHandlerRootView>
  );
}

const useStyles = themedStyles(colors => ({
  root: {flex: 1, backgroundColor: colors.surface},
  head: {alignItems: 'center', gap: 8, marginBottom: 40},
  badge: {
    width: 56,
    height: 56,
    borderRadius: 16,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  text: {color: colors.text},
  sub: {color: colors.textSecondary},
  section: {marginBottom: 16, paddingHorizontal: 4},
  // Figma: card fill #00000052, radius 24, 16 inside on each side; rows 16 above and below, 8 at
  // the sides; a 1 px #FFFFFF14 line under each profile row.
  card: {backgroundColor: colors.fillSubtle, borderRadius: 24, paddingHorizontal: 16},
  slot: {position: 'absolute', left: 0, right: 0, borderBottomWidth: 1, borderBottomColor: colors.borderSubtle},
  row: {backgroundColor: 'transparent', borderWidth: 0, borderRadius: 0, paddingVertical: 16, paddingLeft: 8, paddingRight: 8, gap: 12},
  plusDisc: {width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center'},
  error: {color: colors.error, textAlign: 'center', paddingBottom: 16},
  trailing: {flexDirection: 'row', alignItems: 'center', gap: 4},
  move: {width: MOVE, height: MOVE, alignItems: 'center', justifyContent: 'center'},
  moveOff: {opacity: 0.4},
  movePressed: {opacity: 0.6},
  flip: {transform: [{rotate: '180deg'}]},
  handle: {width: 40, height: 40, alignItems: 'center', justifyContent: 'center'},
}));

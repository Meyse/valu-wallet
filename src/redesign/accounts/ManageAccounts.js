// M1 "Manage accounts": reorder or add accounts (Paper page "Accounts - switcher and Add account",
// draft 2026-12-08). A drag on the handle changes the order; the stored list is the order of the
// sheet and of this screen. A tap on a row does nothing here. Screen readers (and device QA) get
// "Move up" and "Move down" actions on each row.
import React, {useEffect, useMemo, useState} from 'react';
import {Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useDispatch} from 'react-redux';
import {Gesture, GestureDetector, GestureHandlerRootView} from 'react-native-gesture-handler';
import Animated, {runOnJS, useAnimatedStyle, useSharedValue, withSpring} from 'react-native-reanimated';
import {setAccounts} from '../../actions/actionCreators';
import {setAccountOrder} from '../../utils/asyncStore/authDataStorage';
import {BACK_SIZE, TopBar, useTopBarTop} from '../components/Layout';
import Icon from '../components/Icon';
import {colors, type} from '../theme/tokens';
import {AccountRow} from './AccountUi';
import {moveAccount} from './accountList';
import {useAccountRows, useAccounts} from './AccountsContext';
import {RIPPLE, pressedStyle, rippleClip} from '../components/press';

const ROW = 60;
const GAP = 12;
const STEP = ROW + GAP;

// dragFrom, dragTo: the index of the dragged row and the index it would land on (-1: no drag).
function DraggableRow({row, index, count, dragFrom, dragTo, onDrop, onMove}) {
  const offset = useSharedValue(0);
  const active = useSharedValue(false);
  const top = useSharedValue(index * STEP);

  useEffect(() => {
    if (!active.value) top.value = withSpring(index * STEP, {damping: 20, stiffness: 260});
  }, [index, top, active]);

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
    };
  });

  return (
    <Animated.View style={[styles.slot, style]}>
      <AccountRow
        row={row}
        showBackup={false}
        testID={`manage-row-${row.name}`}
        trailing={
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
        }
      />
    </Animated.View>
  );
}

export default function ManageAccounts({navigation}) {
  const top = useTopBarTop();
  const dispatch = useDispatch();
  const ctx = useAccounts();
  const rows = useAccountRows();
  const [order, setOrder] = useState(() => rows.map(r => r.accountHash));
  const [error, setError] = useState(null);
  const dragFrom = useSharedValue(-1);
  const dragTo = useSharedValue(-1);

  useEffect(() => {
    setOrder(rows.map(r => r.accountHash));
  }, [rows]);

  const byHash = useMemo(() => Object.fromEntries(rows.map(r => [r.accountHash, r])), [rows]);
  const shown = order.map(h => byHash[h]).filter(Boolean);

  const commit = async (from, to) => {
    if (from === to) return;
    const next = moveAccount(order, from, to);
    setOrder(next);
    setError(null);
    try {
      dispatch(setAccounts(await setAccountOrder(next)));
    } catch (e) {
      setOrder(rows.map(r => r.accountHash));
      setError('The order was not saved. Try again.');
    }
  };

  return (
    <GestureHandlerRootView style={styles.root}>
      <ScrollView contentContainerStyle={{paddingTop: top + BACK_SIZE + 24, paddingHorizontal: 16, paddingBottom: 48}}>
        <View style={styles.head}>
          <View style={styles.badge}>
            <Icon name="personCheckWhite" />
          </View>
          <Text style={[type.titleSmall, styles.text]} accessibilityRole="header">
            Manage accounts
          </Text>
          <Text style={[type.body, styles.sub]}>Reorder or add accounts here.</Text>
        </View>
        <Text style={[type.titleSmall, styles.text, styles.section]}>Your accounts</Text>
        <View style={styles.card}>
          <View style={{height: shown.length * STEP - GAP}}>
            {shown.map((row, index) => (
              <DraggableRow
                key={row.accountHash}
                row={row}
                index={index}
                count={shown.length}
                dragFrom={dragFrom}
                dragTo={dragTo}
                onDrop={commit}
                onMove={(from, to) => to >= 0 && to < shown.length && commit(from, to)}
              />
            ))}
          </View>
          <Pressable
            hitSlop={2}
            onPress={() => ctx?.openAdd()}
            accessibilityRole="button"
            accessibilityLabel="Add an account"
            testID="manage-add"
            android_ripple={RIPPLE}
            style={({pressed}) => [rippleClip, styles.add, pressedStyle(pressed, {opacity: 0.8})]}>
            <Text style={[type.label, {color: colors.accent}]}>Add an account</Text>
            <Icon name="plusAccent" />
          </Pressable>
          {error ? <Text style={[type.body, {color: colors.error, textAlign: 'center'}]}>{error}</Text> : null}
        </View>
      </ScrollView>
      <TopBar onBack={() => navigation.goBack()} />
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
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
  card: {backgroundColor: colors.surfaceCard, borderRadius: 32, padding: 16, gap: 16},
  slot: {position: 'absolute', left: 0, right: 0, height: ROW},
  handle: {width: 40, height: 40, alignItems: 'center', justifyContent: 'center'},
  add: {flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 44},
});

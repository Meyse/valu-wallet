// Icon-led step (R07 Use Face ID, R09 Back up wallet): logo tile at the top, then the team's
// step list (done steps, the current step block, next steps) and the bottom actions.
// pageTitle (optional): Android shows it next to the back arrow, as the top row of a full-screen
// page (DESIGN.md, Full-screen page). iOS keeps the glass back button alone; onboarding passes none.
// compact: on a short phone (shortScreen.js) the logo tile is left out and the gaps are smaller, so a
// large picture (the HumanPass intro fan) leaves room for the title and the text (QA 2, 360 x 640).
import React, {useState} from 'react';
import {Platform, ScrollView, StyleSheet, View, useWindowDimensions} from 'react-native';
import {Text} from './Text';
import {colors, type} from '../theme/tokens';
import {isShortScreen} from './shortScreen';
import {BACK_LEFT_ANDROID, BACK_SIZE, DoneSteps, FadeView, LogoTile, NextSteps, TopBar, useBottomGap, useTopBarTop} from './Layout';

const PAGE_TITLE = Platform.OS === 'android';

export default function StepScreen({onBack, done, icon, title, body, next, actions, pageTitle, pinActions = false, compact = false}) {
  const top = useTopBarTop();
  const bottomGap = useBottomGap();
  const {width, height} = useWindowDimensions();
  const short = compact && isShortScreen(height);
  const column = Math.min(330, width - 72);
  const showTitle = PAGE_TITLE && !!pageTitle;
  // At a large text size the title wraps: the content starts below it.
  const [titleExtra, setTitleExtra] = useState(0);
  return (
    <View style={styles.root}>
      <FadeView style={styles.root}>
        <ScrollView
          contentContainerStyle={[
            styles.scroll,
            {paddingTop: top + BACK_SIZE + 13 + (showTitle ? titleExtra : 0), paddingBottom: pinActions ? 16 : bottomGap - 8},
          ]}
          showsVerticalScrollIndicator={pinActions}>
          {short ? null : (
            <View style={styles.tile}>
              <LogoTile />
            </View>
          )}
          <View style={short ? styles.spacerShort : styles.spacer} />
          <View style={{width: column, alignSelf: 'center'}}>
            <DoneSteps steps={done} />
            <View style={[styles.current, short && styles.currentShort, short && done?.length > 0 && styles.currentShortAfterDone, {width: Math.min(342, width - 60)}]}>
              {icon}
              <Text style={[type.title, {color: colors.text}]} accessibilityRole="header">
                {title}
              </Text>
              <Text style={[type.bodyLarge, {color: colors.textSecondary}]}>{body}</Text>
            </View>
            <NextSteps steps={next} />
            {pinActions ? null : <View style={[styles.actions, !next.length && {marginTop: 40}]}>{actions}</View>}
          </View>
        </ScrollView>
        {pinActions ? (
          <View style={[styles.pinned, {paddingBottom: bottomGap - 8}]} testID="step-actions-pinned">
            <View style={[styles.pinnedActions, {width: column}]}>{actions}</View>
          </View>
        ) : null}
      </FadeView>
      <TopBar onBack={onBack} />
      {showTitle ? (
        <View pointerEvents="none" style={[styles.pageTitle, {top}]} onLayout={e => setTitleExtra(Math.max(0, e.nativeEvent.layout.height - BACK_SIZE))}>
          <Text style={[type.titlePage, {color: colors.text}]} accessibilityRole="header" numberOfLines={1} ellipsizeMode="tail">
            {pageTitle}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1},
  scroll: {flexGrow: 1},
  tile: {alignItems: 'center'},
  // Android: the back circle (40) at BACK_LEFT_ANDROID, then 16 to the title, as on Scan QR.
  pageTitle: {position: 'absolute', left: BACK_LEFT_ANDROID + 40 + 16, right: 16, minHeight: BACK_SIZE, justifyContent: 'center'},
  spacer: {flex: 1, minHeight: 24},
  // Paper R07: done steps end 19 above y 408; the current block starts at 448 (gap 40).
  current: {gap: 16, marginTop: 40, marginBottom: 32},
  spacerShort: {flex: 1, minHeight: 0},
  currentShort: {gap: 12, marginTop: 0, marginBottom: 16},
  // Under done steps, a short phone keeps room above the step icon (iOS QA of mockup v2, SE: the
  // Touch ID glyph touched "Create password"; two done steps since v2).
  currentShortAfterDone: {marginTop: 24},
  // R07 has a button and a 48-high link; R09 keeps the same button position without the link.
  actions: {marginTop: 39, gap: 6, minHeight: 50 + 6 + 48},
  pinned: {alignItems: 'center', paddingTop: 12},
  pinnedActions: {gap: 6},
});

// Icon-led step (R07 Use Face ID, R09 Back up wallet): logo tile at the top, then the current step
// block (icon, title, body) and the bottom actions. No step list (Max 2026-12-16): the done and next
// steps of Paper R07 are gone, so the block sits above the actions.
// pageTitle (optional): Android shows it next to the back arrow, as the top row of a full-screen
// page (DESIGN.md, Full-screen page). iOS keeps the glass back button alone; onboarding passes none.
// compact: on a short phone (shortScreen.js) the logo tile is left out and the gaps are smaller, so a
// large picture (the HumanPass intro fan) leaves room for the title and the text (QA 2, 360 x 640).
// The actions are the step's bottom action area (Layout.js, useBottomActions), as the footer of a
// dense screen: a filled button alone ends at the Paper spot, one with a text button under it one row
// higher (Max, 2026-12-18). pinActions: they sit under the scroll area; without it they end the
// scrolling content, with the same space under them.
import React, {useState} from 'react';
import {Platform, ScrollView, StyleSheet, View, useWindowDimensions} from 'react-native';
import {Text} from './Text';
import {type} from '../theme/tokens';
import {useColors} from '../theme/theme';
import {isShortScreen} from './shortScreen';
import {ActionsLinkContext} from './bottomActions';
import {BACK_LEFT_ANDROID, BACK_SIZE, FadeView, LogoTile, TopBar, useBottomActions, useTopBarTop} from './Layout';

const PAGE_TITLE = Platform.OS === 'android';

// The step block: the picture, the title (the screen's header) and the text. Also the content of the
// tall "Get your HumanPass" sheet on Home (VerifyIdentity.js, mode sheet), so both show the same.
export function StepBlock({icon, title, body, style}) {
  const colors = useColors();
  return (
    <View style={[styles.block, style]}>
      {icon}
      <Text style={[type.title, {color: colors.text}]} accessibilityRole="header">
        {title}
      </Text>
      <Text style={[type.bodyLarge, {color: colors.textSecondary}]}>{body}</Text>
    </View>
  );
}

export default function StepScreen({onBack, icon, title, body, actions, pageTitle, pinActions = false, compact = false}) {
  const colors = useColors();
  const top = useTopBarTop();
  const bottomActions = useBottomActions();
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
            {paddingTop: top + BACK_SIZE + 13 + (showTitle ? titleExtra : 0), paddingBottom: pinActions ? 16 : bottomActions.pad},
          ]}
          showsVerticalScrollIndicator={pinActions}>
          {short ? null : (
            <View style={styles.tile}>
              <LogoTile />
            </View>
          )}
          <View style={short ? styles.spacerShort : styles.spacer} />
          <View style={{width: column, alignSelf: 'center'}}>
            <StepBlock icon={icon} title={title} body={body} style={[styles.current, short && styles.currentShort, {width: Math.min(342, width - 60)}]} />
            {pinActions ? null : (
              <View style={styles.actions}>
                <ActionsLinkContext.Provider value={bottomActions.register}>{actions}</ActionsLinkContext.Provider>
              </View>
            )}
          </View>
        </ScrollView>
        {pinActions ? (
          <View style={[styles.pinned, {paddingBottom: bottomActions.pad}]} testID="step-actions-pinned">
            <View style={[styles.pinnedActions, {width: column}]}>
              <ActionsLinkContext.Provider value={bottomActions.register}>{actions}</ActionsLinkContext.Provider>
            </View>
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
  // The block keeps Paper R07's 40 above it (there under the done steps) and 32 under it (there
  // above the next steps): with the flexible spacer it sits low, above the actions.
  block: {gap: 16},
  current: {marginTop: 40, marginBottom: 32},
  spacerShort: {flex: 1, minHeight: 0},
  currentShort: {gap: 12, marginTop: 0, marginBottom: 16},
  // R07 has a button and a text button; a button alone ends lower (useBottomActions).
  actions: {marginTop: 40, gap: 6},
  pinned: {alignItems: 'center', paddingTop: 12},
  pinnedActions: {gap: 6},
});

// "See all" of the Home Activity card: every activity row, newest first. The Figma file has no
// frame for this page; it uses the Home card and the page form of the credential detail.
// route.params.rows: the rows Home made (ActivityList.js).
import React from 'react';
import {Platform, ScrollView, View} from 'react-native';
import {Text} from '../components/Text';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {BACK_LEFT_ANDROID, BackButton, useTopBarTop} from '../components/Layout';
import {type} from '../theme/tokens';
import {themedStyles} from '../theme/theme';
import ActivityList from './ActivityList';

export default function ActivityScreen({navigation, route}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const top = useTopBarTop();
  const rows = route.params?.rows ?? [];
  // The back button is where every pushed page has it (TopBar); the title keeps its place.
  const paddingTop = top;
  return (
    <View style={[styles.root, {paddingTop}]} testID="activity-screen">
      <View style={styles.top}>
        <BackButton onPress={() => navigation.goBack()} testID="activity-back" />
      </View>
      <ScrollView contentContainerStyle={[styles.content, {paddingBottom: insets.bottom + 32}]}>
        <Text style={[type.title, styles.title]} accessibilityRole="header">
          Activity
        </Text>
        <ActivityList
          rows={rows}
          testID="activity-row"
          onOpen={row => navigation.navigate('RedesignCredentialDetail', {id: row.id})}
        />
      </ScrollView>
    </View>
  );
}

const useStyles = themedStyles(colors => ({
  root: {flex: 1, backgroundColor: colors.surface},
  top: Platform.OS === 'ios' ? {paddingHorizontal: 20, paddingBottom: 4} : {paddingLeft: BACK_LEFT_ANDROID, paddingRight: 16, minHeight: 48, justifyContent: 'center'},
  content: {paddingHorizontal: 16, paddingTop: 24, gap: 16},
  title: {color: colors.text, paddingHorizontal: 4},
}));

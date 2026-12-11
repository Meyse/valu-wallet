// "See all" of the Home Activity card: every activity row, newest first. The Figma file has no
// frame for this page; it uses the Home card and the page form of the credential detail.
// route.params.rows: the rows Home made (ActivityList.js).
import React from 'react';
import {ScrollView, StyleSheet, Text, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {BackButton} from '../components/Layout';
import {colors, type} from '../theme/tokens';
import ActivityList from './ActivityList';

export default function ActivityScreen({navigation, route}) {
  const insets = useSafeAreaInsets();
  const rows = route.params?.rows ?? [];
  return (
    <View style={[styles.root, {paddingTop: insets.top + 12}]} testID="activity-screen">
      <View style={styles.top}>
        <BackButton onPress={() => navigation.goBack()} testID="activity-back" ownGlass />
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

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: colors.surface},
  top: {paddingHorizontal: 16},
  content: {paddingHorizontal: 16, paddingTop: 24, gap: 16},
  title: {color: colors.text, paddingHorizontal: 4},
});

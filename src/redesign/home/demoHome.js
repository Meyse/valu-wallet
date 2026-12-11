// DEMO CONTENT, NOT WALLET DATA. Sample Activity rows for the Home of the demo build (Max's
// reference, 2026-11-26: the team's Home). Nothing here comes from the wallet. The sample
// "New credentials" card went on 2026-12-11: the Figma empty state "Requests & Credentials" has
// its place. To remove: set DEMO_HOME to false (Home then shows its own content again).
// No real people, organisations, addresses or amounts. The marks are neutral placeholders.
import React from 'react';
import {StyleSheet, View} from 'react-native';
import {SvgXml} from 'react-native-svg';

export const DEMO_HOME = true;

const xml = {
  // Placeholder licence mark: an ID card, no emblem.
  license:
    '<svg width="24" height="24" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">' +
    '<rect x="3.5" y="6" width="17" height="12" rx="2.5" fill="none" stroke="#FFFFFF" stroke-width="1.6"/>' +
    '<circle cx="9" cy="11" r="1.8" fill="none" stroke="#FFFFFF" stroke-width="1.4"/>' +
    '<path d="M6.5 15.2C7 14 8 13.5 9 13.5C10 13.5 11 14 11.5 15.2" fill="none" stroke="#FFFFFF" stroke-width="1.4" stroke-linecap="round"/>' +
    '<path d="M14 10.5H17.5M14 13.5H16.5" fill="none" stroke="#FFFFFF" stroke-width="1.4" stroke-linecap="round"/>' +
    '</svg>',
};

function DemoIcon({name, size = 24}) {
  return <SvgXml xml={xml[name]} width={size} height={size} />;
}

const TILE = {license: {color: '#5B7BF0', radius: 12, icon: 24}};

// 40 x 40 tile with a placeholder mark, as the avatar of an activity row.
export function DemoTile({name}) {
  const t = TILE[name];
  return (
    <View style={[styles.tile, {backgroundColor: t.color, borderRadius: t.radius}]}>
      <DemoIcon name={name} size={t.icon} />
    </View>
  );
}

// avatar 'valu' uses the Home activity avatar; the others a DemoTile.
export const DEMO_ACTIVITY = [
  {key: 'demo-license', avatar: 'license', title: 'Drivers License', body: 'You accepted a credential', time: '3 hrs ago'},
  {key: 'demo-login', avatar: 'valu', title: 'Valu Login', body: 'You became Self sovereign', time: '3 hrs ago'},
];

const styles = StyleSheet.create({
  tile: {width: 40, height: 40, alignItems: 'center', justifyContent: 'center'},
});

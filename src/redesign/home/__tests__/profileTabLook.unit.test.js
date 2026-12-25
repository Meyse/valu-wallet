// Android Profile tab (Option B, Max 2026-12-16; icon first since 15:05): the look drawn live at 24,
// the icon first, then the photo, the letter only without either; the ring in the selected label colour when selected,
// and the look does not move between the states.
import React from 'react';
import {StyleSheet} from 'react-native';
import {act, create} from 'react-test-renderer';
import {ProfileTabLook} from '../AndroidTabBar';
import {palettes} from '../../theme/tokens';

const colors = palettes.dark.page;

jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));
jest.mock('../AndroidTabIcon', () => ({__esModule: true, default: () => null}));
jest.mock('../../accounts/AccountsContext', () => ({useAccounts: () => null}));
jest.mock('react-native-reanimated', () => {
  const {View} = require('react-native');
  return {__esModule: true, default: {View}};
});
jest.mock('../../accounts/AccountUi', () => {
  const {View} = require('react-native');
  return {
    AccountTile: props => <View testID="letter" {...props} />,
    ProfileIcon: props => <View testID="icon" {...props} />,
    ProfilePhoto: props => <View testID="photo" {...props} />,
    useShownProfile: () => ({name: 'Main'}),
  };
});

const render = props => {
  let r;
  act(() => {
    r = create(<ProfileTabLook initial="M" {...props} />);
  });
  return r;
};
const part = r => r.root.findAll(n => ['letter', 'icon', 'photo'].includes(n.props.testID) && typeof n.type !== 'string')[0];
const boxStyle = r => StyleSheet.flatten(r.root.findAll(n => /^tab-profile-look/.test(n.props.testID ?? ''))[0].props.style);

describe('ProfileTabLook (Android)', () => {
  const icon = {emoji: '🚀', color: '#899BFF'};
  // Max 2026-12-16 15:05: the tab shows the icon, also when the profile has a photo.
  it('the icon at 24, also when the profile has a photo', () => {
    const p = part(render({shown: {photo: 'file:///p/a-1.jpg', icon}, focused: false}));
    expect(p.props.testID).toBe('icon');
    expect(p.props.icon).toEqual(icon);
    expect(p.props.size).toBe(24);
  });
  it('the photo at 24 only when the profile has no icon', () => {
    const p = part(render({shown: {photo: 'file:///p/a-1.jpg', icon: null}, focused: false}));
    expect(p.props.testID).toBe('photo');
    expect(p.props.uri).toBe('file:///p/a-1.jpg');
    expect(p.props.size).toBe(24);
  });
  it('the letter only without photo and icon', () => {
    expect(part(render({shown: {photo: null, icon: null}, focused: true})).props.testID).toBe('letter');
  });
  it('selected: a 2 dp ring in the selected label colour; same box, so the look does not move', () => {
    const on = boxStyle(render({shown: {icon}, focused: true}));
    const off = boxStyle(render({shown: {icon}, focused: false}));
    expect(on.borderColor).toBe(colors.androidActive);
    expect(on.borderWidth).toBe(2);
    expect(off.borderColor).toBe('transparent');
    expect([on.width, on.height]).toEqual([off.width, off.height]);
    // 24 + 2 x (1 gap + 2 ring), inside the 32 high pill.
    expect(on.width).toBe(30);
  });
});

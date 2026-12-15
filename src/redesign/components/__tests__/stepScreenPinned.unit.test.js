// StepScreen pinActions (Android QA 2026-12-15, a 360 x 640 dp phone): the actions are a bottom group
// under the scroll area, so they show without scrolling; without it they end the scrolling content.
import React from 'react';
import {ScrollView, Text} from 'react-native';
import {act, create} from 'react-test-renderer';

jest.mock('../Layout', () => ({
  BACK_LEFT_ANDROID: 20,
  BACK_SIZE: 48,
  DoneSteps: () => null,
  NextSteps: () => null,
  FadeView: ({children}) => children,
  LogoTile: () => null,
  TopBar: () => null,
  useBottomGap: () => 32,
  useTopBarTop: () => 32,
}));

import StepScreen from '../StepScreen';

const render = props => {
  let tree;
  act(() => {
    tree = create(<StepScreen done={[]} next={[]} title="Get your HumanPass" body="Body" actions={<Text testID="the-actions">Verify now</Text>} {...props} />);
  });
  return tree;
};
const inScroll = tree => tree.root.findByType(ScrollView).findAll(n => n.props.testID === 'the-actions').length > 0;

describe('StepScreen actions', () => {
  it('pinActions: the actions sit outside the scroll area, in the pinned group', () => {
    const tree = render({pinActions: true});
    expect(inScroll(tree)).toBe(false);
    const pinned = tree.root.find(n => n.props.testID === 'step-actions-pinned');
    expect(pinned.findAll(n => n.props.testID === 'the-actions').length).toBeGreaterThan(0);
  });

  it('default: the actions end the scrolling content, as before', () => {
    const tree = render({});
    expect(inScroll(tree)).toBe(true);
    expect(tree.root.findAll(n => n.props.testID === 'step-actions-pinned')).toHaveLength(0);
  });
});

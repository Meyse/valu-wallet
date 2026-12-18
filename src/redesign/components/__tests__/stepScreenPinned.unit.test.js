// StepScreen pinActions (Android QA 2026-12-15, a 360 x 640 dp phone): the actions are a bottom group
// under the scroll area, so they show without scrolling; without it they end the scrolling content.
import React from 'react';
import {ScrollView, Text} from 'react-native';
import {act, create} from 'react-test-renderer';

const mockUnregister = jest.fn();
const mockRegister = jest.fn(() => mockUnregister);

jest.mock('../Layout', () => ({
  BACK_LEFT_ANDROID: 20,
  BACK_SIZE: 48,
  FadeView: ({children}) => children,
  LogoTile: () => null,
  TopBar: () => null,
  useBottomActions: () => ({pad: 32, register: mockRegister}),
  useTopBarTop: () => 32,
}));

import StepScreen from '../StepScreen';
import {TextLink} from '../ValuButton';

const render = props => {
  let tree;
  act(() => {
    tree = create(<StepScreen title="Get your HumanPass" body="Body" actions={<Text testID="the-actions">Verify now</Text>} {...props} />);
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

// The bottom action area (Max, 2026-12-18): a text button under the filled button counts itself, so
// the area ends with it one row lower; a filled button alone does not (Layout.js, useBottomActions).
describe('StepScreen actions: the text button counts itself', () => {
  beforeEach(() => {
    mockRegister.mockClear();
    mockUnregister.mockClear();
  });

  it.each([true, false])('pinActions %s: a TextLink in the actions registers, and leaves on unmount', pinActions => {
    let tree;
    act(() => {
      tree = create(<StepScreen title="T" body="B" pinActions={pinActions} actions={<TextLink label="Do it later" onPress={() => {}} />} />);
    });
    expect(mockRegister).toHaveBeenCalledTimes(1);
    act(() => tree.unmount());
    expect(mockUnregister).toHaveBeenCalledTimes(1);
  });

  it('a filled button alone registers nothing', () => {
    render({pinActions: true});
    expect(mockRegister).not.toHaveBeenCalled();
  });

  it('a TextLink outside a bottom action area registers nothing', () => {
    act(() => {
      create(<TextLink label="Scan QR" onPress={() => {}} />);
    });
    expect(mockRegister).not.toHaveBeenCalled();
  });
});

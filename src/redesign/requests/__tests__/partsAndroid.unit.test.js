// The shared rows of the request sheets on Android (QA round 1): the ripple, a whole address, and names at the largest text.
import React from 'react';
import {Platform, StyleSheet, View} from 'react-native';
import {act, create} from 'react-test-renderer';

let mockStacked = false;
jest.mock('../../components/Text', () => ({...jest.requireActual('../../components/Text'), useStacked: () => mockStacked}));
jest.mock('../../components/Icon', () => () => null);
Platform.OS = 'android';
Platform.select = spec => ('android' in spec ? spec.android : spec.default);
const {Heading, InfoRow, RequesterPill, RowsCard} = require('../parts');
const {Text} = require('../../components/Text');

const flat = n => StyleSheet.flatten(n.props.style) ?? {};
const render = el => {
  let tree;
  act(() => {
    tree = create(el);
  });
  return tree.root;
};
// The view that a pressable part draws.
const drawn = (root, id) => root.findAll(n => typeof n.type === 'string' && n.props.testID === id)[0];
const ADDRESS = 'RWnhEfwfL3Vj9FD7eTdDusCEwFXwzTCyNS';
afterEach(() => (mockStacked = false));

it('the ripple of a row fills the card and is cut at its corners', () => {
  const root = render(<RowsCard testID="card"><InfoRow label="Pay with" value="VRSCTEST" onPress={() => {}} /></RowsCard>);
  const card = root.findAll(n => n.type === View && n.props.testID === 'card')[0];
  expect(flat(card)).toMatchObject({overflow: 'hidden', borderRadius: 24, paddingHorizontal: 16});
  expect(flat(drawn(root, 'request-row'))).toMatchObject({overflow: 'hidden', marginHorizontal: -16, paddingHorizontal: 16});
});

it('an address shows whole, not cut at the edge of the card; a hash is shortened', () => {
  const lines = sub => render(<InfoRow label="To your profile" value="Profile 3" sub={sub} />).findAllByType(Text).find(n => n.props.children === sub).props.numberOfLines;
  expect(lines(ADDRESS)).toBeUndefined();
  expect(lines('ab'.repeat(32))).toBe(1);
});

it('large text: the marks leave the line of the name', () => {
  // The column that holds the name: beside it only the picture.
  const beside = () => drawn(render(<RequesterPill name="TestBob.antafri.VRSCTEST@" onPress={() => {}} />), 'request-requester').children.length;
  const normal = beside();
  mockStacked = true;
  expect(beside()).toBeLessThan(normal);
});

it('a name in the heading breaks at its dots, and a screen reader hears it plain', () => {
  const title = render(<Heading title="Request: Connect chat.VRSCTEST@" />).findByType(Text);
  expect(title.props.children).toBe('Request: Connect chat.\u200bVRSCTEST@');
  expect(title.props.accessibilityLabel).toBe('Request: Connect chat.VRSCTEST@');
});

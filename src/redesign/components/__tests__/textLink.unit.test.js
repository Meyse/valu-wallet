// The text button (DESIGN.md, Text button; Max 2026-12-15): native, no underline, app-wide. iOS: a
// plain borderless button that dims while pressed; it hugs its label in a 44 pt touch area.
import React from 'react';
import {StyleSheet} from 'react-native';
import {act, create} from 'react-test-renderer';
import {TextLink, TEXT_LINK_HEIGHT} from '../ValuButton';

describe('TextLink', () => {
  it('has no underline, no fill, a button role and a 44 pt touch area; it dims while pressed (iOS)', () => {
    const onPress = jest.fn();
    let tree;
    act(() => {
      tree = create(<TextLink label="Wallet recovery" onPress={onPress} testID="link" />);
    });
    const pressable = tree.root.findAll(n => n.props.testID === 'link' && typeof n.props.style === 'function')[0];
    expect(pressable.props.accessibilityRole).toBe('button');
    expect(pressable.props.accessibilityLabel).toBe('Wallet recovery');
    const rest = StyleSheet.flatten(pressable.props.style({pressed: false}));
    expect(rest.minHeight).toBe(TEXT_LINK_HEIGHT);
    expect(rest.backgroundColor).toBeUndefined();
    expect(StyleSheet.flatten(pressable.props.style({pressed: true})).opacity).toBe(0.3);
    const label = tree.root.findAll(n => n.props.children === 'Wallet recovery' && n.props.style)[0];
    expect(StyleSheet.flatten(label.props.style).textDecorationLine).toBeUndefined();
    act(() => pressable.props.onPress());
    expect(onPress).toHaveBeenCalled();
  });
});

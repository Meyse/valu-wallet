// The colours of the redesign follow the phone's appearance setting, or the Appearance setting of
// the app (appearanceMode.js, which gives the whole app that style). DESIGN.md, Light set.
//   const styles = useStyles();   from `const useStyles = themedStyles(colors => ({...}))`
//   const colors = useColors();   for a colour in JSX
// Both are hooks on the live setting: a change while the app runs renders the open screen again
// and keeps its state. Nothing is mounted again.
import React, {createContext, useContext} from 'react';
import {Appearance, StyleSheet, useColorScheme} from 'react-native';
import {palettes} from './tokens';

// 'page', or 'sheet' for the content of a sheet: in the light set a sheet is white, so its cards and
// fields are grey. The two are the same in the dark set.
const LevelContext = createContext('page');

// Around the content of a sheet (components/Sheet.js, credentials/SheetScreen.js).
export const SheetColors = ({children}) => <LevelContext.Provider value="sheet">{children}</LevelContext.Provider>;

// 'dark' or 'light'. No setting on the phone ("unspecified") is light, as on both systems.
export const useScheme = () => (useColorScheme() === 'dark' ? 'dark' : 'light');

// level: only for a component that draws the sheet itself (it is outside its own SheetColors).
export function useColors(level) {
  const around = useContext(LevelContext);
  return palettes[useScheme()][level ?? around];
}

// Outside a component, for a system screen that opens now (the photo crop): it does not follow a
// later change.
export const currentTheme = () => {
  const scheme = Appearance.getColorScheme() === 'dark' ? 'dark' : 'light';
  return {scheme, colors: palettes[scheme].page};
};

// make(colors) runs once per palette. The hook takes the same `level` as useColors.
export function themedStyles(make) {
  const made = new Map();
  return function useThemedStyles(level) {
    const colors = useColors(level);
    if (!made.has(colors)) made.set(colors, StyleSheet.create(make(colors)));
    return made.get(colors);
  };
}

// Android and iOS status bar icons on a page of this theme.
export const useBarStyle = () => (useScheme() === 'dark' ? 'light-content' : 'dark-content');

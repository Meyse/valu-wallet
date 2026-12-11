// Space a tab screen keeps free under its content so the last row clears the tab bar.
import {Platform} from 'react-native';

// Android: the Material 3 navigation bar (AndroidTabBar.js) is 80 high and part of the layout.
// The content ends above it; a tab screen keeps only a 32 gap under its last row.
export const ANDROID_TAB_BAR_HEIGHT = 80;
// The part of the window height that the tab bar takes from a tab screen.
export const TAB_BAR_IN_LAYOUT = Platform.OS === 'android' ? ANDROID_TAB_BAR_HEIGHT : 0;
// iOS: the system Liquid Glass bar floats over the content; 62 high in Paper (R16) plus its gap,
// plus 24 so the last row scrolls fully clear of the bar, not only to its edge.
export const TAB_BAR_CLEARANCE = Platform.OS === 'android' ? 32 : 62 + 32 + 24;

// A container for controls that float over a scroll view (the top row of a full-height sheet).
// iOS 26 and later: the native view ValuScrollEdgeBar (ios/verusMobile/ValuScrollEdgeBar.m) tells
// UIKit that its children overlay the scroll view, so the system draws its scroll edge effect (a
// soft blur and fade) under them. Before iOS 26 there is no such effect: the caller keeps the row
// above the scroll view (SCROLL_EDGE is false).
import {Platform, View, requireNativeComponent} from 'react-native';

export const SCROLL_EDGE = parseInt(Platform.Version, 10) >= 26;

export default SCROLL_EDGE ? requireNativeComponent('ValuScrollEdgeBar') : View;

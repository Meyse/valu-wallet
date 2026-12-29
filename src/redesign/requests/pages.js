// The pages one level down inside a request sheet (never a sheet on a sheet; DESIGN.md, "Share
// Request"). iOS 26 and later: a native stack inside the sheet (the system bar, its back button, the
// slide and the edge swipe). Android and iOS 15.1 to 18: the content of the sheet changes in place,
// the close button becomes a back button, and Android Back returns to the first page.
import React, {createContext, useContext} from 'react';
import {NavigationContext} from '@react-navigation/native';
import {createNativeStackNavigator} from '@react-navigation/native-stack';
import {SYSTEM_BAR} from '../components/nativeSheet';
import {type} from '../theme/tokens';
import {useColors} from '../theme/theme';

// The bar is clear: the content scrolls behind it and the system draws its scroll edge effect (as
// the other full-height sheets, home/HomeShell.js). Each page has the sheet colour, so a page never
// shows the one under it while it slides.
// The title and the back button (chevron only) are set from the first frame of the slide.
const pageOptions = colors => ({
  headerShown: true,
  headerTransparent: true,
  headerShadowVisible: false,
  title: '',
  headerTitleStyle: {fontFamily: type.label.fontFamily, fontSize: type.label.fontSize, fontWeight: '600', color: colors.text},
  headerTintColor: colors.text,
  headerBackButtonDisplayMode: 'minimal',
  contentStyle: {backgroundColor: colors.sheetTall},
});

// Called once per sheet, at module level. prefix: the start of the route names. titles: {page: title or
// null}; the first page is `main`. Returns {stacked, Pages, open, back}:
//   stacked: true when the pages are a native stack (iOS 26 and later).
//   <Pages render={(name, navigation) => element} view={name} />: with a stack every page renders by
//     itself (navigation: the stack's); else only the page `view` renders (navigation: null).
//   open(name, navigation, setView), back(navigation, setView): move between the pages in both forms.
export function createSheetPages(prefix, titles) {
  const Stack = SYSTEM_BAR ? createNativeStackNavigator() : null;
  const RenderContext = createContext(null);
  const names = Object.keys(titles);
  const routeOf = name => `${prefix}${name.charAt(0).toUpperCase()}${name.slice(1)}`;
  const screens = names.map(name => {
    function Page() {
      const render = useContext(RenderContext);
      const navigation = useContext(NavigationContext);
      return render ? render(name, navigation) : null;
    }
    return {name, Page, options: titles[name] ? {title: titles[name]} : undefined};
  });
  function Pages({render, view}) {
    const colors = useColors('sheet');
    if (!Stack) return render(view, null);
    return (
      <RenderContext.Provider value={render}>
        <Stack.Navigator screenOptions={pageOptions(colors)}>
          {screens.map(({name, Page, options}) => (
            <Stack.Screen key={name} name={routeOf(name)} component={Page} options={options} />
          ))}
        </Stack.Navigator>
      </RenderContext.Provider>
    );
  }
  return {
    stacked: !!Stack,
    Pages,
    open: (name, navigation, setView) => (Stack && navigation ? navigation.navigate(routeOf(name)) : setView(name)),
    back: (navigation, setView) => (Stack && navigation ? navigation.goBack() : setView('main')),
  };
}

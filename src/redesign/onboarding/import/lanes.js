// The phrase screen and the key screen are two lanes of one import step: "Use a private key" and
// "Use words instead" switch between them. When the other lane is the screen before, the switch goes
// back to it (with the new params), so Back never walks phrase, key, phrase. Else it opens on top,
// and Back returns to the lane the user came from (and from there to the import sheet).
export function switchLane(navigation, route, params) {
  const routes = navigation.getState?.()?.routes ?? [];
  if (routes.length >= 2 && routes[routes.length - 2].name === route) navigation.popTo(route, params);
  else navigation.navigate(route, params);
}

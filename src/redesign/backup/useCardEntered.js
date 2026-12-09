// The card of this screen (a stack card of its parent navigator) has ended its transition in.
// A sheet takes a picture of the Home shell root when it opens (Sheet.js); a picture while the card
// still moves can make UIKit fail (UIViewControllerHierarchyInconsistency). So a sheet waits for this.
// @react-navigation/stack (Card.tsx, maybeAnimate) starts the first animation of a card two frames
// after its mount, and ends it with onOpen, which emits `transitionEnd` with closing false
// (CardContainer.tsx, handleOpen). A card without animation goes the same way: `animate` calls
// onFinish -> onOpen at once, after the same two frames. So the opening transitionEnd is the only
// signal, with no frame count and no timer. The listener is added in this effect, which runs before
// the effect of the Card (a parent) that schedules the animation, so the event cannot come before it.
import {useEffect, useState} from 'react';

export function useCardEntered(navigation) {
  const [entered, setEntered] = useState(false);
  useEffect(
    () =>
      navigation.addListener('transitionEnd', e => {
        if (e?.data?.closing === false) setEntered(true);
      }),
    [navigation],
  );
  return entered;
}

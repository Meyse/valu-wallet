// ValuScrollEdgeBar: a plain container for controls that float over a scroll view (the top row of
// a full-height sheet). On iOS 26 and later it tells UIKit that its children overlay the scroll
// view at the top edge, so the system draws its scroll edge effect (soft blur and fade) under them.
// Before iOS 26 it is a plain view.
#import <React/RCTView.h>
#import <React/RCTViewManager.h>
#import <UIKit/UIKit.h>

@interface ValuScrollEdgeBarView : RCTView
@end

@implementation ValuScrollEdgeBarView {
  id _interaction;
}

// The first scroll view next to this view or next to one of its ancestors (not inside this view).
- (UIScrollView *)findScrollView
{
  UIView *from = self;
  UIView *parent = self.superview;
  for (int depth = 0; parent != nil && depth < 4; depth++) {
    for (UIView *sibling in parent.subviews) {
      if (sibling == from) continue;
      UIScrollView *found = [self scrollViewIn:sibling depth:0];
      if (found != nil) return found;
    }
    from = parent;
    parent = parent.superview;
  }
  return nil;
}

- (UIScrollView *)scrollViewIn:(UIView *)view depth:(int)depth
{
  if ([view isKindOfClass:[UIScrollView class]]) return (UIScrollView *)view;
  if (depth >= 3) return nil;
  for (UIView *child in view.subviews) {
    UIScrollView *found = [self scrollViewIn:child depth:depth + 1];
    if (found != nil) return found;
  }
  return nil;
}

- (void)attach
{
  if (@available(iOS 26.0, *)) {
    if (self.window == nil) return;
    UIScrollEdgeElementContainerInteraction *interaction = _interaction;
    if (interaction == nil) {
      interaction = [UIScrollEdgeElementContainerInteraction new];
      interaction.edge = UIRectEdgeTop;
      [self addInteraction:interaction];
      _interaction = interaction;
    }
    if (interaction.scrollView == nil) interaction.scrollView = [self findScrollView];
  }
}

- (void)didMoveToWindow
{
  [super didMoveToWindow];
  [self attach];
}

- (void)layoutSubviews
{
  [super layoutSubviews];
  [self attach];
}

// Touches between the controls go to the scroll view below.
- (UIView *)hitTest:(CGPoint)point withEvent:(UIEvent *)event
{
  UIView *hit = [super hitTest:point withEvent:event];
  return hit == self ? nil : hit;
}

@end

@interface ValuScrollEdgeBar : RCTViewManager
@end

@implementation ValuScrollEdgeBar

RCT_EXPORT_MODULE()

- (UIView *)view
{
  return [ValuScrollEdgeBarView new];
}

@end

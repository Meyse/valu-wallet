#import "SceneDelegate.h"
#import "AppDelegate.h"

#import <React/RCTBridgeModule.h>
#import <React/RCTLinkingManager.h>

// App switcher cover (lock screen report, cover version 6, Max 2026-12-16). Native, because a cover
// drawn by JS came too late: iOS shows the app card as soon as the app resigns active, before a JS
// render lands (Max's iPhone, 2026-12-16). JS sets two flags through ValuAppCover:
// enabled (the new design is on) and promptOpen (a Face ID or passcode prompt of the app is open:
// iOS also resigns the app for it, and the screen behind the prompt must not change).
static BOOL gCoverEnabled = NO;
static BOOL gPromptOpen = NO;

@interface ValuAppCover : NSObject <RCTBridgeModule>
@end

@implementation ValuAppCover

RCT_EXPORT_MODULE();

+ (BOOL)requiresMainQueueSetup
{
  return NO;
}

RCT_EXPORT_METHOD(setEnabled:(BOOL)enabled)
{
  dispatch_async(dispatch_get_main_queue(), ^{
    gCoverEnabled = enabled;
  });
}

RCT_EXPORT_METHOD(setPromptOpen:(BOOL)open)
{
  dispatch_async(dispatch_get_main_queue(), ^{
    gPromptOpen = open;
  });
}

@end

// The Appearance setting of the app: "system" (as the phone), "light" or "dark". JS side:
// src/redesign/theme/appearanceMode.js. The window has the style, so all in it follows: the colours
// (React Native reports the change to JS), the keyboard, sheets, alerts and the app switcher cover.
static NSString *const kAppearanceKey = @"valu.appearance.mode";

static NSString *storedAppearance(void)
{
  return [NSUserDefaults.standardUserDefaults stringForKey:kAppearanceKey] ?: @"system";
}

static UIUserInterfaceStyle appearanceStyle(NSString *mode)
{
  if ([mode isEqualToString:@"dark"]) return UIUserInterfaceStyleDark;
  if ([mode isEqualToString:@"light"]) return UIUserInterfaceStyleLight;
  return UIUserInterfaceStyleUnspecified;
}

@interface ValuAppearance : NSObject <RCTBridgeModule>
@end

@implementation ValuAppearance

RCT_EXPORT_MODULE();

+ (BOOL)requiresMainQueueSetup
{
  return NO;
}

- (NSDictionary *)constantsToExport
{
  return @{@"mode" : storedAppearance()};
}

RCT_EXPORT_METHOD(setMode:(NSString *)mode)
{
  [NSUserDefaults.standardUserDefaults setObject:mode forKey:kAppearanceKey];
  dispatch_async(dispatch_get_main_queue(), ^{
    UIApplication.sharedApplication.delegate.window.overrideUserInterfaceStyle = appearanceStyle(mode);
  });
}

@end

@interface SceneDelegate ()
@property (nonatomic, strong) UIView *cover;
@end

@implementation SceneDelegate

- (void)scene:(UIScene *)scene
    willConnectToSession:(UISceneSession *)session
                 options:(UISceneConnectionOptions *)connectionOptions
{
  if (![scene isKindOfClass:[UIWindowScene class]]) {
    return;
  }

  AppDelegate *appDelegate = (AppDelegate *)UIApplication.sharedApplication.delegate;
  UIWindowScene *windowScene = (UIWindowScene *)scene;

  // Reconnecting a scene must not mount a second copy of the React application.
  if (appDelegate.window.rootViewController != nil) {
    self.window = appDelegate.window;
    self.window.windowScene = windowScene;
    [self.window makeKeyAndVisible];
    [self scene:scene openURLContexts:connectionOptions.URLContexts];
    for (NSUserActivity *activity in connectionOptions.userActivities) {
      [self scene:scene continueUserActivity:activity];
    }
    return;
  }

  NSMutableDictionary *launchOptions =
      [appDelegate.initialLaunchOptions mutableCopy] ?: [NSMutableDictionary new];
  UIOpenURLContext *urlContext = connectionOptions.URLContexts.anyObject;
  if (urlContext != nil) {
    launchOptions[UIApplicationLaunchOptionsURLKey] = urlContext.URL;
    if (urlContext.options.sourceApplication != nil) {
      launchOptions[UIApplicationLaunchOptionsSourceApplicationKey] = urlContext.options.sourceApplication;
    }
    if (urlContext.options.annotation != nil) {
      launchOptions[UIApplicationLaunchOptionsAnnotationKey] = urlContext.options.annotation;
    }
  }
  for (NSUserActivity *activity in connectionOptions.userActivities) {
    if ([activity.activityType isEqualToString:NSUserActivityTypeBrowsingWeb]) {
      launchOptions[UIApplicationLaunchOptionsUserActivityDictionaryKey] = @{
        UIApplicationLaunchOptionsUserActivityTypeKey : activity.activityType,
        @"UIApplicationLaunchOptionsUserActivityKey" : activity
      };
      break;
    }
  }

  self.window = [[UIWindow alloc] initWithWindowScene:windowScene];
  // Before the first frame.
  self.window.overrideUserInterfaceStyle = appearanceStyle(storedAppearance());
  // Native modules, including Reanimated's keyboard observer, read this property.
  appDelegate.window = self.window;
  // Cold links must reach getInitialURL through the bridge's launch options,
  // before JS subscribes to URL events. Do not emit them a second time here.
  UIView *rootView = [appDelegate.rootViewFactory viewWithModuleName:appDelegate.moduleName
                                                 initialProperties:appDelegate.initialProps
                                                     launchOptions:launchOptions];
  // The splash colour, as the launch screen: no other colour before the first JS frame.
  UIColor *splash = [UIColor colorNamed:@"SplashBackground"];
  rootView.backgroundColor = splash;
  self.window.backgroundColor = splash;
  UIViewController *rootViewController = [appDelegate createRootViewController];
  [appDelegate setRootView:rootView toRootViewController:rootViewController];
  self.window.rootViewController = rootViewController;
  [self.window makeKeyAndVisible];
}

- (void)scene:(UIScene *)scene openURLContexts:(NSSet<UIOpenURLContext *> *)URLContexts
{
  // React Native 0.88: the AppDelegate methods of RCTLinkingManager (application:openURL:options:,
  // application:continueUserActivity:...) return NO and emit nothing in a scene app. Use the scene methods.
  // The scene method emits only the first URL of a set, so pass each context on its own, as before.
  for (UIOpenURLContext *context in URLContexts) {
    [RCTLinkingManager scene:scene openURLContexts:[NSSet setWithObject:context]];
  }
}

- (void)scene:(UIScene *)scene continueUserActivity:(NSUserActivity *)userActivity
{
  [RCTLinkingManager scene:scene continueUserActivity:userActivity];
}

// The picture (Images.xcassets/AppSwitcherCover: Home hexagons under the start screen glow) and an
// 80 pt glass circle with a lock in the middle.
- (UIView *)makeCover
{
  UIView *cover = [[UIView alloc] initWithFrame:self.window.bounds];
  cover.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
  // The colours and the picture have a dark and a light form in Images.xcassets; the cover takes the
  // one of the phone, also when the setting changes while it is up.
  cover.backgroundColor = [UIColor colorNamed:@"SplashBackground"];
  UIImageView *picture = [[UIImageView alloc] initWithFrame:cover.bounds];
  picture.image = [UIImage imageNamed:@"AppSwitcherCover"];
  picture.contentMode = UIViewContentModeScaleAspectFill;
  picture.clipsToBounds = YES;
  picture.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
  [cover addSubview:picture];

  UIView *circle = [[UIView alloc] initWithFrame:CGRectMake(0, 0, 80, 80)];
  circle.center = CGPointMake(CGRectGetMidX(cover.bounds), CGRectGetMidY(cover.bounds));
  circle.autoresizingMask = UIViewAutoresizingFlexibleLeftMargin | UIViewAutoresizingFlexibleRightMargin |
                            UIViewAutoresizingFlexibleTopMargin | UIViewAutoresizingFlexibleBottomMargin;
  circle.layer.cornerRadius = 40;
  circle.backgroundColor = [UIColor colorNamed:@"CoverDisc"];
  circle.layer.borderWidth = 1;
  circle.layer.borderColor = [UIColor colorWithWhite:1 alpha:0x2E / 255.0].CGColor;
  UIImageSymbolConfiguration *config = [UIImageSymbolConfiguration configurationWithPointSize:28
                                                                                       weight:UIImageSymbolWeightRegular];
  UIImageView *lock = [[UIImageView alloc] initWithImage:[UIImage systemImageNamed:@"lock" withConfiguration:config]];
  lock.tintColor = [UIColor colorNamed:@"CoverLock"];
  lock.center = CGPointMake(40, 40);
  [circle addSubview:lock];
  [cover addSubview:circle];
  cover.accessibilityElementsHidden = YES;
  return cover;
}

- (void)showCover
{
  if (!gCoverEnabled || self.window == nil) return;
  if (self.cover == nil) self.cover = [self makeCover];
  [self.cover.layer removeAllAnimations];
  self.cover.alpha = 1;
  self.cover.frame = self.window.bounds;
  if (self.cover.superview != self.window) [self.window addSubview:self.cover];
  [self.window bringSubviewToFront:self.cover];
}

- (void)sceneWillResignActive:(UIScene *)scene
{
  if (!gPromptOpen) [self showCover];
}

- (void)sceneDidEnterBackground:(UIScene *)scene
{
  // Leaving the app hides it also when a prompt was open.
  [self showCover];
}

- (void)sceneDidBecomeActive:(UIScene *)scene
{
  UIView *cover = self.cover;
  if (cover.superview == nil) return;
  [UIView animateWithDuration:0.15
      animations:^{
        cover.alpha = 0;
      }
      completion:^(BOOL finished) {
        if (finished) [cover removeFromSuperview];
      }];
}

- (void)windowScene:(UIWindowScene *)windowScene
    didUpdateCoordinateSpace:(id<UICoordinateSpace>)previousCoordinateSpace
        interfaceOrientation:(UIInterfaceOrientation)previousInterfaceOrientation
             traitCollection:(UITraitCollection *)previousTraitCollection
{
  // React Native 0.77's RCTAppDelegate posted its dimension-change notification here. From 0.81,
  // RCTAppDelegate has no such method (RCTDeviceInfo observes the window frame itself), and an
  // unguarded call crashes at launch with "unrecognized selector".
  id<UIWindowSceneDelegate> appDelegate = (id<UIWindowSceneDelegate>)UIApplication.sharedApplication.delegate;
  if ([appDelegate respondsToSelector:_cmd]) {
    [appDelegate windowScene:windowScene
        didUpdateCoordinateSpace:previousCoordinateSpace
            interfaceOrientation:previousInterfaceOrientation
                 traitCollection:previousTraitCollection];
  }
}

@end

package com.valumobile;
// Updated: Align getMainComponentName with JS app name in app.json ("valumobile")

import android.content.res.Configuration;
import android.graphics.Color;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowManager;

import androidx.core.view.WindowCompat;
import com.facebook.react.ReactActivity;
import com.facebook.react.ReactActivityDelegate;
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint;
import com.facebook.react.defaults.DefaultReactActivityDelegate;
import com.facebook.react.views.view.WindowUtilKt;

public class MainActivity extends ReactActivity {

  // Android 16+: the back gesture preview of the Home stack pages (ValuPredictiveBack.kt). Null
  // elsewhere: Back is React Native's own path, unchanged.
  private PredictiveBackCallback mPredictiveBack;

  @Override
  protected void onCreate(Bundle savedInstanceState) {
    // Let React recreate screens instead of restoring detached native fragments.
    super.onCreate(null);
    keepTranslucentStatusBar();
    // Added after React Native's callback (ReactActivity.onCreate), so it is asked first while
    // it is enabled. It is disabled unless JS asks for a preview.
    if (PredictiveBackCallback.isSupported(this)) {
      mPredictiveBack = new PredictiveBackCallback(this);
      getOnBackPressedDispatcher().addCallback(this, mPredictiveBack);
      PredictiveBack.attachCallback(mPredictiveBack);
    }
  }

  @Override
  protected void onPause() {
    if (mPredictiveBack != null) mPredictiveBack.abort();
    super.onPause();
  }

  @Override
  protected void onDestroy() {
    if (mPredictiveBack != null) PredictiveBack.detachCallback(mPredictiveBack);
    super.onDestroy();
  }

  /**
   * JS found nothing to go back to (Back on Home): the system default, as before. The preview
   * callback is off meanwhile, so the dispatcher does not hand this Back to JS again.
   */
  @Override
  public void invokeDefaultOnBackPressed() {
    if (mPredictiveBack == null) {
      super.invokeDefaultOnBackPressed();
      return;
    }
    mPredictiveBack.runDisabled(super::invokeDefaultOnBackPressed);
  }

  /**
   * The phone changed between light and dark while the app runs. The activity stays (uiMode is in
   * configChanges), so the icons of the navigation bar, which React Native sets once in onCreate
   * (WindowUtil.enableEdgeToEdge), are set again here. JS sets the status bar icons.
   */
  @Override
  public void onConfigurationChanged(Configuration newConfig) {
    super.onConfigurationChanged(newConfig);
    if (!WindowUtilKt.isEdgeToEdgeFeatureFlagOn()) {
      return;
    }
    boolean night =
        (newConfig.uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView())
        .setAppearanceLightNavigationBars(!night);
  }

  /**
   * The app draws under a transparent status bar on every Android version. Android 15 and 16 do
   * this through edge-to-edge. Up to React Native 0.86 the app set it on older versions with
   * {@code <StatusBar translucent backgroundColor="transparent">}; React Native 0.87 removed both
   * props. This applies the same window settings the old StatusBarModule applied.
   */
  @SuppressWarnings("deprecation")
  private void keepTranslucentStatusBar() {
    if (WindowUtilKt.isEdgeToEdgeFeatureFlagOn()) {
      return;
    }
    Window window = getWindow();
    window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
    window.setStatusBarColor(Color.TRANSPARENT);
    View decorView = window.getDecorView();
    decorView.setOnApplyWindowInsetsListener(
        (v, insets) -> {
          WindowInsets defaultInsets = v.onApplyWindowInsets(insets);
          return defaultInsets.replaceSystemWindowInsets(
              defaultInsets.getSystemWindowInsetLeft(),
              0,
              defaultInsets.getSystemWindowInsetRight(),
              defaultInsets.getSystemWindowInsetBottom());
        });
    decorView.requestApplyInsets();
  }

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  @Override
  protected String getMainComponentName() {
    return "valumobile";
  }

  /**
   * Returns the instance of the {@link ReactActivityDelegate}. Here we use a util class {@link
   * DefaultReactActivityDelegate} which allows you to easily enable Fabric and Concurrent React
   * (aka React 18) with two boolean flags.
   */
  @Override
  protected ReactActivityDelegate createReactActivityDelegate() {
    return new DefaultReactActivityDelegate(
        this,
        getMainComponentName(),
        // If you opted-in for the New Architecture, we enable the Fabric Renderer.
        DefaultNewArchitectureEntryPoint.getFabricEnabled()
        );
  }
}

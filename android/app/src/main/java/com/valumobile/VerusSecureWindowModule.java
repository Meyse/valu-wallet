package com.valumobile;

import android.app.Activity;
import android.os.Build;
import android.view.Window;
import android.view.WindowManager;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.UiThreadUtil;

// FLAG_SECURE for the screens that show recovery words or a private key: the window then shows
// no content in Recents, and screenshots and screen recordings of it are blocked.
public class VerusSecureWindowModule extends ReactContextBaseJavaModule {
  VerusSecureWindowModule(ReactApplicationContext reactContext) {
    super(reactContext);
  }

  @Override
  public String getName() {
    return "VerusSecureWindow";
  }

  @ReactMethod
  public void setSecure(boolean secure) {
    final Activity activity = getCurrentActivity();
    if (activity == null) return;

    UiThreadUtil.runOnUiThread(
        () -> {
          if (secure) {
            activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
          } else {
            activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
          }
        });
  }

  // The keyboard mode the manifest set (adjustPan, for the old UI), kept while a redesign screen
  // uses adjustNothing; -1 when nothing is kept.
  private int keptAdjust = -1;

  // Redesign dense screens lift the button and the fields above the keyboard themselves
  // (KeyboardAvoidingView padding and a scroll to the focused field). With adjustPan the window
  // also pans, so the top bar left the screen and the button covered the next field (Android 16).
  // on = adjustNothing while such a screen has focus; off = back to the kept mode.
  // API 30 and later only: before that, React Native sees the keyboard only through a window resize
  // or pan, so with adjustNothing the padding would not lift the button.
  @ReactMethod
  public void setAdjustNothing(boolean on) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return;
    final Activity activity = getCurrentActivity();
    if (activity == null) return;

    UiThreadUtil.runOnUiThread(
        () -> {
          Window window = activity.getWindow();
          int mode = window.getAttributes().softInputMode;
          int state = mode & WindowManager.LayoutParams.SOFT_INPUT_MASK_STATE;
          int adjust = mode & WindowManager.LayoutParams.SOFT_INPUT_MASK_ADJUST;
          if (on) {
            if (adjust != WindowManager.LayoutParams.SOFT_INPUT_ADJUST_NOTHING) keptAdjust = adjust;
            window.setSoftInputMode(state | WindowManager.LayoutParams.SOFT_INPUT_ADJUST_NOTHING);
          } else if (keptAdjust >= 0) {
            window.setSoftInputMode(state | keptAdjust);
            keptAdjust = -1;
          }
        });
  }
}

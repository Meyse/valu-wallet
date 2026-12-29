package com.valumobile;

import android.app.UiModeManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import androidx.appcompat.app.AppCompatDelegate;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.UiThreadUtil;
import java.util.Collections;
import java.util.Map;

/**
 * The Appearance setting of the app: "system" (as the phone), "light" or "dark". JS side:
 * src/redesign/theme/appearanceMode.js.
 */
public class ValuAppearanceModule extends ReactContextBaseJavaModule {
  private static final String SYSTEM = "system";
  private static final String KEY = "mode";

  ValuAppearanceModule(ReactApplicationContext reactContext) {
    super(reactContext);
  }

  private static SharedPreferences preferences(Context context) {
    return context.getSharedPreferences("valu.appearance", Context.MODE_PRIVATE);
  }

  private static String storedMode(Context context) {
    return preferences(context).getString(KEY, SYSTEM);
  }

  /** At the app start, before the first activity. With no choice stored the app follows the phone. */
  static void applyStored(Context context) {
    String mode = storedMode(context);
    if (!SYSTEM.equals(mode)) apply(context, mode);
  }

  /**
   * Android 12 and later: the system keeps the style for this app, so its launch screen has it too.
   * Before that: AppCompat, for this process (MainApplication sets it again at each start).
   */
  private static void apply(Context context, String mode) {
    boolean dark = "dark".equals(mode);
    boolean light = "light".equals(mode);
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      context
          .getSystemService(UiModeManager.class)
          .setApplicationNightMode(
              dark
                  ? UiModeManager.MODE_NIGHT_YES
                  : light ? UiModeManager.MODE_NIGHT_NO : UiModeManager.MODE_NIGHT_AUTO);
      return;
    }
    AppCompatDelegate.setDefaultNightMode(
        dark
            ? AppCompatDelegate.MODE_NIGHT_YES
            : light
                ? AppCompatDelegate.MODE_NIGHT_NO
                : AppCompatDelegate.MODE_NIGHT_FOLLOW_SYSTEM);
  }

  @Override
  public String getName() {
    return "ValuAppearance";
  }

  @Override
  public Map<String, Object> getConstants() {
    return Collections.singletonMap(KEY, storedMode(getReactApplicationContext()));
  }

  @ReactMethod
  public void setMode(String mode) {
    Context context = getReactApplicationContext();
    preferences(context).edit().putString(KEY, mode).apply();
    UiThreadUtil.runOnUiThread(() -> apply(context, mode));
  }
}

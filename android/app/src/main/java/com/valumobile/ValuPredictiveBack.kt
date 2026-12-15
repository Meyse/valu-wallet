package com.valumobile

import android.os.Build
import android.view.View
import androidx.activity.BackEventCompat
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.uimanager.ViewManager
import java.lang.ref.WeakReference

// Android predictive back for the pages of the new Home stack (DESIGN.md, Platform: Android,
// Back gesture). JS (src/redesign/components/predictiveBack.js) draws the preview.
//
// React Native keeps one androidx back callback (ReactActivity, Android 16+ with target SDK 36)
// and gives JS only the release (`hardwareBackPress`). This callback sits above it and is enabled
// only while JS says a preview applies (a pushed page of the Home stack, nothing in front). It then
// reports the gesture to JS (start, progress, cancel, commit) and, on the release, runs the same
// back path as React Native's callback: ReactActivity.onBackPressed, so JS `hardwareBackPress`
// decides what Back does, exactly as without this callback. When it is disabled, nothing changes.
//
// Threads: the callback runs on the main thread. JS calls setActive on the native modules thread;
// the value is moved to the main thread. The enabled state never changes during a gesture (androidx
// would route the rest of that gesture to another callback): a change waits for the gesture's end.

/** The gesture side, on the main thread. Installed by MainActivity on Android 16+ only. */
class PredictiveBackCallback(private val activity: ComponentActivity) : OnBackPressedCallback(false) {
  private var wanted = false
  private var inGesture = false
  // True while this callback runs React Native's back path itself (see commit).
  private var passing = false

  fun setWanted(value: Boolean) {
    wanted = value
    if (!inGesture && !passing) isEnabled = value
  }

  override fun handleOnBackStarted(backEvent: BackEventCompat) {
    // A gesture that never ended (the system sent no cancel or release) ends here first.
    if (inGesture) PredictiveBack.emit("cancel", null)
    inGesture = true
    PredictiveBack.emit("start", backEvent, activity.window.decorView)
  }

  override fun handleOnBackProgressed(backEvent: BackEventCompat) {
    if (inGesture) PredictiveBack.emit("progress", backEvent, activity.window.decorView)
  }

  override fun handleOnBackCancelled() {
    if (inGesture) PredictiveBack.emit("cancel", null)
    inGesture = false
    isEnabled = wanted
  }

  // The release, or Back without a gesture (three-button navigation, a key): at once, through the
  // back path React Native's own callback runs. This callback is off meanwhile, so a fallback
  // (no React instance) or JS invokeDefaultOnBackPressed reaches React Native's callback and the
  // system default, never this one again.
  override fun handleOnBackPressed() {
    PredictiveBack.emit("commit", null)
    inGesture = false
    passing = true
    isEnabled = false
    try {
      @Suppress("DEPRECATION")
      activity.onBackPressed()
    } finally {
      passing = false
      isEnabled = wanted
    }
  }

  /** The activity pauses: a gesture in progress ends for JS (the system cancels it too). */
  fun abort() {
    if (!inGesture) return
    inGesture = false
    PredictiveBack.emit("cancel", null)
    // A change JS asked for during the gesture applies now. A release or cancel of this gesture
    // that still comes runs as without a gesture (handleOnBackPressed: React Native's path).
    if (!passing) isEnabled = wanted
  }

  /** Runs [block] with this callback off (React Native's default back: leave the app). */
  fun runDisabled(block: Runnable) {
    passing = true
    isEnabled = false
    try {
      block.run()
    } finally {
      passing = false
      // A gesture started on this callback keeps it until the gesture ends.
      isEnabled = inGesture || wanted
    }
  }

  companion object {
    /** Android 16+ and target SDK 36: the condition under which React Native registers its own back
     * callback and the system reports back progress to it. Elsewhere nothing is installed. */
    @JvmStatic
    fun isSupported(activity: ComponentActivity): Boolean =
      Build.VERSION.SDK_INT >= 36 && activity.applicationInfo.targetSdkVersion >= 36
  }
}

/** The link between the module (JS) and the callback (activity). */
object PredictiveBack {
  const val EVENT = "ValuPredictiveBack"

  @Volatile private var context: WeakReference<ReactApplicationContext>? = null
  // Main thread only.
  private var callback: WeakReference<PredictiveBackCallback>? = null
  private var wanted = false

  fun attachContext(reactContext: ReactApplicationContext) {
    context = WeakReference(reactContext)
  }

  fun detachContext(reactContext: ReactApplicationContext) {
    if (context?.get() === reactContext) context = null
    UiThreadUtil.runOnUiThread { setWanted(false) }
  }

  @JvmStatic
  fun attachCallback(value: PredictiveBackCallback) {
    UiThreadUtil.assertOnUiThread()
    callback = WeakReference(value)
    value.setWanted(wanted)
  }

  @JvmStatic
  fun detachCallback(value: PredictiveBackCallback) {
    UiThreadUtil.assertOnUiThread()
    if (callback?.get() === value) callback = null
  }

  fun setWanted(value: Boolean) {
    UiThreadUtil.assertOnUiThread()
    wanted = value
    callback?.get()?.setWanted(value)
  }

  fun emit(type: String, event: BackEventCompat?, window: View? = null) {
    val reactContext = context?.get() ?: return
    if (!reactContext.hasActiveReactInstance()) return
    val map = Arguments.createMap()
    map.putString("type", type)
    if (event != null) {
      map.putDouble("progress", event.progress.toDouble())
      val edge =
        when (event.swipeEdge) {
          BackEventCompat.EDGE_LEFT -> "left"
          BackEventCompat.EDGE_RIGHT -> "right"
          else -> "none"
        }
      map.putString("edge", edge)
      // The finger's travel from its edge as a fraction of the window width. `progress` is not that
      // (it runs about 0.87 of it), and the preview follows the travel (predictiveBack.js).
      val windowWidth = window?.width ?: 0
      if (windowWidth > 0 && edge != "none") {
        // In split screen touchX can come in display coordinates: out of range, it is tried again
        // minus the window's position; still out of range, no travel is sent and JS uses `progress`.
        val origin = IntArray(2).also { window?.getLocationOnScreen(it) }[0]
        val travel =
          listOf(event.touchX, event.touchX - origin)
            .map { (if (edge == "left") it else windowWidth - it) / windowWidth }
            .firstOrNull { it in 0f..1f }
        if (travel != null) map.putDouble("travel", travel.toDouble())
      }
      map.putDouble("y", event.touchY.toDouble())
    }
    reactContext.emitDeviceEvent(EVENT, map)
  }
}

class ValuPredictiveBackModule(reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  init {
    PredictiveBack.attachContext(reactContext)
  }

  override fun getName(): String = "ValuPredictiveBack"

  /** JS: true while a back gesture should preview (and report to JS); false gives Back as before. */
  @ReactMethod
  fun setActive(active: Boolean) {
    UiThreadUtil.runOnUiThread { PredictiveBack.setWanted(active) }
  }

  override fun invalidate() {
    PredictiveBack.detachContext(reactApplicationContext)
    super.invalidate()
  }
}

class ValuPredictiveBackPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(ValuPredictiveBackModule(reactContext))

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}

package com.valumobile

import android.app.Activity
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.util.Log
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.google.android.gms.auth.api.identity.AuthorizationRequest
import com.google.android.gms.auth.api.identity.AuthorizationResult
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailability
import com.google.android.gms.common.api.ApiException
import com.google.android.gms.common.api.Scope

// Access token for the Google Drive app data folder (cloud backup). It uses the Identity
// Services AuthorizationClient: the account picker and the consent screen show only when they are
// needed, and the wallet needs no Google sign-in. No client id is in the app: Google matches the
// Android OAuth client of the Cloud project by package name and signing SHA-1
// (src/utils/cloudBackup/config.js lists what the project needs).
//
// The token is returned to JS and is never logged or stored here. Reject codes:
// CANCELLED (the Google screen ended without OK: the user closed the picker or the consent screen,
// or Google refused, e.g. a signing SHA-1 that the Cloud project does not list), UNAVAILABLE
// (anything else). JS shows one neutral line for CANCELLED on Android.
// JS (libraryStore.js) shares one request between its callers. Log lines (tag ValuDriveAuth) say
// when a request opens and how it ends, never the token or the account.
class ValuDriveAuthModule(reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext), LifecycleEventListener {

  // The one open request. A new call replaces it (the old promise is rejected), so a request that
  // never ends cannot block the next try. Every path that settles it releases it first.
  @Volatile private var pending: Promise? = null
  private val main = Handler(Looper.getMainLooper())

  @Synchronized private fun open(promise: Promise): Promise? {
    val old = pending
    pending = promise
    return old
  }

  // True when [promise] was still the open request; it is released.
  @Synchronized private fun release(promise: Promise): Boolean {
    if (pending !== promise) return false
    pending = null
    return true
  }

  @Synchronized private fun releaseAny(): Promise? {
    val old = pending
    pending = null
    return old
  }

  private val listener =
    object : BaseActivityEventListener() {
      override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode != REQUEST_CODE) return
        val promise = releaseAny() ?: return
        if (resultCode != Activity.RESULT_OK || data == null) {
          // Codes only (never the token or the account). Without a device it is not known whether
          // Google puts a status on a refusal that tells it from a user cancel; this line shows it.
          Log.i(TAG, "token request cancelled: result $resultCode, status ${statusOf(activity, data)}")
          promise.reject(CANCELLED, "The Google screen ended without access")
          return
        }
        try {
          finish(Identity.getAuthorizationClient(activity).getAuthorizationResultFromIntent(data), promise)
        } catch (e: Exception) {
          Log.i(TAG, "token request failed after the consent screen")
          promise.reject(UNAVAILABLE, "Google did not give access")
        }
      }
    }

  init {
    reactContext.addActivityEventListener(listener)
    reactContext.addLifecycleEventListener(this)
  }

  override fun onHostResume() {}

  override fun onHostPause() {}

  // The activity is gone: its consent result cannot arrive.
  override fun onHostDestroy() {
    releaseAny()?.let {
      Log.i(TAG, "token request ended: activity destroyed")
      it.reject(UNAVAILABLE, "The app screen closed")
    }
  }

  override fun getName() = "ValuDriveAuth"

  @ReactMethod
  fun isAvailable(promise: Promise) {
    val status = GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(reactApplicationContext)
    promise.resolve(status == ConnectionResult.SUCCESS)
  }

  @ReactMethod
  fun getToken(scope: String, promise: Promise) {
    val activity = reactApplicationContext.currentActivity
    if (activity == null) {
      promise.reject(UNAVAILABLE, "No activity")
      return
    }
    open(promise)?.let {
      Log.i(TAG, "token request replaced by a new one")
      it.reject(UNAVAILABLE, "A newer request replaced this one")
    }
    Log.i(TAG, "token request opened")
    // Until a Google screen opens: Google must answer in time (no network can leave the task open).
    val timeout = Runnable {
      if (release(promise)) {
        Log.i(TAG, "token request timed out")
        promise.reject(UNAVAILABLE, "Google did not answer")
      }
    }
    main.postDelayed(timeout, AUTHORIZE_TIMEOUT_MS)
    val request = AuthorizationRequest.builder().setRequestedScopes(listOf(Scope(scope))).build()
    Identity.getAuthorizationClient(activity)
      .authorize(request)
      .addOnSuccessListener { result ->
        main.removeCallbacks(timeout)
        // Timed out or replaced: this answer has no caller.
        if (pending !== promise) return@addOnSuccessListener
        val intent = result.pendingIntent
        if (result.hasResolution() && intent != null) {
          // Stays open until onActivityResult (or onHostDestroy, or a newer call).
          try {
            Log.i(TAG, "token request: Google screen opened")
            activity.startIntentSenderForResult(intent.intentSender, REQUEST_CODE, null, 0, 0, 0, null)
          } catch (e: Exception) {
            if (release(promise)) {
              Log.i(TAG, "token request failed: no Google screen")
              promise.reject(UNAVAILABLE, "Could not open the Google consent screen")
            }
          }
        } else if (release(promise)) {
          finish(result, promise)
        }
      }
      .addOnFailureListener {
        main.removeCallbacks(timeout)
        if (release(promise)) {
          Log.i(TAG, "token request failed")
          promise.reject(UNAVAILABLE, "Google did not give access")
        }
      }
  }

  // The status code that Google put in a non-OK result, or "none". Reads no token or account.
  private fun statusOf(activity: Activity, data: Intent?): String {
    if (data == null) return "none"
    return try {
      Identity.getAuthorizationClient(activity).getAuthorizationResultFromIntent(data)
      "ok"
    } catch (e: ApiException) {
      e.statusCode.toString()
    } catch (e: Exception) {
      "unreadable"
    }
  }

  private fun finish(result: AuthorizationResult, promise: Promise) {
    val token = result.accessToken
    if (token.isNullOrEmpty()) {
      Log.i(TAG, "token request failed: no token")
      promise.reject(UNAVAILABLE, "Google gave no token")
    } else {
      Log.i(TAG, "token request done")
      promise.resolve(token)
    }
  }

  companion object {
    private const val TAG = "ValuDriveAuth"
    private const val AUTHORIZE_TIMEOUT_MS = 30_000L
    private const val REQUEST_CODE = 0x5641 // "VA"
    private const val CANCELLED = "CANCELLED"
    private const val UNAVAILABLE = "UNAVAILABLE"
  }
}

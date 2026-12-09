// Cloud backup settings: the feature flag and every account-specific value, in one place.
//
// With the flag off, or while an account value below is missing, the app shows the backup and
// import sheets without cloud (Paper "Alternative ... without cloud"), as before this feature.
//
// ACCOUNTS (plan B5). A platform without its account values still builds, but its store reports
// "unsupported" and the app shows the sheets without cloud.
//
// iOS (Apple team U5Y4ZSCF38, App ID com.arkeytyp.valumobile.app): DONE 2026-12-09.
//   1. Developer portal (done by Valu): iCloud on the App ID, container
//      iCloud.com.arkeytyp.valumobile.app, managed provisioning profiles with that container.
//   2. ios/verusMobile/verusMobile.entitlements: icloud-container-identifiers and
//      ubiquity-container-identifiers = [iCloud.com.arkeytyp.valumobile.app], icloud-services =
//      [CloudDocuments]. react-native-cloud-storage and ValuICloudStatus open the first (only)
//      ubiquity container, so keep this one container first in the list.
//   3. ios/verusMobile/Info.plist: NSUbiquitousContainers > iCloud.com.arkeytyp.valumobile.app >
//      NSUbiquitousContainerIsDocumentScopePublic = false (the file stays hidden in Files).
//   4. Here: ios.containerId.
//   Still open: a save and a restore against a real Apple Account on a device.
//
// Android (package com.valumobile): DONE 2026-12-09 (debug build).
//   1. Google Cloud project owned by Valu: enable the Google Drive API; consent screen; scope
//      https://www.googleapis.com/auth/drive.appdata; one Android OAuth client per signing key
//      (upload key, Play App Signing key, each developer debug key) with its SHA-1; test users.
//   2. Here: android.driveReady = true. No client id goes into the app: Google matches the
//      Android OAuth client by package name and signing SHA-1.
//   Done: steps 1 and 2; a debug build saved and restored on the real Drive (2026-12-09).
//   Still open: a test of a release build (upload and Play App Signing keys), and Google's
//   verification of the consent screen (until then it says "not verified", test users only).
export const CLOUD_BACKUP_ENABLED = true;

export const CLOUD_ACCOUNTS = Object.freeze({
  ios: Object.freeze({containerId: 'iCloud.com.arkeytyp.valumobile.app'}),
  android: Object.freeze({driveReady: true}),
});

// The Drive scope: the hidden app data folder only (non-sensitive scope).
export const DRIVE_APPDATA_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';

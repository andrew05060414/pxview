---
name: pxview-build
description: Use when building, testing, installing, or debugging the Android or iOS app in this pxview repository, especially when Gradle, CocoaPods, Xcode, Metro, Node 24, JDK 21, signing, or device install behavior is involved.
---

# pxview Build Skill (RN 0.87.1)

Use the repo scripts first. Do not hand-type legacy Node 14 / JDK 11 / `jetify` / `--legacy-peer-deps` commands.

## Toolchain Baseline

- React Native `0.87.1` / React `19.2.3` (New Architecture + Hermes)
- Node.js `24.x` (`>= 22.11.0`), strict `npm ci` (zero `--legacy-peer-deps`, zero `jetify`, zero `patch-package`)
- Android: JDK 21, Gradle `9.4.1`, `compileSdk 37`, `targetSdk 36`, `minSdk 24`, `NDK 27.1.12297006`, Edge-to-Edge enabled
- iOS: Xcode 26/27+, CocoaPods `1.17+`, deployment target defined in `ios/Podfile` and `ios/PxViewR.xcodeproj/project.pbxproj`, Swift `AppDelegate` (`RCTReactNativeFactory`), static frameworks (`use_frameworks! :linkage => :static`)

## Primary Entry Points

From the repo root on Windows:

```powershell
pwsh -NoLogo -File .\scripts\test-jest.ps1
pwsh -NoLogo -File .\scripts\build-android-debug.ps1
pwsh -NoLogo -File .\scripts\build-android-release.ps1
pwsh -NoLogo -File .\scripts\install-android-release.ps1
```

From the repo root on macOS / Linux:

```sh
sh ./scripts/test-jest.sh
sh ./scripts/build-android-debug.sh
sh ./scripts/build-android-release.sh
sh ./scripts/install-android-release.sh
cd ios && pod install && cd .. && sh ./scripts/build-ios-release.sh
```

## Signing Rule (Android)

Release builds default to the repository keystore so updated APKs overwrite-install cleanly on Andrew's devices:

- `android/app/debug.keystore`
- alias `androiddebugkey`
- password `android`

## Running on iOS

- Launch check (any Mac, after a Release simulator build): `sh ./scripts/ios-launch-check.sh ios/build/Build/Products/Release-iphonesimulator/PxViewR.app`. In a temporary simulator it starts the real app and checks only that its process stays alive (see `app.png` for what it shows). Then it opens the login screen and the login-free test screens in a copy with the `.exp` bundle id, and fails on a crash, a stuck splash screen, a screen that looks exactly like the one before, or a missing screenshot. Output: a new folder `ios-launch-check/run-*` per run.
- Test screens need the bundle id `com.utopia.pxviewr.exp` and the launch argument `-test_screen <name>` (names in `src/common/helpers/expTestHarness.js`, same as `--es test_screen` on Android).
- Real iPhone: no signing team is stored in the project. Open `ios/PxViewR.xcworkspace`, choose a team under Signing & Capabilities (a free Apple ID needs a bundle id of its own and must reinstall every 7 days), select the Release configuration and run.

## Firebase Configs (Gitignored)

- Android: `android/app/google-services.json` (gitignored)
- iOS: `ios/PxViewR/GoogleService-Info.plist` (gitignored)
- When absent or configured with placeholder values, Gradle/Xcode/AppDelegate/JS automatically deactivate Firebase collection without failing builds or spinning telemetry retries.

## CI Workflows

- `.github/workflows/ci.yml`: PR & `main` checks — Jest + lockfile gate (`ubuntu-latest`, Node 24), Android Release APK (`ubuntu-latest`, Node 24 + JDK 21), and unsigned iOS Simulator Release build (`xcode-27`, so that iOS draws the bars in Liquid Glass; Node 24 + CocoaPods + `xcodebuild`) followed by a launch check in a simulator (artifact `pxviewr-ios-launch-check`: screenshots, `app.log`, crash reports, `summary.txt`), and an unsigned `.ipa` for real iPhones from `scripts/build-ios-ipa.sh` (artifact `pxviewr-ios-unsigned-ipa`).
- `.github/workflows/android-release.yml`: Release tag / `workflow_dispatch` APK build & GitHub Release attachment.

## Output Paths

- Android Release APKs: `android/app/build/outputs/apk/release/app-<abi>-release.apk` for each ABI selected by `reactNativeArchitectures`, plus `android/app/build/outputs/apk/release/app-universal-release.apk`. The artifact upload in `.github/workflows/ci.yml` currently includes `android/app/build/outputs/apk/release/app-arm64-v8a-release.apk` and `android/app/build/outputs/apk/release/app-universal-release.apk`.
- Android Debug APKs: `android/app/build/outputs/apk/debug/app-<abi>-debug.apk` for each ABI selected by `reactNativeArchitectures`, plus `android/app/build/outputs/apk/debug/app-universal-debug.apk`.
- iOS Simulator build: `ios/build/Build/Products/<Configuration>-iphonesimulator/PxViewR.app`

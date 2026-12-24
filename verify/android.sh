#!/bin/bash
# Starts the probe, which sends its commands by itself, and swipes when it says so.
set -u
package=com.utopia.pxviewr.exp
wait_for() {
  for _ in $(seq 240); do
    adb logcat -d -s ReactNativeJS | grep -q "$1" && return
    sleep 0.5
  done
}
for version in main old fix; do
  [ -f $version.apk ] || continue
  adb install -r $version.apk
  adb logcat -c
  adb shell am start -W -n $package/com.utopia.pxviewr.MainActivity
  wait_for '# swipe 1'
  adb shell input swipe 500 1500 500 800 900   # slow: a drag
  sleep 2
  adb shell input swipe 500 1500 500 800 80    # a fling
  sleep 3
  adb shell input mouse scroll 500 900 --axis VSCROLL,3
  wait_for '# swipe 2'
  adb exec-out screencap -p > logs/android-$version.png
  adb shell input swipe 500 1700 500 400 900
  sleep 4
  adb shell input swipe 500 1700 500 1000 900
  sleep 2
  wait_for '# swipe 3'
  adb shell input swipe 500 1200 500 1050 1500  # short, a command comes meanwhile
  sleep 3
  wait_for '# swipe 4'
  adb shell input swipe 500 600 500 1700 900
  sleep 2
  adb shell input swipe 500 1700 500 800 900
  sleep 3
  wait_for '# swipe 5'
  adb shell input swipe 500 1300 500 900 900    # less than a screen
  sleep 2
  wait_for '# swipe 6'
  adb shell input swipe 500 1300 500 1100 60
  sleep 3
  wait_for '# landscape'
  adb shell settings put system accelerometer_rotation 0
  adb shell settings put system user_rotation 1
  sleep 4
  adb shell input swipe 1200 600 1200 200 900
  sleep 2
  adb exec-out screencap -p > logs/android-$version-landscape.png
  adb shell input swipe 1200 600 1200 200 900
  sleep 3
  adb shell settings put system user_rotation 0
  echo "===== $version"
  adb logcat -d -s ReactNativeJS AndroidRuntime | tee logs/android-$version.log
done
python3 verify/check.py logs/android-*.log

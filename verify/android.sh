#!/bin/bash
# Starts the probe, which sends its commands by itself, and then swipes.
set -u
package=com.utopia.pxviewr.exp
adb install -r aligned.apk
adb logcat -c
adb shell am start -W -n $package/com.utopia.pxviewr.MainActivity
for _ in $(seq 60); do
  adb logcat -d -s ReactNativeJS | grep -q '# done' && break
  sleep 1
done
adb shell input swipe 500 1200 500 500 400   # a drag that ends in a fling
sleep 3
adb shell input swipe 500 1200 500 500 60    # a fling
sleep 3
adb shell input mouse scroll 500 900 --axis VSCROLL,-3
sleep 2
adb exec-out screencap -p > logs/android.png
adb logcat -d -s ReactNativeJS AndroidRuntime | tee logs/android.log

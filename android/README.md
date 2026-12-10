# Trip Logger (Android)

A small Android app for a spare phone that stays in the truck. It records, with the screen off:

- **GPS** once a second: position, altitude, speed, heading, accuracy.
- **Accelerometer** at about 50 Hz, saved as one summary per second: forward/back (braking, accelerating), sideways
  (cornering), up/down (road bumps), plus the raw phone-frame values so they can be recomputed later.
- **Barometer** (if the phone has one): air pressure with every GPS point, for a second opinion on grade.
- **Events**: power on/off, recording start/stop, GPS on/off, manual start/stop.

While the truck is parked it keeps one record every 30 s instead of every second. Everything is stored on the phone
first and uploaded in batches when there is internet, so dead zones lose nothing. Uploaded data stays on the phone for
30 days; nothing is kept longer than 120 days.

The web app does the analysis. This app only collects.

## Install

1. Get `app-debug.apk` (built by `./gradlew assembleDebug`, output in `app/build/outputs/apk/debug/`).
2. Copy it to the phone and open it. Android asks to allow installs from that source (Files / Chrome): allow it.
3. Open **Trip Logger** and work down the **Setup** list:
   - Allow precise location.
   - Allow location **all the time** (Android opens the app's settings page: Permissions → Location → Allow all the time).
   - Allow the notification (Android 13+).
   - Turn off battery optimization for the app.
4. Tap **Start the logger**. A permanent "Trip Logger" notification appears; that is what keeps it running.

On some phones (Samsung, Xiaomi, Huawei…) the maker adds its own battery killer. Also set the app to *Unrestricted*
in Settings → Apps → Trip Logger → Battery, and on Samsung remove it from "Sleeping apps".

## When it records

- **Record while charging (default):** records whenever the phone gets power, and for *N* minutes after unplugging
  (default 10, so a fuel stop with the key off doesn't split the trip). Plug the phone into a USB port that is live
  with the ignition.
  If your truck's ports stay live with the key off, use the second mode or the buttons.
- **Record all the time.**
- **Record now / Stop recording now** override the mode until the next plug-in or unplug.

The logger restarts by itself after a reboot or an app update.

## Mounting

Mount it **solid** (dash or windshield mount, not loose in a cupholder), with a view of the sky. Any orientation works:
the app learns which way is forward from GPS speed changes during the first few minutes of driving. Status shows
"Mount calib.: learning" until then. If you move the mount it notices and learns again.

## Upload

Set **Upload address** (must be `https://`) and **Upload token** in Settings. Leave the address empty to keep
everything on the phone. The request format is in `docs/trip-logger/UPLOAD.md`. Until the receiving endpoint exists,
use **Export today / yesterday**, which writes to `Downloads/TripLogger/`:
- `trip-YYYY-MM-DD.gpx`: the track (opens in the web app's GPX import and in most map tools)
- `trip-YYYY-MM-DD-points.csv` and `-motion.csv`: every column

## Updating the app

A debug APK is signed with the key of the machine that built it. An APK built on another machine cannot be installed
over it; Android would need the old app removed first, and **that deletes data that has not been uploaded or
exported**. Export (or upload) first. For painless updates, build every version with the same keystore (kept off the
repo).

## Build and test

```
cd android
./gradlew testDebugUnitTest   # pure logic: mount calibration, motion summary, GPS accel, thinning, policy, encoding
./gradlew assembleDebug lintDebug
```
Needs JDK 17+ and the Android SDK (platform 35). Put `sdk.dir=/path/to/sdk` in `local.properties` or set `ANDROID_HOME`.

## Code map
`core/` pure Kotlin with JVM unit tests: `MotionAggregator` (gravity filter, 1-second summaries), `MountCalibrator`
(finds forward), `GpsAccel` (dv/dt and turn acceleration from GPS), `Thinning`, `RecordingPolicy` + `Backoff`,
`BatchEncoder`, `Exports`, `Json`.
`data/` SQLite store and settings. `service/` the foreground service, uploader, exporter, boot receiver.
`ui/MainActivity` the one screen.

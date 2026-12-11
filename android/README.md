# Trip Logger (Android)

A small Android app for a spare phone that stays in the truck. It records, with the screen off:

- **GPS** once a second: position, altitude, speed, heading, accuracy.
- **Accelerometer** at about 50 Hz, saved as one summary per second: forward/back (braking, accelerating), sideways
  (cornering), up/down (road bumps), plus the raw phone-frame values so they can be recomputed later.
- **Barometer** (if the phone has one): air pressure with every GPS point, for a second opinion on grade.
- **Engine vibration** while stationary (from 0.2.0): after a minute without moving, the accelerometer is sampled as
  fast as the phone allows (up to 200 Hz) and summarised every 30 s. This is how the web app will tell idling from
  engine off, because this truck's USB port is always live and power events say nothing about the engine.
- **Weather** (from 0.3.0): one reading every 15 minutes while recording: wind speed, direction and gusts,
  temperature, humidity, ground-level pressure, rain and snow, weather code. These are the weather that changes fuel use
  (headwind, air density, wet roads). It comes from **Open-Meteo** (free, no key, no account): the phone has no wind or
  temperature sensor of its own. Only the ~10 km area (0.1° cell) is sent, never the exact position. No signal → it
  tries again 2 minutes later; the web app fills any gaps from Open-Meteo's history. Turn it off in Settings
  (**Log the weather every 15 minutes**). Status shows the last reading. About 100 small requests a day.
- **Events**: power on/off, recording start/stop, GPS on/off, manual start/stop, and your **Engine on / Engine off**
  taps.

While the truck is parked it keeps one record every 30 s instead of every second. Everything is stored on the phone
first and uploaded in batches when there is internet, so dead zones lose nothing. Uploaded data stays on the phone for
30 days. **Data that was never uploaded is never deleted**, however old; the app warns when less than 1 GB is free or
more than 60 days are waiting.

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
  (default 10, so a fuel stop with the key off doesn't split the trip).
- **Record all the time.** **Use this one in this truck**: its USB port is always live, so the phone is always
  charging anyway, and this mode also keeps recording if the phone is ever unplugged.
- **Record now / Stop recording now** override the mode until the next plug-in or unplug.

The logger restarts by itself after a reboot or an app update.

## Engine on / Engine off labels

For a few days, tap **Engine on** when you start the engine and **Engine off** when you shut it down. The two big
buttons are at the top of the app, and the same two buttons are on the Trip Logger notification (pull down the
notification shade; no need to open the app). A tap only writes a note with the time; it changes nothing else. These
notes are what the web app will use to learn this phone's "engine running" vibration level. Taps a minute or two late
are fine.

## Mounting

Picking the phone up or moving it is detected (motion rows marked `handled`) and the app re-learns quickly, but each
time it re-learns which way is forward, which takes a few minutes of driving. Leave it in the mount while driving.

Mount it **solid** (dash or windshield mount, not loose in a cupholder), with a view of the sky. Any orientation works:
the app learns which way is forward from GPS speed changes during the first few minutes of driving. Status shows
"Mount calib.: learning" until then. If you move the mount it notices and learns again.

## Upload and export

Set **Upload address** (must be `https://`) and **Upload token** in Settings. Leave the address empty to keep
everything on the phone. The request format is in `docs/trip-logger/UPLOAD.md`. The receiver is the load-board bot:
address `https://load-board-bot.imuminov1-618.workers.dev/api/trip/batch`, token = the bot's secret
`TRIP_LOGGER_TOKEN` (setup steps in that repo's README, "Trip Logger uploads").

Exports (they keep working with uploads on; only auto-export stops once an upload address is set):
- **Auto-export:** while no upload address is set, each finished day is written to `Downloads/TripLogger/` shortly
  after midnight (missed days, e.g. phone off, are caught up, up to a week).
- **Export today / yesterday**, or pick **From** and **To** dates and **Export these days to Downloads**.
- **Share these days (one zip)…** puts the chosen days in one zip and opens Android's share sheet (Gmail, Drive,
  Telegram…). Up to 31 days at a time.

Files per day:
- `trip-YYYY-MM-DD-points.csv`, `-motion.csv`, `-events.csv`, `-vibration.csv`, `-weather.csv` (0.3.0+): the same
  columns as the upload. 0.4.0 dropped the `.gpx` (it repeated the points file) and the unused columns.

**Weather needs the bot updated first** (upload v3). An older bot refuses batches with weather; the app then sends the
rest without it (v2) and keeps the weather rows on the phone until the bot takes them. Status says so after "Last
upload".

## Save only what changes

**Save only what changes** (Settings, on by default from 0.4.0) keeps a GPS point when the speed changes by 1 mph or
the heading by 5° (at least every 15 s, every second below 20 mph) and a motion row every 5 s plus every strong or
handled second. On a real 447-mile day it cut the data about 15× (6.25 MB with the GPX to about 0.38 MB) with the
same miles, hours and MPG inputs (docs/trip-logger/UPLOAD.md, Thinning).

## Updating the app

From 0.2.0 every APK is signed with the owner's own release key (`triplogger-release.p12`), so each new version installs
over the last one and keeps its data. **The switch from 0.1.0 (signed with a throwaway debug key) needs one uninstall:**
export your days first (Export or Share), then uninstall 0.1.0, install 0.2.0, and redo the Setup list.

The keystore and its password file (`signing.properties`) are kept by the owner and are **never committed**. To build:
copy the keystore somewhere on the build machine and put the four lines from `signing.properties` (with the right
path) into `~/.gradle/gradle.properties`, or set `TRIP_LOGGER_STORE_FILE`, `TRIP_LOGGER_STORE_PASSWORD`,
`TRIP_LOGGER_KEY_ALIAS`, `TRIP_LOGGER_KEY_PASSWORD`. Without them the build falls back to the machine's debug key
(with a warning), and that APK will not install over the owner's. **If the keystore is lost, the next update needs an
uninstall again.**

## Build and test

```
cd android
./gradlew testDebugUnitTest   # pure logic: calibration, motion, GPS accel, thinning, vibration, housekeeping, policy, encoding
./gradlew assembleDebug lintDebug
```
Needs JDK 17+ and the Android SDK (platform 35). Put `sdk.dir=/path/to/sdk` in `local.properties` or set `ANDROID_HOME`.

## Code map
`core/` pure Kotlin with JVM unit tests: `MotionAggregator` (gravity filter, 1-second summaries), `MountCalibrator`
(finds forward), `GpsAccel` (dv/dt and turn acceleration from GPS), `Thinning`, `CruiseThinning`, `MotionThinning`, `PressureEvery`, `RateGate` (50 Hz), `Vibration`
(idle window summary, stationary clock), `Housekeeping` (warnings, auto-export days, ranges), `RecordingPolicy` +
`Backoff`, `BatchEncoder`, `Exports`, `Json`, `JsonReader`, `Weather` (`WeatherPolicy`: when to fetch, the cell, the
URL, reading Open-Meteo's answer).
`data/` SQLite store (version 2: `vibration` table; 3: motion `hnd`; 4: `weather` table) and settings. `service/` the
foreground service, vibration recorder, weather fetcher, housekeeper (pruning, warnings, auto-export), uploader,
exporter, share provider, boot receiver.
`ui/` the one screen: `MainScreen` (cards built in code: header with the recording state, engine labels, right now,
weather, data and upload, recording, export, setup checklist, sensors, settings), `Ui` (colours and view helpers),
`MainActivity` (permissions and actions). Theme in `res/values/themes.xml`.

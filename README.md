# Cue

Show cues for a solo performer. One click of a Bluetooth remote plays your audio and sets your lights.

- **Cue app** (phone web app): your show as a list of cues. Each cue can start a track, fade sound out, and set a lighting look, and shows a big "up next" line so you know what's coming.
- **Cue Lights** (ESP32 box): drives NeoPixel strips, makes its own Wi-Fi network, and serves the Cue app to your phone. No venue Wi-Fi or internet needed.

There are two copies of the app:

| Copy | Address | Use it for |
|---|---|---|
| GitHub Pages | `https://bkengelmann.github.io/Cue/` | Building cues and rehearsing sound anywhere. Works offline. No lights. |
| Cue Lights box | `http://192.168.4.1` (on the **Cue-Stage** Wi-Fi) | The show: sound **and** lights. |

Safari won't let a secure (https) page talk to gear on a local network, which is why the show copy comes from the box itself. Each copy keeps its own storage, so move a show between them with **Setup > Export show** and **Import show**. The export file carries the cues, looks and audio.

---

## The remote

Any Bluetooth page-turner that acts as a keyboard works. Pair it in iPhone **Settings > Bluetooth**.

| Button | Does |
|---|---|
| Right / Down / Page Down / Space / Enter | **GO**: fire the next cue |
| Left / Up / Page Up | **Back**: move "next" back one. Fires nothing. |
| B / . / Esc (the "blank screen" button on many clickers) | Fade all sound out over 1.5 s |

**Setup > Remote** shows which key each button sends and lets you reassign them.

Avoid two kinds of remote: presentation clickers that come with a **USB receiver** (they aren't Bluetooth, so the iPhone can't hear them), and **camera shutter / scroll ring** remotes (they send volume or touch gestures, not keys).

Safety built in:
- Nothing fires until you tap **Arm the show**. Arming is also what unlocks sound on iPhone.
- A held or bouncing button can't double-fire (repeats ignored, 0.35 s lockout).
- If the remote drops out, nothing happens on its own. There are no automatic follow cues.
- If Safari reloads mid-show, Cue reopens at the cue you were on. Tap Arm and carry on.

---

## Parts list (lights)

| Part | Notes |
|---|---|
| ESP32 dev board | Classic ESP32 (ESP32-WROOM-32 "DevKit V1" or similar). |
| NeoPixel strip(s) | WS2812B (or SK6812 RGB), 5 V. Up to 3 strips, 600 pixels each. |
| 5 V power supply | Size it to your strips. The box limits current to the number in `config.h`. A 5 V 4 A supply runs about 2 m of 60/m strip at a healthy brightness. |
| 1000 µF capacitor (6.3 V or higher) | Across + and − at each strip's input. Protects the first pixel at power-on. |
| 330 Ω resistor | In each data line, close to the strip. |
| 74AHCT125 level shifter (recommended) | Turns the ESP32's 3.3 V data into the 5 V the strip expects. Many strips work without it; this stops flicker on the ones that don't. |
| Wire and connectors | 18 AWG for strip power, 22 AWG for data, 3-pin JST SM connectors so strips unplug for transport. |
| Bluetooth page-turner remote | See above. |

## Wiring

```
 5 V supply (+) ──┬─────────────────────┬──────────► strip 5V
                  └──► ESP32 5V (VIN)    │
                                      1000 µF
                  ┌──► ESP32 GND         │
 5 V supply (−) ──┴─────────────────────┴──────────► strip GND

 ESP32 GPIO16 ──► 74AHCT125 1A   1Y ──[330 Ω]──────► strip 1 DIN
 ESP32 GPIO17 ──► 74AHCT125 2A   2Y ──[330 Ω]──────► strip 2 DIN
 ESP32 GPIO18 ──► 74AHCT125 3A   3Y ──[330 Ω]──────► strip 3 DIN
 74AHCT125: VCC to 5 V, GND to GND, 1OE / 2OE / 3OE to GND
```

- **Grounds must be shared.** ESP32 GND, supply −, and every strip GND tie together.
- Data goes into the strip's **DIN** end (arrows on the strip point away from it).
- Without the level shifter, run GPIO16 through the 330 Ω resistor straight to DIN.
- Strips longer than about 2 m: feed 5 V and GND into the far end as well.
- Running from the 5 V supply, the ESP32 needs the USB cable only for uploading.
- If your board is a **WROVER** module, GPIO16/17 are taken. Use 25, 26, 27 and change `ZONE_PINS` in `config.h`.

## Putting the firmware on the ESP32 (one time, from a laptop)

1. Install **Arduino IDE 2**.
2. **Tools > Board > Boards Manager**, search `esp32`, install **esp32 by Espressif Systems**.
3. **Tools > Manage Libraries**, search `Adafruit NeoPixel`, install it (1.12.3 or newer).
4. On GitHub, **Code > Download ZIP**, unzip it, and open `firmware/CueLights/CueLights.ino`.
5. Open the `config.h` tab and set:
   - `ZONE_LEDS`: how many pixels on each strip (0 for a strip you don't have),
   - `AP_PASSWORD`: your own Wi-Fi password (8+ characters),
   - `MAX_MILLIAMPS`: about 80% of your supply's rating.
6. **Tools > Board**: *ESP32 Dev Module*. **Tools > Port**: the board's USB port.
7. Click **Upload**. If it sits on "Connecting…", hold the board's **BOOT** button until it starts.
8. The strips fade up to a dim warm glow. That's the box saying it's alive.

The app is built into the firmware, so there are no files to copy. After an app update, upload the sketch again.

## Show day

1. Power the Cue Lights box.
2. iPhone **Settings > Wi-Fi > Cue-Stage**. It will say *No Internet Connection*; that's expected.
3. Safari: open `http://192.168.4.1`. The first time, tap **Share > Add to Home Screen**, and run Cue from that icon from then on (Home Screen apps keep their storage; plain Safari tabs can lose it after a week unused).
4. First time on the box copy: **Setup > Import show** with the file you exported from the Pages copy, or add audio straight from Files on the **Audio** tab.
5. Turn on Do Not Disturb, set Auto-Lock to Never, flip the ring/silent switch off, volume up.
6. **Show > Arm the show**, press the remote once to check it, and you're on.

## Building a show

- **Audio**: add MP3, M4A or WAV files from Files. They're stored inside Cue on the phone.
- **Looks**: what the strips do. Effects: Blackout, Solid, Breathe, Heartbeat, Candle flicker, Drifting smoke, Spirit chase, Sparkle, Lightning. Each has a color, a second color, brightness and speed. A look can set different strips differently. With the box connected, the strips follow the sliders as you edit.
- **Cues**: name, the up-next line you'll read on stage, a sound action (play a track with volume, fade-in and loop, or fade everything out), and a look with its fade time. **Test** plays a cue without running the show.

---

## For tinkering

```
index.html, style.css, app.js   the app (no build step; GitHub Pages serves these)
sw.js, manifest.webmanifest     offline + Home Screen for the Pages copy
firmware/CueLights/             the ESP32 sketch
  config.h                      your settings
  effects.h                     the looks (plain C++)
  look_parser.h                 reads looks sent by the app
  web_app.h                     the app, gzipped (generated)
tools/build_firmware_app.py     regenerates web_app.h after app changes
tools/make_icons.py             draws the ghost light icon
test/                           play-through test (jsdom) and firmware logic test (g++)
```

The app sends looks to `POST /api/look` as plain text, one line per strip:

```
fade=1500
z=-1;fx=candle;c1=ff8a2a;c2=3a0c00;bri=170;sp=55
```

`z=-1` is every strip, `z=0` is strip 1. `GET /api/status` reports the strips and firmware version.

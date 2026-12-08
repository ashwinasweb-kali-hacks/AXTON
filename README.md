# AXTON

A controller-first pure black (`#000000`) console interface built with React, TypeScript, Vite, and an Android WebView shell (`ai.axton.app`).

Designed to run cleanly on Android tablets, desktop browsers, and touch/gamepad setups without bloated UI frameworks or external icon packs.

## Highlights

- **Pure Black PS5-inspired spatial UI**: Full-bleed game artwork with black scrims, category filter pills (`Open World & GTA`, `Racing`, `Action, Fighting & Sports`, `Classic Retro`), crisp 3px focus ring, and `Strict OLED` mode.
- **Built-in in-app WebView player (`WebViewActivity`)**: Launches web games inside the app with hardware acceleration, cookie storage, desktop/mobile User-Agent switching, popup filtering, and a minimal corner overlay (`← Back | ↻ | Desktop | ✕ Exit`) — never opening external Chrome tabs.
- **Unified input & hardware telemetry**:
  - D-pad / Left Stick / Keyboard (`ArrowKeys`, `WASD`, `Enter`, `Esc`, `M`) focus navigation.
  - On-screen virtual analog stick + shoulder buttons + gyroscope aim controls for touch devices.
  - Live Bluetooth/USB controller connect/disconnect banners & analog telemetry inside Control Center.
  - Runtime microphone capture (`RECORD_AUDIO` + Web Audio analyzer levels + Voice Search).
- **10-Slot Local Save Manager (Retro)**: Versioned IndexedDB saves with 3-step rollback and PKZIP `.axtonsave` export/import with CRC-32 verification.
- **Hardware-aware quality gating**: Checks device memory, CPU cores, battery level, and network RTT to cap resolution/telemetry gracefully on 2–4 GB devices.

## Project Structure

- `src/App.tsx` — Root shell, unified keyboard/gamepad routing, boot splash, mic & device state
- `src/components/ps5/` — Pure Black spatial screens (`Games`, `Media`, `Store`, `Library`, `Search`, `Settings`), `ControlCenter`, `VirtualKeyboard`
- `src/pages/Play.tsx` — Sandboxed inline player + adaptive frame monitor + touch pad
- `src/lib/` — Capability gating, frame/mirror resolver, `.axtonsave` ZIP & IndexedDB store, live mic/gamepad helpers
- `android/` — Android APK shell (`MainActivity.java`, `WebViewActivity.java`, `AxtonBridge`)

## Build & Verify

```bash
npm install
npm test        # 4 unit tests via tsx
npm run build   # TypeScript check + Vite production bundle
```

Android APK compilation uses Gradle (`android/assembleRelease`) targeting SDK 34 (`minSdk 23`). Keep `axton-release.jks` and `local.properties` out of version control.

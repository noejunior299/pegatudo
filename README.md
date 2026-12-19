# GrabEverything

[![Test](https://github.com/noejunior299/grab-everything/actions/workflows/test.yml/badge.svg)](https://github.com/noejunior299/grab-everything/actions/workflows/test.yml)

GrabEverything is a Chrome extension that changes the way you download content from the web. Tired of not being able to download that video or image? With GrabEverything you can download nearly any media from any website.

## ✨ Features

*   **Universal downloads:** download videos, images, audio and other files from any website.
*   **Format support:** `Blob`, `File`, `ArrayBuffer`, `Data URLs`, `MediaStream` and `Object URLs`.
*   **Screen recording:** record the screen, camera or audio straight from the browser.
*   **Original-quality capture:** reassembles the media segments of streaming players (MSE) via the debugger.
*   **Smart detection:** detects media inserted dynamically into the page and from Open Graph metadata.
*   **Popup media list:** see every media detected on the current tab and download it from the popup.
*   **Isolated UI:** the interface does not conflict with the page's own styles.
*   **Debug mode:** enable it to see detailed logs in the console.

## 🛠️ Installation

GrabEverything is a Manifest V3 extension for Chromium-based browsers. Either clone this repository or build the distributable zip with `npm run package` (`dist/grab-everything-<version>.zip`) and unzip it.

### Chrome

1.  Open `chrome://extensions`.
2.  Enable **Developer mode** (top right).
3.  Click **Load unpacked** and select the project (or unzipped release) directory.

### Microsoft Edge

1.  Open `edge://extensions`.
2.  Enable **Developer mode** (left sidebar).
3.  Click **Load unpacked** and select the directory.

### Brave

1.  Open `brave://extensions`.
2.  Enable **Developer mode** and click **Load unpacked** (same steps as Chrome).

### Opera

1.  Open `opera://extensions`.
2.  Enable **Developer mode** (top right) and click **Load unpacked**.

### Vivaldi / other Chromium browsers

Use the browser's `*://extensions` page - all of them support **Load unpacked** with Developer mode on.

## 🎬 How to Use

1.  **Downloading media:**
    *   Hover over any video, image or audio element.
    *   Click the **Download** button (plain images show it on hover).

2.  **Recording the screen:**
    *   Hover over a video.
    *   Click the **Record Screen** button.

3.  **Recording or capturing a stream:**
    *   **Record Video** records the playing element in real time.
    *   **Capture Stream** reassembles the original media segments (best quality). The popup can start it too, and shows the segment counter.

4.  **The popup:**
    *   Toggles the extension or debug mode.
    *   Lists every detected media of the tab, with per-item and **Download All** buttons.

## 📂 Project Structure

```
grab-everything/
├── src/
│   ├── js/
│   │   ├── background.js
│   │   ├── content.js
│   │   ├── interceptor.js
│   │   ├── offscreen.js
│   │   ├── popup.js
│   │   └── utils.js
│   └── css/
│       ├── content.css
│       └── popup.css
├── icons/
├── tests/            # Playwright e2e suite
├── docs/screenshots/
├── scripts/          # package.mjs (dist zip)
├── popup.html
├── offscreen.html
├── manifest.json
├── playwright.config.js
├── package.json
├── README.md
├── LICENSE
└── CONTRIBUTING.md
```

## 🏗️ Architecture

- **`interceptor.js`** - runs in the page's MAIN world at `document_start`, hooks `fetch`/XHR and emits `mediaDiscovered` events for media responses.
- **`content.js`** - isolated world: injects the button toolbar over media, keeps the per-tab media registry, answers popup messages, and downloads `blob:`/`data:` media locally.
- **`background.js`** - service worker: downloads http(s) media through `chrome.downloads` and captures MSE segments via `chrome.debugger`.
- **`offscreen.js`** - offscreen document that assembles captured segments into Blob URLs (service workers cannot call `URL.createObjectURL`).
- **`popup.js`** - popup toggles and the media list of the active tab.

Captured audio and video are saved as paired files with the same base name (`capture_<ts>_video.mp4` + `capture_<ts>_audio.m4a`); mux them with `ffmpeg -i video.mp4 -i audio.m4a -c copy out.mp4`.

To build a distributable zip: `npm run package` (writes `dist/grab-everything-<version>.zip`).

## 📸 Screenshots

| Popup | Buttons over a video |
| --- | --- |
| ![Popup](docs/screenshots/popup.png) | ![Buttons](docs/screenshots/toolbar.png) |

## 🧪 Tests

End-to-end tests with [Playwright](https://playwright.dev) loading the extension into Chromium:

```bash
npm install
npx playwright install chromium
npm test        # on a machine without a display: xvfb-run -a npm test
```

- Local tests: fixtures served at `http://localhost:8907` (blob video, data image, https video, dynamic media, network discovery, downloads, toggle).
- Public sites: YouTube, Vimeo, TikTok, W3Schools, Facebook, Instagram, X, Bluesky, Twitch, Dailymotion, SoundCloud and Internet Archive (login walls and home pages are checked to ensure injection causes no errors).
- X (x.com) signed in: set `X_COOKIES_JSON` with the session cookies to run the feed test.
- YouTube: on datacenter IPs the player may hit the anti-bot check; the button test is skipped in that case. Set `YOUTUBE_COOKIES_JSON` with the session cookies to run it anyway.

### Signed-in site tests

Sites like X, YouTube or Facebook need a logged-in session. Export the cookies with a browser extension such as **Cookie-Editor** (Export → JSON) or **Get cookies.txt LOCALLY** / `yt-dlp --cookies-from-browser`, then convert them to the format Playwright expects:

```bash
node scripts/cookies.js my-cookies.json    # prints the JSON array
X_COOKIES_JSON="$(node scripts/cookies.js my-cookies.json)" xvfb-run -a npm test
```

The converter accepts a Cookie-Editor JSON export or a Netscape `cookies.txt` and fills the fields `addCookies` requires (`sameSite`, `path`, ...).

## License

This project is licensed under the MIT License. See the [LICENSE](LICENSE) file for details.

## Contributing

To learn how to contribute, check out [CONTRIBUTING.md](CONTRIBUTING.md).

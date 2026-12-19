let processedElements = new WeakSet();
let extensionEnabled = true;
let mediaRecorder = null;
let recordedChunks = [];
let debugMode = false;
let mediaSettings = { video: true, image: true, svg: true };

function log(...args) {
    if (debugMode) {
        console.log('GrabEverything:', ...args);
    }
}

chrome.storage.sync.get(
    ['extensionEnabled', 'debugMode', 'showVideoButtons', 'showImageButtons', 'showSvgButtons'],
    (result) => {
        extensionEnabled = result.extensionEnabled !== false;
        debugMode = result.debugMode === true;
        mediaSettings = {
            video: result.showVideoButtons !== false,
            image: result.showImageButtons !== false,
            svg: result.showSvgButtons !== false,
        };
        if (extensionEnabled) {
            initialize();
        }
    }
);

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === 'toggleExtension') {
        extensionEnabled = message.enabled;
        if (extensionEnabled) {
            initialize();
        } else {
            removeAllUI();
        }
    }
    if (message.action === 'toggleDebugMode') {
        debugMode = message.enabled;
    }
    if (message.action === 'getMedia') {
        sendResponse({ media: [...detectedMedia.values()] });
    }
    if (message.action === 'downloadMedia') {
        handleDownload(message.url);
    }
    if (message.action === 'captureStateChanged') {
        setCaptureStateUI(message.active);
    }
    if (message.action === 'mediaSettingsChanged') {
        mediaSettings = message.settings;
        removeDisabledUI();
        run();
    }
});

const discoveredMedia = new Set();
const detectedMedia = new Map(); // normalized url -> { url, kind }

function registerMedia(url, kind) {
    const normalized = normalizeUrl(url);
    if (!normalized || detectedMedia.has(normalized)) return;
    detectedMedia.set(normalized, { url: normalized, kind });
}

function kindOf(el) {
    return { VIDEO: 'video', AUDIO: 'audio', IMG: 'image', A: 'link' }[el.tagName] || 'media';
}

function normalizeUrl(url) {
    try {
        return new URL(url, location.href).href;
    } catch {
        return null;
    }
}

function mediaUrlOf(el) {
    if (el.tagName === 'VIDEO' || el.tagName === 'AUDIO') {
        const source = el.querySelector('source[src]');
        return el.currentSrc || el.src || (source && source.src);
    }
    return el.src || el.href;
}

function shouldAddButtons(el, url) {
    // Live MediaStream videos (srcObject) have no URL but can be recorded.
    if (/^(video|audio)$/i.test(el.tagName) && el.srcObject) return true;
    if (!url) return false;
    if (url.startsWith('blob:') || url.startsWith('data:')) return true;
    // Regular videos/audio from any site (YouTube-like players use blob:, but
    // Facebook, Instagram and simple <video src="https://..."> pages do not).
    if (/^(video|audio)$/i.test(el.tagName) && /^https?:/i.test(url)) return true;
    // Images/links only when the network interceptor actually saw the media.
    const normalized = normalizeUrl(url);
    return !!normalized && discoveredMedia.has(normalized);
}

// A full run queries the whole document: coalesce bursts of mutations into
// a single trailing execution instead of running once per mutation.
let runScheduled = false;

function scheduleRun() {
    if (runScheduled) return;
    runScheduled = true;
    setTimeout(() => {
        runScheduled = false;
        run();
    }, 150);
}

window.addEventListener('mediaDiscovered', (event) => {
    log('Discovered media:', event.detail);
    const discovered = normalizeUrl(event.detail.url);
    if (!discovered) return;
    discoveredMedia.add(discovered);
    registerMedia(event.detail.url, 'network');
    scheduleRun();
});

// CDN media that was loaded before the element existed (common on SPAs).
function scanPerformanceEntries() {
    try {
        for (const entry of performance.getEntriesByType('resource')) {
            // Only media entries: images are handled on hover to avoid
            // covering every thumbnail on a page with buttons.
            if (/^(video|audio)$/.test(entry.initiatorType) ||
                /\.(mp4|webm|m3u8|mp3|m4a|ogg|wav)(\?|$)/i.test(entry.name)) {
                const url = normalizeUrl(entry.name);
                if (url) discoveredMedia.add(url);
            }
        }
        run();
    } catch {}
}

window.addEventListener('load', scanPerformanceEntries);

let observer = null;

function initialize() {
    log('Initializing');
    run();
    if (document.readyState === 'complete') scanPerformanceEntries();
    if (observer) return;
    // At document_start the <body> may not exist yet (e.g. YouTube).
    const target = document.body || document.documentElement;
    observer = new MutationObserver(scheduleRun);
    observer.observe(target, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'href'] });
    // srcObject is a property (no attribute mutation) and JS-assigned src does
    // not always hit the attribute filter: media events cover both.
    ['loadedmetadata', 'play', 'emptied'].forEach((type) => document.addEventListener(type, scheduleRun, true));
    // Reflect a capture that is already running for this tab.
    chrome.runtime.sendMessage({ action: 'getCaptureState' }, (state) => {
        if (state?.active) setCaptureStateUI(true);
    });
}

const placedButtons = new Map(); // media element -> button container

function removeAllUI() {
    placedButtons.forEach((container) => container.remove());
    placedButtons.clear();
    detectedMedia.clear();
    captureButtons.clear();
    // Forget processed elements so buttons can be recreated when re-enabled.
    processedElements = new WeakSet();
}

function positionContainer(element, container) {
    const rect = element.getBoundingClientRect();
    if (!rect.width || !rect.height) {
        container.style.display = 'none';
        return;
    }
    container.style.display = '';
    container.style.top = `${Math.max(4, rect.top) + 8}px`;
    container.style.right = `${Math.max(4, window.innerWidth - rect.right) + 8}px`;
}

let positionUpdateScheduled = false;

function schedulePositionUpdate() {
    if (positionUpdateScheduled) return;
    positionUpdateScheduled = true;
    requestAnimationFrame(() => {
        positionUpdateScheduled = false;
        for (const [element, container] of placedButtons) {
            if (!element.isConnected) {
                container.remove();
                placedButtons.delete(element);
                continue;
            }
            positionContainer(element, container);
        }
    });
}

window.addEventListener('scroll', schedulePositionUpdate, { passive: true, capture: true });
window.addEventListener('resize', schedulePositionUpdate);

function createButtonContainer(element, { hoverOnly = false } = {}) {
    if (!element.isConnected) return null;

    const container = document.createElement('div');
    container.className = 'grab-everything-container';
    container.dataset.mediaUrl = mediaUrlOf(element) || '';
    if (hoverOnly) {
        // Plain https images only show the button while hovered (#7).
        container.classList.add('hover-only');
        container.addEventListener('mouseenter', () => container.classList.add('visible'));
        container.addEventListener('mouseleave', () => container.classList.remove('visible'));
    }

    const shadowRoot = container.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = `
        :host { all: initial; }
        .toolbar {
            display: flex;
            flex-direction: column;
            align-items: flex-end;
            gap: 6px;
            pointer-events: none;
        }
        .grab-everything-button {
            all: unset;
            pointer-events: auto;
            display: inline-flex;
            align-items: center;
            gap: 6px;
            padding: 7px 11px;
            border-radius: 999px;
            font: 600 12px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            letter-spacing: 0.01em;
            color: #fff;
            background: rgba(15, 18, 24, 0.72);
            border: 1px solid rgba(255, 255, 255, 0.16);
            backdrop-filter: blur(10px);
            -webkit-backdrop-filter: blur(10px);
            box-shadow: 0 2px 12px rgba(0, 0, 0, 0.28);
            cursor: pointer;
            transition: background 0.15s ease, transform 0.15s ease;
        }
        .grab-everything-button:hover {
            background: rgba(15, 18, 24, 0.92);
            transform: translateY(-1px);
        }
        .grab-everything-button:focus-visible {
            outline: 2px solid #8fb0ff;
            outline-offset: 2px;
        }
        .grab-everything-button.primary {
            background: #2b59ff;
            border-color: rgba(255, 255, 255, 0.28);
        }
        .grab-everything-button.primary:hover {
            background: #1e46d6;
        }
        .grab-everything-button.recording,
        .grab-everything-button.failed {
            background: #d92d20;
        }
        .grab-everything-button.recording::before {
            content: '';
            width: 6px;
            height: 6px;
            border-radius: 50%;
            background: #fff;
            animation: grab-everything-pulse 1s ease-in-out infinite;
        }
        @keyframes grab-everything-pulse {
            50% { opacity: 0.35; }
        }
        @media (prefers-reduced-motion: reduce) {
            .grab-everything-button { transition: none; }
            .grab-everything-button.recording::before { animation: none; }
        }
    `;
    shadowRoot.appendChild(style);

    const toolbar = document.createElement('div');
    toolbar.className = 'toolbar';
    shadowRoot.appendChild(toolbar);

    // Appended to the root element with position: fixed so player overlays
    // and sticky headers cannot cover it (#13).
    document.documentElement.appendChild(container);
    placedButtons.set(element, container);
    positionContainer(element, container);

    return toolbar;
}

async function handleDownload(url, button) {
    log(`Handling download for: ${url}`);
    let blob, filename;

    try {
        if (url.startsWith('blob:')) {
            try {
                const response = await fetch(url);
                blob = await response.blob();
            } catch (e) {
                log('Direct fetch failed, trying ArrayBuffer fallback');
                const arrayBuffer = await new Promise((resolve, reject) => {
                    const xhr = new XMLHttpRequest();
                    xhr.open('GET', url, true);
                    xhr.responseType = 'arraybuffer';
                    xhr.onload = () => resolve(xhr.response);
                    xhr.onerror = reject;
                    xhr.send();
                });
                blob = new Blob([arrayBuffer]);
            }
            filename = `blob_${Date.now()}.${getFileExtension(blob.type)}`;
        } else if (url.startsWith('data:')) {
            blob = await dataURLToBlob(url);
            filename = `data_${Date.now()}.${getFileExtension(blob.type)}`;
        } else {
            chrome.runtime.sendMessage(
                { action: 'download', url, filename: filenameForUrl(url) },
                (response) => {
                    if (!response?.success) showButtonError(button);
                }
            );
            return;
        }

        const file = new File([blob], filename, { type: blob.type });
        const downloadUrl = URL.createObjectURL(file);

        const a = document.createElement('a');
        a.href = downloadUrl;
        a.download = file.name;
        a.click();
        URL.revokeObjectURL(downloadUrl);

    } catch (error) {
        log('Error:', error);
        showButtonError(button);
    }
}

// Brief "Failed" state on the button instead of an alert() on the page.
function showButtonError(button, restoreText = 'Download') {
    if (!button) return;
    button.textContent = 'Failed';
    button.classList.add('failed');
    setTimeout(() => {
        button.textContent = restoreText;
        button.classList.remove('failed');
    }, 3000);
}

async function startRecording(stream, button) {
    if (mediaRecorder && mediaRecorder.state === "recording") {
        mediaRecorder.stop();
        return;
    }

    recordedChunks = [];
    mediaRecorder = new MediaRecorder(stream, recorderOptions(8_000_000));

    mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
            recordedChunks.push(event.data);
        }
    };

    mediaRecorder.onstop = () => {
        const blob = new Blob(recordedChunks, { type: 'video/webm' });
        const filename = `recording_${Date.now()}.webm`;
        const file = new File([blob], filename, { type: blob.type });
        const url = URL.createObjectURL(file);

        const a = document.createElement('a');
        a.href = url;
        a.download = file.name;
        a.click();
        URL.revokeObjectURL(url);

        button.textContent = 'Record Screen';
        button.classList.remove('recording');
        mediaRecorder = null;
    };

    mediaRecorder.start();
    button.textContent = 'Stop Recording';
    button.classList.add('recording');
}

function addButtons(element) {
    if (processedElements.has(element) || !extensionEnabled) return;

    const toolbar = createButtonContainer(element);
    if (!toolbar) return;

    const url = mediaUrlOf(element);
    if (url) {
        const downloadButton = document.createElement('button');
        downloadButton.textContent = 'Download';
        downloadButton.className = 'grab-everything-button primary';
        downloadButton.onclick = (e) => {
            e.preventDefault();
            e.stopPropagation();
            handleDownload(url, downloadButton);
        };
        toolbar.appendChild(downloadButton);
    }

    if (element.tagName === 'VIDEO') {
        const recordButton = document.createElement('button');
        recordButton.textContent = 'Record Screen';
        recordButton.className = 'grab-everything-button';
        recordButton.onclick = async (e) => {
            e.preventDefault();
            e.stopPropagation();
            try {
                const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
                startRecording(stream, recordButton);
            } catch (error) {
                // The user cancelled the picker or the browser refused it.
                log('getDisplayMedia failed:', error);
                showButtonError(recordButton, 'Record Screen');
            }
        };
        toolbar.appendChild(recordButton);

        const captureButton = document.createElement('button');
        captureButton.textContent = 'Record Video';
        captureButton.className = 'grab-everything-button';
        captureButton.onclick = (e) => {
            e.preventDefault();
            e.stopPropagation();
            toggleVideoCapture(element, captureButton);
        };
        toolbar.appendChild(captureButton);

        const streamButton = document.createElement('button');
        streamButton.className = 'grab-everything-button';
        streamButton.textContent = streamCapturing ? 'Stop Stream Capture' : 'Capture Stream';
        if (streamCapturing) streamButton.classList.add('recording');
        streamButton.onclick = (e) => {
            e.preventDefault();
            e.stopPropagation();
            toggleStreamCapture();
        };
        captureButtons.add(streamButton);
        toolbar.appendChild(streamButton);
    }

    processedElements.add(element);
}

let streamCapturing = false;
const captureButtons = new Set();

// The capture is per tab, so every "Capture Stream" button on the page
// reflects the same state.
function setCaptureStateUI(active) {
    streamCapturing = active;
    for (const button of captureButtons) {
        if (!button.isConnected) {
            captureButtons.delete(button);
            continue;
        }
        button.textContent = active ? 'Stop Stream Capture' : 'Capture Stream';
        button.classList.toggle('recording', active);
    }
}

// Captures the network media segments of the tab through chrome.debugger and
// reassembles the original file (see background.js).
function toggleStreamCapture() {
    if (!streamCapturing) {
        chrome.runtime.sendMessage({ action: 'startMediaCapture' }, (response) => {
            if (response?.success) {
                setCaptureStateUI(true);
            } else {
                log('Capture failed:', response?.error);
            }
        });
    } else {
        setCaptureStateUI(false);
        chrome.runtime.sendMessage({ action: 'stopMediaCapture' });
    }
}

let captureRecorder = null;
let captureChunks = [];

// Best codec the browser supports for recording an element stream.
function preferredRecordingMime() {
    const candidates = [
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm',
    ];
    return candidates.find((type) => MediaRecorder.isTypeSupported(type)) || '';
}

// For MSE/streaming players (YouTube, Vimeo, Facebook...) the blob: URL is a
// MediaSource, not a Blob, so it cannot be fetched. Capturing the playing
// element's stream and recording it produces a downloadable file instead (#14).
function toggleVideoCapture(video, button) {
    if (captureRecorder && captureRecorder.state === 'recording') {
        captureRecorder.stop();
        return;
    }

    if (typeof video.captureStream !== 'function') {
        showButtonError(button, 'Record Video');
        return;
    }

    let stream;
    try {
        stream = video.captureStream();
    } catch (error) {
        log('captureStream failed:', error);
        showButtonError(button, 'Record Video');
        return;
    }

    // The bitrate is configurable in the popup; read it fresh at start.
    chrome.storage.sync.get('recordVideoBitrate', ({ recordVideoBitrate }) => {
        captureChunks = [];
        captureRecorder = new MediaRecorder(stream, recorderOptions(recordVideoBitrate));
        captureRecorder.ondataavailable = (event) => {
            if (event.data.size > 0) captureChunks.push(event.data);
        };
        captureRecorder.onstop = () => {
            const blob = new Blob(captureChunks, { type: 'video/webm' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `capture_${Date.now()}.webm`;
            a.click();
            URL.revokeObjectURL(url);

            button.textContent = 'Record Video';
            button.classList.remove('recording');
            captureRecorder = null;
        };

        captureRecorder.start();
        button.textContent = 'Stop Capture';
        button.classList.add('recording');
    });
}

function recorderOptions(videoBitsPerSecond) {
    return {
        mimeType: preferredRecordingMime(),
        videoBitsPerSecond: videoBitsPerSecond || 8_000_000,
        audioBitsPerSecond: 128_000,
    };
}

const hoverWired = new WeakSet();

// Plain https images get a button lazily, only while the pointer is over them.
function wireHoverOnlyMedia(el) {
    if (hoverWired.has(el)) return;
    hoverWired.add(el);

    const show = () => {
        if (!categoryEnabled(mediaCategory(el, mediaUrlOf(el)))) return;
        if (!processedElements.has(el)) {
            const toolbar = createButtonContainer(el, { hoverOnly: true });
            if (!toolbar) return;
            const button = document.createElement('button');
            button.textContent = 'Download';
            button.className = 'grab-everything-button';
            button.onclick = (e) => {
                e.preventDefault();
                e.stopPropagation();
                handleDownload(mediaUrlOf(el), button);
            };
            toolbar.appendChild(button);
            processedElements.add(el);
        }
        placedButtons.get(el)?.classList.add('visible');
    };
    const hide = () => placedButtons.get(el)?.classList.remove('visible');

    el.addEventListener('mouseenter', show);
    el.addEventListener('mouseleave', hide);
}

// Open Graph metadata often exposes the direct media URL (og:video is the
// usual fallback on Facebook/Instagram pages).
function scanMetaMedia() {
    document.querySelectorAll('meta[property^="og:"], meta[name^="og:"]').forEach((meta) => {
        const property = meta.getAttribute('property') || meta.getAttribute('name') || '';
        if (!/^og:(video|image)(:|$)/.test(property)) return;
        const url = meta.getAttribute('content');
        if (url) registerMedia(url, 'meta');
    });
}

function run() {
    if (!extensionEnabled) return;

    document.querySelectorAll('video, img, audio, a').forEach((el) => {
        const url = mediaUrlOf(el);
        const category = mediaCategory(el, url);
        if (!categoryEnabled(category)) return;
        if (shouldAddButtons(el, url)) {
            addButtons(el);
            if (url) registerMedia(url, kindOf(el));
        } else if (url && el.tagName === 'IMG' && /^https?:/i.test(url)) {
            // Tiny images are usually tracking pixels or icons.
            if (!el.complete || el.naturalWidth >= 32) {
                registerMedia(url, 'image');
                wireHoverOnlyMedia(el);
            }
        }
    });
    scanMetaMedia();
    schedulePositionUpdate();
}

// Which media type a button would belong to (the popup toggles each one).
function mediaCategory(el, url) {
    if (/^(video|audio)$/i.test(el.tagName)) return 'video';
    if (el.tagName === 'IMG') {
        const isSvg = /^data:image\/svg\+xml/.test(url || '') || /\.svg(\?|$)/i.test(url || '');
        return isSvg ? 'svg' : 'image';
    }
    return 'other';
}

function categoryEnabled(category) {
    if (category === 'video') return mediaSettings.video;
    if (category === 'image') return mediaSettings.image;
    if (category === 'svg') return mediaSettings.svg;
    return true;
}

// Removes the toolbars of categories that were just disabled in the popup.
function removeDisabledUI() {
    for (const [element, container] of placedButtons) {
        if (categoryEnabled(mediaCategory(element, mediaUrlOf(element)))) continue;
        container.remove();
        placedButtons.delete(element);
        processedElements.delete(element);
    }
}

function filenameForUrl(url) {
    let ext = 'bin';
    try {
        const match = new URL(url).pathname.match(/\.([a-z0-9]{2,5})$/i);
        if (match) ext = match[1].toLowerCase();
    } catch {}
    return `media_${Date.now()}.${ext}`;
}
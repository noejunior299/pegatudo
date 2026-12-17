let processedElements = new WeakSet();
let extensionEnabled = true;
let mediaRecorder = null;
let recordedChunks = [];
let debugMode = false;

function log(...args) {
    if (debugMode) {
        console.log('GrabEverything:', ...args);
    }
}

chrome.storage.sync.get(['extensionEnabled', 'debugMode'], (result) => {
    extensionEnabled = result.extensionEnabled !== false;
    debugMode = result.debugMode === true;
    if (extensionEnabled) {
        initialize();
    }
});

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

window.addEventListener('mediaDiscovered', (event) => {
    log('Discovered media:', event.detail);
    const discovered = normalizeUrl(event.detail.url);
    if (!discovered) return;
    discoveredMedia.add(discovered);
    registerMedia(event.detail.url, 'network');
    run();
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
    if (observer) return;
    // At document_start the <body> may not exist yet (e.g. YouTube).
    const target = document.body || document.documentElement;
    observer = new MutationObserver(run);
    observer.observe(target, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'href'] });
    // srcObject is a property (no attribute mutation) and JS-assigned src does
    // not always hit the attribute filter: media events cover both.
    ['loadedmetadata', 'play', 'emptied'].forEach((type) => document.addEventListener(type, run, true));
}

const placedButtons = new Map(); // media element -> button container

function removeAllUI() {
    placedButtons.forEach((container) => container.remove());
    placedButtons.clear();
    detectedMedia.clear();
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
        .grab-everything-button {
            all: unset;
            background-color: #007bff;
            color: white;
            padding: 8px 12px;
            border-radius: 5px;
            cursor: pointer;
            font-family: sans-serif;
            font-size: 14px;
            margin-left: 5px;
            box-shadow: 0 2px 5px rgba(0,0,0,0.2);
            transition: background-color 0.3s;
        }
        .grab-everything-button:hover {
            background-color: #0056b3;
        }
        .grab-everything-button.recording {
            background-color: #dc3545;
        }
        .grab-everything-button.failed {
            background-color: #dc3545;
        }
    `;
    shadowRoot.appendChild(style);

    // Appended to the root element with position: fixed so player overlays
    // and sticky headers cannot cover it (#13).
    document.documentElement.appendChild(container);
    placedButtons.set(element, container);
    positionContainer(element, container);

    return shadowRoot;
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
function showButtonError(button) {
    if (!button) return;
    button.textContent = 'Failed';
    button.classList.add('failed');
    setTimeout(() => {
        button.textContent = 'Download';
        button.classList.remove('failed');
    }, 3000);
}

async function startRecording(stream, button) {
    if (mediaRecorder && mediaRecorder.state === "recording") {
        mediaRecorder.stop();
        return;
    }

    recordedChunks = [];
    mediaRecorder = new MediaRecorder(stream);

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

    const shadowRoot = createButtonContainer(element);
    if (!shadowRoot) return;

    const url = mediaUrlOf(element);
    if (url) {
        const downloadButton = document.createElement('button');
        downloadButton.textContent = 'Download';
        downloadButton.className = 'grab-everything-button';
        downloadButton.onclick = (e) => {
            e.preventDefault();
            e.stopPropagation();
            handleDownload(url, downloadButton);
        };
        shadowRoot.appendChild(downloadButton);
    }

    if (element.tagName === 'VIDEO') {
        const recordButton = document.createElement('button');
        recordButton.textContent = 'Record Screen';
        recordButton.className = 'grab-everything-button';
        recordButton.onclick = async (e) => {
            e.preventDefault();
            e.stopPropagation();
            const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
            startRecording(stream, recordButton);
        };
        shadowRoot.appendChild(recordButton);

        const captureButton = document.createElement('button');
        captureButton.textContent = 'Record Video';
        captureButton.className = 'grab-everything-button';
        captureButton.onclick = (e) => {
            e.preventDefault();
            e.stopPropagation();
            toggleVideoCapture(element, captureButton);
        };
        shadowRoot.appendChild(captureButton);

        const streamButton = document.createElement('button');
        streamButton.textContent = 'Capture Stream';
        streamButton.className = 'grab-everything-button';
        streamButton.onclick = (e) => {
            e.preventDefault();
            e.stopPropagation();
            toggleStreamCapture(streamButton);
        };
        shadowRoot.appendChild(streamButton);
    }

    processedElements.add(element);
}

let streamCapturing = false;

// Captures the network media segments of the tab through chrome.debugger and
// reassembles the original file (see background.js).
function toggleStreamCapture(button) {
    if (!streamCapturing) {
        chrome.runtime.sendMessage({ action: 'startMediaCapture' }, (response) => {
            if (response?.success) {
                streamCapturing = true;
                button.textContent = 'Stop Stream Capture';
                button.classList.add('recording');
            } else {
                log('Capture failed:', response?.error);
            }
        });
    } else {
        streamCapturing = false;
        button.textContent = 'Capture Stream';
        button.classList.remove('recording');
        chrome.runtime.sendMessage({ action: 'stopMediaCapture' });
    }
}

let captureRecorder = null;
let captureChunks = [];

// For MSE/streaming players (YouTube, Vimeo, Facebook...) the blob: URL is a
// MediaSource, not a Blob, so it cannot be fetched. Capturing the playing
// element's stream and recording it produces a downloadable file instead (#14).
function toggleVideoCapture(video, button) {
    if (captureRecorder && captureRecorder.state === 'recording') {
        captureRecorder.stop();
        return;
    }

    if (typeof video.captureStream !== 'function') {
        alert('This video cannot be captured by the browser.');
        return;
    }

    let stream;
    try {
        stream = video.captureStream();
    } catch (error) {
        log('captureStream failed:', error);
        alert('This video cannot be captured by the browser.');
        return;
    }

    captureChunks = [];
    captureRecorder = new MediaRecorder(stream, { mimeType: 'video/webm' });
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
}

const hoverWired = new WeakSet();

// Plain https images get a button lazily, only while the pointer is over them.
function wireHoverOnlyMedia(el) {
    if (hoverWired.has(el)) return;
    hoverWired.add(el);

    const show = () => {
        if (!processedElements.has(el)) {
            const shadowRoot = createButtonContainer(el, { hoverOnly: true });
            if (!shadowRoot) return;
            const button = document.createElement('button');
            button.textContent = 'Download';
            button.className = 'grab-everything-button';
            button.onclick = (e) => {
                e.preventDefault();
                e.stopPropagation();
                handleDownload(mediaUrlOf(el), button);
            };
            shadowRoot.appendChild(button);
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
        if (shouldAddButtons(el, url)) {
            addButtons(el);
            if (url) registerMedia(url, kindOf(el));
        } else if (url && el.tagName === 'IMG' && /^https?:/i.test(url)) {
            wireHoverOnlyMedia(el);
        }
    });
    scanMetaMedia();
    schedulePositionUpdate();
}

function filenameForUrl(url) {
    let ext = 'bin';
    try {
        const match = new URL(url).pathname.match(/\.([a-z0-9]{2,5})$/i);
        if (match) ext = match[1].toLowerCase();
    } catch {}
    return `media_${Date.now()}.${ext}`;
}
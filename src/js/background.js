chrome.runtime.onInstalled.addListener(() => {
    console.log("GrabEverything installed.");
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === "download") {
        handleDownload(message, sendResponse);
        return true;
    }
    if (message.action === "startMediaCapture") {
        startMediaCapture(message.tabId ?? sender.tab?.id).then(sendResponse);
        return true;
    }
    if (message.action === "stopMediaCapture") {
        stopMediaCapture().then(sendResponse);
        return true;
    }
    if (message.action === "getCaptureState") {
        sendResponse({
            capturing: !!capture,
            tabId: capture?.tabId ?? null,
            segments: capture?.segments ?? 0,
            active: !!capture && capture.tabId === sender.tab?.id,
        });
    }
});

// Downloads through the browser itself: chrome.downloads keeps cookies/session
// context, which CDN URLs from Facebook/Instagram need (fetch from the service
// worker would hit CORS/403 instead).
function handleDownload({ url, filename }, sendResponse) {
    chrome.downloads.download(
        { url, filename, conflictAction: 'uniquify' },
        (downloadId) => {
            if (chrome.runtime.lastError) {
                console.error(chrome.runtime.lastError);
                sendResponse({ success: false, error: chrome.runtime.lastError.message });
            } else {
                sendResponse({ success: true, downloadId });
            }
        }
    );
}

// --- Media segment capture (#14) -------------------------------------------
// MSE players fetch media segments over the network. With chrome.debugger we
// can read those response bodies and reassemble a playable file, which is the
// only way to get the original quality (the blob: URL is not a Blob).
// Assembly happens in an offscreen document because service workers cannot
// call URL.createObjectURL().

const MEDIA_MIME = /^(video|audio)\//;
// CDNs often serve segments as application/octet-stream: fall back to the URL.
const MEDIA_URL = /\.(mp4|m4s|m4v|m4a|webm|ts|mp3|aac)(\?|$)/i;

let capture = null; // { tabId, requests: Map<requestId, {...}>, requestOrder: Map<requestId, number>, counter, segments }

function mediaKind({ mimeType, url }) {
    if (mimeType.startsWith('audio/')) return 'audio';
    if (mimeType.startsWith('video/')) return 'video';
    return /\.(m4a|aac|mp3)(\?|$)/i.test(url) ? 'audio' : 'video';
}

function groupMimeType(info) {
    if (/^(video|audio)\//.test(info.mimeType)) return info.mimeType;
    return mediaKind(info) === 'audio' ? 'audio/mp4' : 'video/mp4';
}

function updateBadge(tabId, text) {
    chrome.action.setBadgeText({ tabId, text });
}

function notifyCaptureState(tabId, active) {
    chrome.tabs.sendMessage(tabId, { action: 'captureStateChanged', active }).catch(() => {});
}

async function startMediaCapture(tabId) {
    if (capture) return { success: false, error: 'A capture is already running' };
    if (tabId == null) return { success: false, error: 'No tab to capture' };

    try {
        await chrome.debugger.attach({ tabId }, '1.3');
    } catch (error) {
        return { success: false, error: `Could not attach the debugger: ${error.message}` };
    }

    capture = { tabId, requests: new Map(), requestOrder: new Map(), counter: 0, segments: 0 };
    updateBadge(tabId, '0');
    await chrome.debugger.sendCommand({ tabId }, 'Network.enable', {
        maxTotalBufferSize: 200 * 1024 * 1024,
        maxResourceBufferSize: 50 * 1024 * 1024,
        maxPostDataSize: 0,
    });
    // Cached responses have no body available for Network.getResponseBody.
    await chrome.debugger.sendCommand({ tabId }, 'Network.setCacheDisabled', { cacheDisabled: true });
    notifyCaptureState(tabId, true);
    return { success: true };
}

chrome.debugger.onEvent.addListener((source, method, params) => {
    if (!capture || source.tabId !== capture.tabId) return;

    if (method === 'Network.requestWillBeSent') {
        // Segment order must follow the request order, not the response
        // arrival order (media segments can finish out of order).
        capture.requestOrder.set(params.requestId, capture.counter++);
        return;
    }

    if (method === 'Network.responseReceived') {
        const { requestId, response } = params;
        const order = capture.requestOrder.get(requestId) ?? capture.counter++;
        capture.requestOrder.delete(requestId);

        const mimeType = (response.mimeType || '').toLowerCase();
        const isMedia = MEDIA_MIME.test(mimeType) ||
            (/^application\/octet-stream/.test(mimeType) && MEDIA_URL.test(response.url));
        if (!isMedia) return;

        capture.requests.set(requestId, {
            requestId,
            url: response.url,
            mimeType,
            order,
        });
        capture.segments += 1;
        updateBadge(capture.tabId, String(capture.segments));
    }
});

chrome.debugger.onDetach.addListener((source) => {
    if (capture && source.tabId === capture.tabId) {
        updateBadge(source.tabId, '');
        capture = null;
        notifyCaptureState(source.tabId, false);
    }
});

function extensionForMime(mimeType) {
    const map = {
        'video/mp4': 'mp4',
        'video/webm': 'webm',
        'video/mp2t': 'ts',
        'audio/mp4': 'm4a',
        'audio/webm': 'weba',
        'audio/mpeg': 'mp3',
    };
    return map[mimeType] || 'bin';
}

async function stopMediaCapture() {
    if (!capture) return { success: false, error: 'No capture running' };
    const { tabId, requests } = capture;
    capture = null;
    updateBadge(tabId, '');
    notifyCaptureState(tabId, false);

    // Group the response bodies per kind, keeping the arrival order
    // (init segment first, then media segments).
    const groups = new Map(); // kind -> { mimeType, chunks }
    for (const info of [...requests.values()].sort((a, b) => a.order - b.order)) {
        try {
            const body = await chrome.debugger.sendCommand({ tabId }, 'Network.getResponseBody', {
                requestId: info.requestId,
            });
            const kind = mediaKind(info);
            if (!groups.has(kind)) groups.set(kind, { mimeType: groupMimeType(info), chunks: [] });
            groups.get(kind).chunks.push(body.base64Encoded ? { base64: body.body } : { text: body.body });
        } catch (error) {
            console.warn('Could not read media segment:', info.url, error);
        }
    }

    try {
        await chrome.debugger.detach({ tabId });
    } catch {}

    const downloads = [];
    // Shared base name so the video/audio pair is easy to mux afterwards.
    const base = Date.now();
    for (const [kind, group] of groups) {
        if (!group.chunks.length) continue;
        try {
            await ensureOffscreenDocument();
            const assembled = await chrome.runtime.sendMessage({
                target: 'offscreen',
                action: 'assembleMedia',
                mimeType: group.mimeType,
                chunks: group.chunks,
            });
            if (!assembled?.objectUrl) continue;

            const filename = `capture_${base}_${kind}.${extensionForMime(group.mimeType)}`;
            const downloadId = await chrome.downloads.download({
                url: assembled.objectUrl,
                filename,
                conflictAction: 'uniquify',
            });
            revokeWhenDone(downloadId, assembled.objectUrl);
            downloads.push({ kind, filename, size: assembled.size });
        } catch (error) {
            console.error('Could not assemble captured media:', error);
        }
    }
    return { success: true, downloads };
}

async function ensureOffscreenDocument() {
    if (chrome.runtime.getContexts) {
        const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
        if (contexts.length) return;
    }
    try {
        await chrome.offscreen.createDocument({
            url: 'src/offscreen.html',
            reasons: ['BLOBS'],
            justification: 'Assemble captured media segments into a Blob URL for download',
        });
    } catch (error) {
        // Document already exists.
    }
}

function revokeWhenDone(downloadId, objectUrl) {
    const listener = (delta) => {
        if (delta.id !== downloadId) return;
        const state = delta.state?.current;
        if (state === 'complete' || state === 'interrupted') {
            chrome.downloads.onChanged.removeListener(listener);
            chrome.runtime.sendMessage({ target: 'offscreen', action: 'revokeMedia', objectUrl }).catch(() => {});
        }
    };
    chrome.downloads.onChanged.addListener(listener);
}

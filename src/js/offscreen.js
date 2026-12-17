// Offscreen document: service workers cannot create object URLs, so the
// captured media segments are assembled into Blobs here and handed back to
// the service worker as blob: URLs for chrome.downloads.

const objectUrls = new Map();

function base64ToBytes(base64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.target !== 'offscreen') return;

    if (message.action === 'assembleMedia') {
        const parts = message.chunks.map((chunk) =>
            chunk.base64 ? base64ToBytes(chunk.base64) : chunk.text);
        const blob = new Blob(parts, { type: message.mimeType || 'application/octet-stream' });
        const objectUrl = URL.createObjectURL(blob);
        objectUrls.set(objectUrl, blob);
        sendResponse({ objectUrl, size: blob.size });
    }

    if (message.action === 'revokeMedia') {
        URL.revokeObjectURL(message.objectUrl);
        objectUrls.delete(message.objectUrl);
        sendResponse({ success: true });
    }
});

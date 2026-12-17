chrome.runtime.onInstalled.addListener(() => {
    console.log("GrabEverything installed.");
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === "download") {
        handleDownload(message, sendResponse);
        return true;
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

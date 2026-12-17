// Load and set toggle state on popup load
chrome.storage.sync.get(['extensionEnabled', 'debugMode'], (result) => {
  const isEnabled = result.extensionEnabled !== false; // Default to true
  const debugMode = result.debugMode === true;

  const extensionToggle = document.getElementById('extensionToggle');
  const extensionStatus = document.getElementById('toggleStatus');
  const debugModeToggle = document.getElementById('debugModeToggle');
  
  extensionToggle.checked = isEnabled;
  extensionStatus.textContent = isEnabled ? 'Enabled' : 'Disabled';
  debugModeToggle.checked = debugMode;
});

// Handle extension toggle change
document.getElementById('extensionToggle').addEventListener('change', (e) => {
  const isEnabled = e.target.checked;
  const status = document.getElementById('toggleStatus');
  
  chrome.storage.sync.set({ extensionEnabled: isEnabled });
  status.textContent = isEnabled ? 'Enabled' : 'Disabled';
  
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (tabs[0]) {
      chrome.tabs.sendMessage(tabs[0].id, { 
        action: 'toggleExtension', 
        enabled: isEnabled 
      }).catch(() => {});
    }
  });
});

// Handle debug mode toggle change
document.getElementById('debugModeToggle').addEventListener('change', (e) => {
    const isEnabled = e.target.checked;
    chrome.storage.sync.set({ debugMode: isEnabled });

    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (tabs[0]) {
            chrome.tabs.sendMessage(tabs[0].id, { 
                action: 'toggleDebugMode', 
                enabled: isEnabled 
            }).catch(() => {});
        }
    });
});

document.getElementById("openDownloads").addEventListener("click", () => {
  chrome.tabs.create({ url: "chrome://downloads" });
});

// Media list of the active tab -------------------------------------------

let activeTabId = null;
let currentMedia = [];

function shortLabel(kind, url) {
  const short = url.length > 48 ? `${url.slice(0, 45)}...` : url;
  return `${kind}: ${short}`;
}

function renderMedia(media) {
  currentMedia = media;
  const list = document.getElementById('mediaList');
  const downloadAll = document.getElementById('downloadAll');
  list.textContent = '';
  downloadAll.disabled = media.length === 0;

  if (!media.length) {
    const empty = document.createElement('li');
    empty.className = 'media-empty';
    empty.textContent = 'No media detected on this page.';
    list.appendChild(empty);
    return;
  }

  for (const item of media) {
    const li = document.createElement('li');
    const label = document.createElement('span');
    label.className = 'media-label';
    label.textContent = shortLabel(item.kind, item.url);
    label.title = item.url;

    const button = document.createElement('button');
    button.textContent = 'Download';
    button.addEventListener('click', () => {
      chrome.tabs.sendMessage(activeTabId, { action: 'downloadMedia', url: item.url });
    });

    li.append(label, button);
    list.appendChild(li);
  }
}

chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
  activeTabId = tabs[0]?.id ?? null;
  if (activeTabId === null) {
    renderMedia([]);
    return;
  }
  chrome.tabs.sendMessage(activeTabId, { action: 'getMedia' }, (response) => {
    if (chrome.runtime.lastError || !response) {
      renderMedia([]);
      return;
    }
    renderMedia(response.media || []);
  });
  syncCaptureState();
});

document.getElementById('downloadAll').addEventListener('click', async () => {
  if (activeTabId === null) return;
  for (const item of currentMedia) {
    chrome.tabs.sendMessage(activeTabId, { action: 'downloadMedia', url: item.url });
    // Small stagger so the browser does not treat the batch as a popup flood.
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
});

// Segment capture for the active tab (works even when the player has no
// visible media element to hover, e.g. Facebook/Instagram).
let capturing = false;

document.getElementById('captureToggle').addEventListener('click', () => {
  const button = document.getElementById('captureToggle');
  if (!capturing) {
    chrome.runtime.sendMessage({ action: 'startMediaCapture', tabId: activeTabId }, (response) => {
      if (response?.success) {
        capturing = true;
        button.textContent = 'Stop Stream Capture';
        button.classList.add('recording');
      }
    });
  } else {
    capturing = false;
    button.textContent = 'Capture Stream';
    button.classList.remove('recording');
    chrome.runtime.sendMessage({ action: 'stopMediaCapture' });
  }
});

// Reflects a capture that is already running when the popup opens.
function syncCaptureState() {
  chrome.runtime.sendMessage({ action: 'getCaptureState' }, (state) => {
    if (!state?.capturing) return;
    const button = document.getElementById('captureToggle');
    if (state.tabId === activeTabId) {
      capturing = true;
      button.textContent = 'Stop Stream Capture';
      button.classList.add('recording');
    } else {
      button.disabled = true;
      button.title = 'A capture is already running in another tab';
    }
  });
}
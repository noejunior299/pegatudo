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

const KIND_PRIORITY = { video: 0, audio: 1, image: 2, link: 3, meta: 4, network: 5, media: 6 };

function renderMedia(media) {
  currentMedia = [...media].sort((a, b) => (KIND_PRIORITY[a.kind] ?? 9) - (KIND_PRIORITY[b.kind] ?? 9));
  const list = document.getElementById('mediaList');
  const downloadAll = document.getElementById('downloadAll');
  document.getElementById('mediaTitle').textContent = currentMedia.length ? `Media (${currentMedia.length})` : 'Media';
  list.textContent = '';
  downloadAll.disabled = currentMedia.length === 0;

  if (!currentMedia.length) {
    const empty = document.createElement('li');
    empty.className = 'media-empty';
    empty.textContent = 'No media detected on this page.';
    list.appendChild(empty);
    return;
  }

  for (const item of currentMedia) {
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
        startCaptureMeta();
      }
    });
  } else {
    capturing = false;
    button.textContent = 'Capture Stream';
    button.classList.remove('recording');
    stopCaptureMeta();
    chrome.runtime.sendMessage({ action: 'stopMediaCapture' });
  }
});

// Live segment counter while capturing (the action badge is not visible
// with the popup open).
let captureMetaTimer = null;

function startCaptureMeta() {
  const meta = document.getElementById('captureMeta');
  meta.hidden = false;
  const update = () => {
    chrome.runtime.sendMessage({ action: 'getCaptureState' }, (state) => {
      if (!state?.capturing) {
        stopCaptureMeta();
        return;
      }
      meta.textContent = `${state.segments} segment${state.segments === 1 ? '' : 's'} captured`;
    });
  };
  update();
  captureMetaTimer = setInterval(update, 1000);
}

function stopCaptureMeta() {
  clearInterval(captureMetaTimer);
  captureMetaTimer = null;
  const meta = document.getElementById('captureMeta');
  meta.hidden = true;
  meta.textContent = '';
}

// Media type settings -----------------------------------------------------

const MEDIA_SETTINGS = [
  ['mediaVideoToggle', 'showVideoButtons'],
  ['mediaImageToggle', 'showImageButtons'],
  ['mediaSvgToggle', 'showSvgButtons'],
];

function currentMediaSettings() {
  return {
    video: document.getElementById('mediaVideoToggle').checked,
    image: document.getElementById('mediaImageToggle').checked,
    svg: document.getElementById('mediaSvgToggle').checked,
  };
}

chrome.storage.sync.get(['showVideoButtons', 'showImageButtons', 'showSvgButtons'], (result) => {
  document.getElementById('mediaVideoToggle').checked = result.showVideoButtons !== false;
  document.getElementById('mediaImageToggle').checked = result.showImageButtons !== false;
  document.getElementById('mediaSvgToggle').checked = result.showSvgButtons !== false;
});

for (const [id, storageKey] of MEDIA_SETTINGS) {
  document.getElementById(id).addEventListener('change', (event) => {
    chrome.storage.sync.set({ [storageKey]: event.target.checked });
    if (activeTabId !== null) {
      chrome.tabs.sendMessage(activeTabId, { action: 'mediaSettingsChanged', settings: currentMediaSettings() });
    }
  });
}

// Recording quality (bps) for the Record Video button.
chrome.storage.sync.get('recordVideoBitrate', ({ recordVideoBitrate }) => {
  if (recordVideoBitrate) document.getElementById('recordQuality').value = String(recordVideoBitrate);
});

document.getElementById('recordQuality').addEventListener('change', (event) => {
  chrome.storage.sync.set({ recordVideoBitrate: Number(event.target.value) });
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
      startCaptureMeta();
    } else {
      button.disabled = true;
      button.title = 'A capture is already running in another tab';
    }
  });
}
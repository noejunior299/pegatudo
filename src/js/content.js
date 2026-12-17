const processedElements = new WeakSet();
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

chrome.runtime.onMessage.addListener((message) => {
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
});

window.addEventListener('mediaDiscovered', (event) => {
    log('Discovered media:', event.detail);
    let discovered;
    try {
        discovered = new URL(event.detail.url, location.href).href;
    } catch {
        return;
    }
    // Links the discovered URL to the matching media element.
    document.querySelectorAll('video, img, audio, a').forEach((el) => {
        const url = el.src || el.href;
        if (!url) return;
        try {
            if (new URL(url, location.href).href === discovered) addButtons(el);
        } catch {}
    });
});

let observer = null;

function initialize() {
    log('Initializing');
    run();
    if (observer) return;
    // At document_start the <body> may not exist yet (e.g. YouTube).
    const target = document.body || document.documentElement;
    observer = new MutationObserver(run);
    observer.observe(target, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'href'] });
}

function removeAllUI() {
    document.querySelectorAll('.grab-everything-container').forEach(el => el.remove());
}

function createButtonContainer(element) {
    if (!element.parentElement) return null;

    const container = document.createElement('div');
    container.className = 'grab-everything-container';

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
    `;
    shadowRoot.appendChild(style);

    element.parentElement.style.position = 'relative';
    element.parentElement.appendChild(container);

    return shadowRoot;
}

async function handleDownload(url, element) {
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
            chrome.runtime.sendMessage({ action: 'download', url, filename: `file_${Date.now()}` });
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
        alert('Download failed. See console for details.');
    }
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

    const downloadButton = document.createElement('button');
    downloadButton.textContent = 'Download';
    downloadButton.className = 'grab-everything-button';
    downloadButton.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        handleDownload(element.src || element.href, element);
    };
    shadowRoot.appendChild(downloadButton);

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
    }

    processedElements.add(element);
}

function run() {
    if (!extensionEnabled) return;

    document.querySelectorAll('video, img, audio, a').forEach(el => {
        const url = el.src || el.href;
        if (url && (url.startsWith('blob:') || url.startsWith('data:'))) {
            addButtons(el);
        }
    });
}
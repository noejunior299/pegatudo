// Runs in the page's MAIN world (see manifest.json) to observe the real fetch/XHR.
(() => {
    const originalFetch = window.fetch;
    window.fetch = async function (...args) {
        const response = await originalFetch.apply(this, args);
        try {
            const url = args[0] instanceof Request ? args[0].url : String(args[0]);
            if (response.headers.get('Content-Type')?.match(/video|image/)) {
                window.dispatchEvent(new CustomEvent('mediaDiscovered', { detail: { url, type: 'fetch' } }));
            }
        } catch {}
        return response;
    };

    const originalXhrOpen = window.XMLHttpRequest.prototype.open;
    window.XMLHttpRequest.prototype.open = function (method, url) {
        this.addEventListener('load', () => {
            try {
                if (this.responseURL && this.getResponseHeader('Content-Type')?.match(/video|image/)) {
                    window.dispatchEvent(new CustomEvent('mediaDiscovered', { detail: { url: this.responseURL, type: 'xhr' } }));
                }
            } catch {}
        });
        return originalXhrOpen.apply(this, arguments);
    };
})();

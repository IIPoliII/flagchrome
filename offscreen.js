"use strict";
// FLAGCHROME — offscreen document for clipboard writes.
// MV3 service workers can't write to the clipboard; this document does it on their behalf.

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || !msg.flagchromeOffscreen) return false;
    if (msg.flagchromeOffscreen === "copy") {
        const text = String(msg.text || "");
        const t = document.getElementById("t");
        t.value = text;
        t.select();
        try {
            document.execCommand("copy");
            sendResponse({ ok: true });
        } catch (e) {
            // Fallback to async clipboard API
            navigator.clipboard.writeText(text)
                .then(() => sendResponse({ ok: true }))
                .catch(err => sendResponse({ ok: false, error: String(err) }));
            return true;
        }
    }
    return false;
});

"use strict";
// FLAGCHROME — altered source version of Flagfox 6.1.98 / main.js
// Modifications (May 2026):
//   - browser.webRequest.onHeadersReceived (responseHeaders) -> chrome.webRequest.onResponseStarted
//     which reliably provides the resolved IP for the response. We listen to both to also pick up
//     HSTS headers and HTTP version, where available.
//   - browser.runtime.getBrowserInfo() doesn't exist in Chrome — we skip it.
//   - chrome.tabs.executeScript -> chrome.scripting.executeScript.
//   - Added a chrome.runtime.onMessage listener so the options page can read/write state.

// ---------- web traffic handling ----------

function webTrafficHandler(request) {
    if (TabCache.remember(request))
        tabChangeHandler(request.tabId, { url: request.url });
}

chrome.webRequest.onResponseStarted.addListener(
    webTrafficHandler,
    { urls: ["<all_urls>"], types: ["main_frame"] },
    ["responseHeaders"]
);

// ---------- tab state handling ----------

let iconLookupTimeout = 10000;
sleep(60000).then(() => (iconLookupTimeout = undefined));

function tabChangeHandler(tabId, changeInfo, tabInfo=changeInfo) {
    if (!validateTabId(tabId)) return;
    if (!changeInfo.url) return;
    newLocation(tabInfo.url, tabId, false, iconLookupTimeout).then(updateIcon).catch(Nothing);
}

function tabCloseHandler(tabId) {
    TabCache.forget(tabId);
}

function tabFocusHandler(info) {
    const tabId = (isObject(info) ? info.tabId : null);
    showPendingNotificationsForTabId(tabId);
    // Also refresh the icon for the focused tab (in case it has a cached IP we never showed).
    if (validateTabId(tabId)) {
        chrome.tabs.get(tabId).then(tab => {
            if (tab && tab.url) tabChangeHandler(tabId, { url: tab.url }, tab);
        }).catch(Nothing);
    }
}

chrome.tabs.onUpdated.addListener(tabChangeHandler);
chrome.tabs.onRemoved.addListener(tabCloseHandler);
chrome.tabs.onActivated.addListener(tabFocusHandler);
if (chrome.windows && chrome.windows.onFocusChanged) {
    chrome.windows.onFocusChanged.addListener(tabFocusHandler);
}

function initAllTabs() {
    return chrome.tabs
                  .query({ windowType: "normal" })
                  .then(tabs => {
                       for (let { id, url } of tabs)
                           if (url) tabChangeHandler(id, { url });
                  })
                  .catch(e => console.error("Flagchrome error during tabs initialization:", e));
}

// ---------- WebExtension tab API helpers ----------

const TAB_ID_NONE = chrome.tabs.TAB_ID_NONE;
const validateTabId = (tabId => (isInteger(tabId) && tabId !== TAB_ID_NONE));

function getCurrentTab() {
    return chrome.tabs
                  .query({ windowType: "normal", currentWindow: true, active: true })
                  .then(tabs => tabs[0]);
}

// ---------- content scripts and URL opening ----------

function openURL(url, where = prefs.get("openactionsin")) {
    assert(isNonEmptyString(url), "openURL() requires a URL string!", url, where);
    where = isNonEmptyString(where, 4) ? where : "tabF";
    const foreground = (where[3] !== "B");
    if (where.startsWith("tab")) {
        return getCurrentTab().then(tabC => {
            if (where[3] === "C") return chrome.tabs.update(tabC.id, { url });
            return chrome.tabs.create({ url, active: foreground, openerTabId: tabC ? tabC.id : undefined });
        });
    } else if (where.startsWith("win")) {
        return chrome.windows.create({ url, focused: foreground }).then(win => {
            return (win.tabs && win.tabs[0]) || null;
        });
    }
    return Promise.reject(new Error("invalid open location!"));
}

function setFirstRunPage(url, showOnMinorUpdate=false) {
    chrome.runtime.onInstalled.addListener(({reason, previousVersion}) => {
        let show = false;
        if (reason === "install") show = true;
        else if (reason === "update")
            show = (showOnMinorUpdate || !String(previousVersion).startsWith(FlagfoxInfo.version.major));
        if (show) openURL(url, "tabF");
    });
}

function setGeotoolCookie() {
    return waitGeneralStartup().then(() => {
        const cookieValues = [
            { name: "Flagfox-version",     value: FlagfoxInfo.version.full },
            { name: "Flagfox-IPDBversion", value: IPDB.meta.version        },
            { name: "Flagfox-IPDBhash",    value: IPDB.meta.hmac           }
        ];
        const cookieBase = {
            url: "https://"+GeotoolDomainName+"/",
            secure: true,
            httpOnly: true
        };
        const bakeCookie = (cv => Object.assign(cv, cookieBase));
        return Promise.all(cookieValues.map(bakeCookie).map(c => chrome.cookies.set(c)));
    })
    .catch(e => console.error("Flagchrome error setting cookie to load Geotool action:", e));
}

// MV3 service workers can't use document.execCommand; clipboard writes go through an offscreen
// document. Form fields and JavaScript actions are still handled in-page via content.js.
async function runContentScript(paramsObj, tabId=null) {
    assert(isObject(paramsObj), "runContentScript() requires a parameters object!", paramsObj, tabId);

    if (paramsObj.type === "copystring") {
        return doClipboardWrite(paramsObj.value);
    }

    if (!validateTabId(tabId)) {
        const tab = await getCurrentTab();
        if (!tab) return null;
        tabId = tab.id;
    }

    try {
        await chrome.scripting.executeScript({
            target: { tabId },
            files: ["content.js"]
        });
        return await chrome.tabs.sendMessage(tabId, {
            name: "Flagfox:contentscript",
            data: paramsObj
        });
    } catch (e) {
        console.error("Flagchrome error running content script:", e, tabId, paramsObj);
        return null;
    }
}

// ---------- offscreen document for clipboard writes ----------

let offscreenReady = null;
async function ensureOffscreenDocument() {
    if (offscreenReady) return offscreenReady;
    offscreenReady = (async () => {
        // Prefer chrome.runtime.getContexts (Chrome 116+) when available.
        if (chrome.runtime.getContexts) {
            const url = chrome.runtime.getURL("offscreen.html");
            const existingContexts = await chrome.runtime.getContexts({
                contextTypes: ["OFFSCREEN_DOCUMENT"],
                documentUrls: [url]
            }).catch(() => []);
            if (existingContexts && existingContexts.length > 0) return;
        }
        try {
            await chrome.offscreen.createDocument({
                url: "offscreen.html",
                reasons: ["CLIPBOARD"],
                justification: "Write text to clipboard for Flagchrome actions"
            });
        } catch (e) {
            // "Only a single offscreen document may be created" — already exists, ignore.
            if (!String(e).includes("Only a single")) throw e;
        }
    })();
    return offscreenReady;
}

async function doClipboardWrite(text) {
    if (!isString(text)) return;
    await ensureOffscreenDocument();
    await chrome.runtime.sendMessage({ flagchromeOffscreen: "copy", text });
}

// ---------- metadata ----------

var SystemInfo = {
    platform: {},
    browser: { name: "Chromium", version: "" }
};
var FlagfoxInfo = {
    version: { major: "6.1", full: "6.1.98" },
    id: { static: chrome.runtime.id },
    get debug() { return debug_levels[debug] + " (" + String(debug) + ")"; },
    installation: {},
    ready: false
};

function getFullVersionsString() {
    return LTR(FlagfoxInfo.version.full) + " " + LTR("(" + IPDB.meta.version + ")");
}

function loadEnvironmentMetadata() {
    return Promise.all([
        chrome.management.getSelf().catch(() => null),
        chrome.runtime.getPlatformInfo().catch(() => null)
    ]).then(([selfInfo, platformInfo]) => {
        if (selfInfo) {
            FlagfoxInfo.version.full = selfInfo.version;
            FlagfoxInfo.installation.type = selfInfo.installType;
            FlagfoxInfo.installation.locked = !selfInfo.mayDisable;
        }
        if (platformInfo) SystemInfo.platform = platformInfo;
        // Best-effort browser detection from userAgent.
        try {
            const ua = self.navigator && self.navigator.userAgent || "";
            if (/Edg\//.test(ua)) SystemInfo.browser.name = "Edge";
            else if (/OPR\//.test(ua)) SystemInfo.browser.name = "Opera";
            else if (/Brave/.test(ua)) SystemInfo.browser.name = "Brave";
            else if (/Chrome\//.test(ua)) SystemInfo.browser.name = "Chrome";
            const m = ua.match(/(?:Edg|OPR|Chrome)\/([\d.]+)/);
            if (m) SystemInfo.browser.version = m[1];
        } catch {}
    }).catch(e => console.error("Flagchrome error fetching addon info:", e));
}

// ---------- general addon startup ----------

Promise.all([loadEnvironmentMetadata(), fetchAcceptLanguages(), IPDB.load(), LocalStorageJSON.init()])
       .then(loadAllData)
       .then(() => {
            FlagfoxInfo.ready = true;
            debugLog("Flagchrome " + FlagfoxInfo.version.full + " general startup complete");
       })
       .then(() => Promise.all([maybePrefetchMenuFavicons(), initAllTabs()]))
       .catch(e => console.error("FLAGCHROME STARTUP ERROR", e));

function waitGeneralStartup() {
    return wait(() => FlagfoxInfo.ready);
}

// ---------- options page message bridge ----------

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || typeof msg !== "object" || msg.flagchromeOffscreen) return false;
    handleOptionsMessage(msg).then(rv => sendResponse(rv ?? null)).catch(e => sendResponse({ error: String(e) }));
    return true; // keep channel open for async response
});

async function handleOptionsMessage(msg) {
    switch (msg.cmd) {
        case "getPopupInfo":
            return await getPopupInfo();
        case "getState":
            await waitGeneralStartup();
            return {
                prefs: prefs.all(),
                actions: actions_list.map((a, id) => ({
                    id, name: a.name, template: a.template,
                    custom: !!a.custom, show: !!a.show,
                    iconclick: a.iconclick, hotkey: a.hotkey,
                    localizedName: actions.getLocalizedNameSync(a) || a.name
                })),
                version: FlagfoxInfo.version.full,
                ipdbVersion: IPDB.meta.version
            };
        case "setPref":
            prefs.set(msg.name, msg.value, true);
            await actions.refresh();
            return { ok: true };
        case "setActionShow":
            if (actions.validateID(msg.id)) {
                actions_list[msg.id].show = msg.value ? true : undefined;
                actions.save();
                await actions.refresh();
            }
            return { ok: true };
        case "setActionBinding":
            if (actions.validateID(msg.id)) {
                actions.setBindings(msg.id, msg.bindings);
                actions.save();
                await actions.refresh();
            }
            return { ok: true };
        case "createCustomAction": {
            const id = actions.create();
            const a = actions_list[id];
            a.name = msg.name || "New action";
            a.template = msg.template || "https://example.com/{domainName}";
            a.show = true;
            actions.save();
            await actions.refresh();
            return { ok: true, id };
        }
        case "updateAction": {
            if (actions.validateID(msg.id)) {
                const a = actions_list[msg.id];
                if (msg.name)     a.name = msg.name;
                if (msg.template) a.template = msg.template;
                actions.save();
                await actions.refresh();
            }
            return { ok: true };
        }
        case "deleteAction":
            if (actions.validateID(msg.id)) {
                actions.remove(msg.id);
                actions.save();
                await actions.refresh();
            }
            return { ok: true };
        case "moveAction": {
            if (actions.validateID(msg.id)) {
                const [a] = actions_list.splice(msg.id, 1);
                const newId = Math.max(0, Math.min(actions_list.length, msg.newId));
                actions_list.splice(newId, 0, a);
                actions.save();
                await actions.refresh();
            }
            return { ok: true };
        }
        case "resetAll":
            await prefs.resetAll();
            return { ok: true };
        case "resetNotifications":
            resetNotificationsThisSession();
            return { ok: true };
        case "getCountries":
            return await getFullCountriesList();
        default:
            return { error: "unknown command: " + msg.cmd };
    }
}

async function getPopupInfo() {
    await waitGeneralStartup();

    const tab = await getCurrentTab();
    if (!tab || !isNonEmptyString(tab.url)) {
        return { error: "No active tab URL." };
    }

    const location = await newLocation(tab.url, tab.id, false, 3000);
    await location.getMetadata(["cnames", "title"]).catch(Nothing);
    const effective = location.getEffectiveLocation();

    let geotoolUrl = "";
    let lookupAvailable = Boolean((location.host || location.ip) && !effective.local && !effective.special);
    if (lookupAvailable) {
        const geotoolTemplate = "https://" + GeotoolDomainName + "/?ip={IPaddress}&host={domainName}";
        const parsed = await parseTemplate(geotoolTemplate, location).catch(Nothing);
        geotoolUrl = parsed && parsed.value || "";
        if (geotoolUrl) await setGeotoolCookie().catch(Nothing);
    }

    let status = "";
    if (effective.special) {
        status = getPopupStatusForSpecial(effective.special[0]);
    } else if (!location.ip && location.host) {
        status = "Waiting for an observed network IP.";
    }

    return {
        title: tab.title || location.title || "",
        url: location.url || tab.url,
        host: location.host || "",
        ip: location.ip || "",
        countryCode: location.country || "",
        countryName: location.countryname || "",
        iconUrl: chrome.runtime.getURL(iconPath(effective.icon || "default")),
        geotoolUrl,
        lookupAvailable,
        status
    };
}

function getPopupStatusForSpecial(specialName) {
    switch (specialName) {
        case "localfile": return "Local file.";
        case "internalfile": return "Internal browser page.";
        case "localhost": return "Localhost.";
        case "privateip": return "Private network address.";
        case "offlinemode": return "Offline.";
        case "lookuperror": return "Lookup error.";
        default: return specialName || "";
    }
}

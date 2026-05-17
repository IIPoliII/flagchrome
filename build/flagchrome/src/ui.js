"use strict";
// FLAGCHROME — altered source version of Flagfox 6.1.98 / ui.js
// Modifications (May 2026):
//   - browser.pageAction.* -> chrome.action.* (always-visible toolbar action; no per-tab hiding).
//   - chrome.contextMenus has no onShown/onHidden in Chrome; menus are pre-built and updated on
//     tab focus instead of lazily on menu open.
//   - chrome.action.onClicked fires once per click only; multi-click is detected with a timer.
//   - Action icons are rendered onto a 32x32 canvas because chrome.action.setIcon needs ImageData
//     (it cannot accept a path with a country-flag aspect ratio; flags here are 16x11).
//   - chrome.commands cannot be programmatically updated; we map the manifest's 4 stub commands
//     in order to whatever hotkeys the user assigns.

const notificationsThisSession = new Set();
var resetNotificationsThisSession = (() => notificationsThisSession.clear());

const pendingTabNotifications = new Map();
const pendingTabNotifications_timeout = 600000;

const ipdb_stale_age = 90;

const TOOLTIP_LABEL_SPACING = "   ";
const TOOLTIP_TAG_SPACING   = "    ";

const ICON_BAD  = "⛔";
const ICON_BOLT = "⚡";
const ICON_LOCK = "🔒";

const iconifiedTag = ((iconChar,tagText) => (iconChar + " " + LTR(tagText)));
const getTooltipString = (name => getLoadedString("ttp." + name));
const labeledTooltipLine = ((label,value) => (getTooltipString(label) + TOOLTIP_LABEL_SPACING + value));

// Cache for ImageData generated from icon paths. Service workers can't decode arbitrary images
// without using fetch+createImageBitmap+OffscreenCanvas; we memoize the result per icon path.
const iconImageDataCache = new Map();

async function getIconImageDataForPath(path, sizes=[16, 32]) {
    const cacheKey = path + "|" + sizes.join(",");
    if (iconImageDataCache.has(cacheKey)) return iconImageDataCache.get(cacheKey);

    const response = await fetch(path);
    const blob = await response.blob();
    const bitmap = await createImageBitmap(blob);

    const result = {};
    for (const size of sizes) {
        const canvas = new OffscreenCanvas(size, size);
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        // Letterbox the flag (16x11) into a square canvas, centered vertically.
        const ratio = Math.min(size / bitmap.width, size / bitmap.height);
        const w = bitmap.width * ratio;
        const h = bitmap.height * ratio;
        const x = (size - w) / 2;
        const y = (size - h) / 2;
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(bitmap, x, y, w, h);
        result[size] = ctx.getImageData(0, 0, size, size);
    }
    iconImageDataCache.set(cacheKey, result);
    return result;
}

async function setActionIcon(tabId, imgSrc, tooltipText) {
    try {
        const imageData = await getIconImageDataForPath(imgSrc);
        await chrome.action.setIcon({ tabId, imageData });
    } catch (e) {
        debugWarn("setActionIcon failed for", imgSrc, e);
    }
    await chrome.action.setTitle({ tabId, title: tooltipText || "Flagchrome" });
}

function updateIcon(location) {
    assert(location.tabId !== undefined, "updateIcon() called with a location that isn't for a tab!", location);
    return Promise.all([
        location.getMetadata("cnames"),
        lazyLoadPropertiesFile("tooltip")
    ])
    .then(([location_detail]) => {
        const { tabId, icon, host, protocol, ip, country, countryname, tld_country, tld_countryname, cctld, special, hsts, http } = location_detail.getEffectiveLocation();

        let tooltip = [];

        if (host && host != ip && host.includes("."))
            tooltip.push(labeledTooltipLine("domainname", host));
        if (ip)
            tooltip.push(labeledTooltipLine("ipaddress", LTR(ip)));

        if (countryname)
            tooltip.push(labeledTooltipLine("serverlocation", countryname));
        else if (country === null)
            tooltip.push(labeledTooltipLine("serverlocation", getTooltipString("unknownsite") || "Unknown"));

        if (tld_countryname && (country != tld_country || !cctld))
            tooltip.push(labeledTooltipLine("domainnationality", tld_countryname));

        if (special) {
            let specialLine = getTooltipString(special[0]) || special[0];
            if (special[1])
                specialLine += " " + LTR("(" + special[1] + ")");
            tooltip.push(specialLine);
        }

        if (protocol === "http" || protocol === "ftp") {
            tooltip.push(iconifiedTag(ICON_BAD, "INSECURE "+protocol.toUpperCase()));
        } else {
            let tagsLine = [];
            if (hsts)  tagsLine.push(iconifiedTag(ICON_LOCK, "HSTS"));
            if (http)  tagsLine.push(iconifiedTag(ICON_BOLT, "HTTP/"+http));
            if (tagsLine.length) tooltip.push(tagsLine.join(TOOLTIP_TAG_SPACING));
        }

        setActionIcon(tabId, iconPath(icon), tooltip.join("\n"));

        maybeNotifyForLocation(location_detail);
    });
}

// ---------- click handling ----------

const multiClickWindow = 250;
const pendingClick = { timer: null, tabId: null, clicks: 0 };

chrome.action.onClicked.addListener(function(tab) {
    const id = tab.id;
    const url = tab.url;
    if (!validateTabId(id)) return;

    function completeClickEvent() {
        const clickName = ["","","double","triple"][pendingClick.clicks] + "click";
        const actionID = actions.getMouseBoundActionID(clickName);
        if (actionID !== undefined) {
            newLocation(url, id).then(location => actions.doAction(actionID, location)).catch(Nothing);
        } else if (pendingClick.clicks === 1) {
            // No action bound to single click — open options page as a fallback.
            chrome.runtime.openOptionsPage().catch(Nothing);
        }
        pendingClick.timer = null;
        pendingClick.tabId = null;
        pendingClick.clicks = 0;
    }

    clearTimeout(pendingClick.timer);
    if (pendingClick.tabId === id) {
        pendingClick.clicks++;
        if (pendingClick.clicks === 3) { completeClickEvent(); return; }
    } else {
        pendingClick.tabId = id;
        pendingClick.clicks = 1;
    }
    pendingClick.timer = setTimeout(completeClickEvent, multiClickWindow);
});

// ---------- hotkeys ----------

// Chrome only supports 4 user-settable shortcuts (configured at chrome://extensions/shortcuts),
// declared as stubs in manifest.json. We map them in order to whichever hotkeys the user has
// configured in actions, and let chrome.commands.onCommand fire on the binding ID.
var Hotkeys = {
    max : 4,
    registerAll(hotkeyMap) {
        let bindingMap = new Map();
        let i = 0;
        for (const [, actionID] of hotkeyMap) {
            if (i >= this.max) break;
            bindingMap.set("action-" + i, actionID);
            i++;
        }
        return Promise.resolve(bindingMap);
    },
    validate(hotkeyStr, testAPI=true) {
        // No API access; do a sanity-check format only.
        const parts = hotkeyStr.split("+").filter(p => p.length);
        const valid = (parts.length >= 2 && parts.length <= 3 && ["Alt","Command","Ctrl","MacCtrl"].includes(parts[0]));
        return Promise.resolve({ valid, exists: false });
    }
};

chrome.commands.onCommand.addListener(function(bindingID) {
    actions.ensureLoaded()
           .then(getCurrentTab)
           .then(newLocationForTab)
           .then(location => actions.doAction(actions.getKeyboardBoundActionID(bindingID), location))
           .catch(Nothing);
});

// ---------- context menus ----------

const FLAGCHROME_MENU_ROOT = "flagchrome:root";
const FLAGCHROME_MENU_ITEM_PREFIX = "flagchrome:item:";
const FLAGCHROME_MENU_OPTIONS = "flagchrome:options";

// Chrome contextMenus contexts available to us.
const CHROME_MENU_CONTEXTS = ["action", "page", "frame", "link", "image", "audio", "video"];

let menuItemsBuilt = false;

function resetAllMenus() {
    menuItemsBuilt = false;
    return chrome.contextMenus.removeAll().then(() => buildContextMenus()).catch(Nothing);
}

async function buildContextMenus() {
    if (menuItemsBuilt) return;
    menuItemsBuilt = true;

    await actions.ensureLoaded();
    await lazyLoadPropertiesFile("actions").catch(Nothing);

    const visibleActions = actions.getMenuVisibleActions();
    const actionIDs = actions.getActionIdsMap();

    // Single top-level Flagchrome submenu containing all visible actions, then a separator,
    // then Options. This works inside any context Chrome supports.
    chrome.contextMenus.create({
        id: FLAGCHROME_MENU_ROOT,
        title: "Flagchrome",
        contexts: CHROME_MENU_CONTEXTS
    }, () => void chrome.runtime.lastError);

    for (const action of visibleActions) {
        const actionId = actionIDs.get(action);
        chrome.contextMenus.create({
            id: FLAGCHROME_MENU_ITEM_PREFIX + actionId,
            parentId: FLAGCHROME_MENU_ROOT,
            title: actions.getLocalizedNameSync(action) || action.name,
            contexts: CHROME_MENU_CONTEXTS
        }, () => void chrome.runtime.lastError);
    }

    chrome.contextMenus.create({
        id: "flagchrome:separator",
        parentId: FLAGCHROME_MENU_ROOT,
        type: "separator",
        contexts: CHROME_MENU_CONTEXTS
    }, () => void chrome.runtime.lastError);

    chrome.contextMenus.create({
        id: FLAGCHROME_MENU_OPTIONS,
        parentId: FLAGCHROME_MENU_ROOT,
        title: getLoadedString("act.options") || "Options…",
        contexts: CHROME_MENU_CONTEXTS
    }, () => void chrome.runtime.lastError);
}

function getActionIDfromMenuItemID(menuItemID) {
    if (menuItemID === FLAGCHROME_MENU_OPTIONS) return "options";
    if (menuItemID.startsWith(FLAGCHROME_MENU_ITEM_PREFIX))
        return parseInt(menuItemID.slice(FLAGCHROME_MENU_ITEM_PREFIX.length), 10);
    return null;
}

function getTopPriorityUrlFromMenuEvent(info) {
    for (const prop of ["srcUrl","linkUrl","frameUrl","pageUrl"])
        if (isNonEmptyString(info[prop])) return info[prop];
    return null;
}

function getOpenInModeForMenuEvent(info) {
    // Chrome's contextMenus.onClicked doesn't include modifier info, so we always use the user's
    // configured default.
    return undefined;
}

function newLocationForMenuEvent(info, tab) {
    const targetUrl = getTopPriorityUrlFromMenuEvent(info);
    if (targetUrl && tab && tab.url === targetUrl) return newLocationForTab(tab);
    if (targetUrl) return newLocation(targetUrl);
    if (tab) return newLocationForTab(tab);
    return Promise.resolve(new Location("?"));
}

chrome.contextMenus.onClicked.addListener(function(info, tab) {
    newLocationForMenuEvent(info, tab).then(location => {
        const actionID = getActionIDfromMenuItemID(info.menuItemId);
        if (actionID === null) return;
        actions.doAction(actionID, location, getOpenInModeForMenuEvent(info));
    });
});

// ---------- notifications ----------

function createNewNotificationObject(type, msgID, msgParams) {
    assert(isNonEmptyString(type,3) && isNonEmptyString(msgID,3) && isArray(msgParams), "invalid args");

    const msgPrefName = "warn." + type;
    let disableAfterShowing = false;
    switch (prefs.get(msgPrefName)) {
        case "disabled": return Promise.reject("disabled");
        case "once":     disableAfterShowing = true; break;
        case "enabled":  break;
    }

    if (notificationsThisSession.has(msgID)) return Promise.reject("duplicate");
    notificationsThisSession.add(msgID);

    const msgStringName = "msg." + type;
    return getStringF(msgStringName, msgParams)
           .then(msgStringValue => Promise.resolve({
                type,
                arg: {
                    type    : "basic",
                    title   : "Flagchrome",
                    message : msgStringValue || "",
                    iconUrl : chrome.runtime.getURL(iconPath(type == "stale" ? "special/error" : "special/global"))
                }
           }));
}

function showNotification({type, arg}) {
    return new Promise(resolve => {
        chrome.notifications.create("Flagchrome:"+type, arg, id => resolve(id));
    });
}

function maybeShowNotification(notification, tabId) {
    if (!validateTabId(tabId))
        return Promise.resolve(showNotification(notification));

    let pending = pendingTabNotifications.get(tabId);
    if (!pending) { pending = new Map(); pendingTabNotifications.set(tabId, pending); }
    pending.set(notification.type, notification);

    return showPendingNotificationsForTabId(null)
    .then(shown => {
        if (shown) return Promise.resolve();
        pending.set("timeouttime", Date.now() + pendingTabNotifications_timeout);
        const notifyTimeout_wait = (timeout => sleep(timeout).then(notifyTimeout_check));
        const notifyTimeout_check = (() => {
            let timeouttime_latest = pending.get("timeouttime");
            if (Date.now() >= timeouttime_latest)
                return pendingTabNotifications.delete(tabId) ? Promise.reject(new Error("timeout"))
                                                             : Promise.resolve();
            return notifyTimeout_wait(timeouttime_latest - Date.now());
        });
        return notifyTimeout_wait(pendingTabNotifications_timeout);
    });
}

function showPendingNotificationsForTabId(tabId=null) {
    if (tabId === null)
        return getCurrentTab().then(tab => tab ? showPendingNotificationsForTabId(tab.id) : false);
    let pending = pendingTabNotifications.get(tabId);
    if (!pending) return Promise.resolve(false);

    let notifications = [];
    for (let notification of pending.values())
        if (notification && notification.type)
            notifications.push(showNotification(notification));
    pendingTabNotifications.delete(tabId);
    return Promise.all(notifications).then(() => Promise.resolve(true));
}

function queueNewNotification(tabId, type, msgID=type, msgParams=[]) {
    return createNewNotificationObject(type, msgID, msgParams)
    .then(notification => maybeShowNotification(notification, tabId))
    .catch(Nothing);
}

function maybeNotifyForLocation({tabId, country, tld_country, countryname, tld_countryname, tld, proxied}) {
    return wait(() => isInteger(IPDB.meta.age))
          .then(() => {
              let notifications = [];
              if (proxied) notifications.push(queueNewNotification(tabId, "proxy"));
              if (IPDB.meta.age >= ipdb_stale_age) notifications.push(queueNewNotification(null, "stale"));
              return Promise.all(notifications);
          })
          .catch(Nothing);
}

// ---------- prefetch menu favicons (no-op stub — Chrome contextMenus icons aren't lazy) ----------

function maybePrefetchMenuFavicons() { return Promise.resolve(); }

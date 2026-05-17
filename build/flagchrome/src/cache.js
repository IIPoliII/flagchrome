"use strict";
// FLAGCHROME — altered source version of Flagfox 6.1.98 / cache.js
// Modifications (May 2026):
//   - Chrome has no `dns` API. HostCache.lookup() no longer resolves DNS; it just
//     returns what was cached from webRequest.onResponseStarted observations.
//   - Favicon cache uses chrome.storage.session via the LocalStorageJSON shim in util.js.

const numeric = (/^\d+$/);
const brackets = (/[\[\]]/g);
const dots = (/\./g);
const colons = (/\:/g);

const inOfflineMode = (() => !self.navigator || !self.navigator.onLine);

const stripWWW = (host => (host.startsWith("www.") ? host.substr(4) : host));

const detectModernHTTP = (status => {
    if (!status) return null;
    let pos = status.indexOf("HTTP/");
    if (pos === -1) return null;
    pos += 5;
    const major = status[pos];
    if (major === "1") return null;
    return major;
});

const detectHSTS = (({name, value}) => (name && name.toLowerCase() === "strict-transport-security"
                                    && value && parseInt(value.substring(value.indexOf("=")+1), 10) >= 86400));

const detectIP = (host => ((host.countChar(colons) >= 2 && !host.includes("@"))
                        || (host.countChar(dots) == 3 && numeric.test(host.suffixAfter(".")))
));
const rawIPHostToIPString = (host => host.replace(brackets, ""));

const getDay = (() => Math.floor(Date.now()/86400000));
defineLazyTmpGetter(self, "today", 3600000, getDay);

const TabCache = {
    cache : new Map(),

    lookup(tabId) {
        return this.cache.has(tabId) ? this.cache.get(tabId) : { tabId } ;
    },

    remember({url, ip, tabId, type, statusLine, responseHeaders}) {
        if (!validateTabId(tabId)) return false;

        const host = stripWWW(parseURL(url).host);
        if (!host) return false;

        const cacheObj = { tabId, host };

        if (responseHeaders && responseHeaders.some(detectHSTS))
            cacheObj.hsts = true;

        const httpVersion = detectModernHTTP(statusLine);
        if (httpVersion) cacheObj.http = httpVersion;

        if (!ip && detectIP(host)) {
            ip = rawIPHostToIPString(host);
        }

        // Detect incognito tabs (async; will be set shortly after this returns).
        chrome.tabs.get(tabId).then(({incognito}) => {
            cacheObj.private = Boolean(incognito);
        }).catch(() => { cacheObj.private = false; });

        HostCache.remember(host, ip, cacheObj);

        this.forget(tabId);
        this.cache.set(tabId, cacheObj);
        return true;
    },

    forget(tabId) {
        const cacheObj = this.cache.getAndDelete(tabId);
        if (cacheObj) {
            HostCache.forget(cacheObj.host, cacheObj, (cacheObj.private !== false));
        }
    }
};

const HostCache = {
    cache : new Map(),

    timeout_clear : 10000,
    retry_interval : 2000,

    // Without a DNS API, this just checks what we've cached from webRequest. If we don't have
    // an IP for the host, we wait up to timeout_lookup for one to arrive before giving up.
    lookup(host, timeout_lookup) {
        if (!isNonEmptyString(host))
            return Promise.reject(new Error("HostCache.lookup() requires a host string!"));
        host = stripWWW(host);
        if (this.cache.has(host)) {
            const cacheObj = this.cache.get(host);
            if (cacheObj.ip) return Promise.resolve(this.remember(host));
        }
        if (timeout_lookup > 0) {
            return sleep(this.retry_interval).then(() => this.lookup(host, timeout_lookup - this.retry_interval));
        }
        return Promise.reject(new Error("no cached IP for host (Chrome has no DNS API)"));
    },

    remember(host, ip, holder) {
        let cacheObj = this.cache.get(host);
        if (!cacheObj) {
            cacheObj = new RefTrackedObject({ host, ip });
            if (ip && ip !== host) {
                this.cache.set(host, cacheObj);
            }
        } else if (ip) {
            cacheObj.ip = ip;
        }
        return cacheObj.trackRef(holder);
    },

    forget(host, holder, immediately) {
        const cacheObj = this.cache.get(host);
        if (cacheObj && cacheObj.dropRef(holder).noRefs()) {
            (immediately ? Promise.resolve() : sleep(this.timeout_clear)).then(() => {
                if (cacheObj.noRefs() && this.cache.delete(host)) { /* ok */ }
            });
        }
    }
};

const FaviconCache = {
    key_prefix : "cache:",

    expiration_days : 30,
    expiration_days_fail : 1,

    timeout_fetch : 2000,
    timeout_prefetch : 60000,

    async fetch(url, timeout=this.timeout_fetch, fallback=true) {
        if (!isNonEmptyString(url)) return "";
        if (!url.startsWith("http")) return url; // local

        await LocalStorageJSON.init();

        const key = this.key_prefix + url;
        const cacheObj = LocalStorageJSON.get(key);
        if (cacheObj && this.validate(key, cacheObj)) {
            if (cacheObj.uri) return cacheObj.uri;
            if (fallback) return iconPath("default");
            throw new Error("cached failure");
        }
        if (cacheObj) LocalStorageJSON.remove(key);

        try {
            const dataURI = await withTimeLimit(getDataURIforImageURL(url, 16), timeout);
            if (!isString(dataURI) || !dataURI.startsWith("data:image/"))
                throw new Error("invalid data URI");
            LocalStorageJSON.set(key, { day: self.today, uri: dataURI });
            return dataURI;
        } catch (e) {
            if (!inOfflineMode())
                LocalStorageJSON.set(key, { day: self.today, uri: null });
            if (fallback) return iconPath("default");
            throw e;
        }
    },

    urlFromActionTemplate(template) {
        return newLocationForActionTemplate(template).getFavicon();
    },

    fetchForActions(actionsArray, timeout, fallback) {
        assert(isArray(actionsArray), "FaviconCache.fetchForActions() requires an array of actions!", actionsArray);
        return Promise.all(actionsArray.map(a => this.fetch(this.urlFromActionTemplate(a.template), timeout, fallback)));
    },

    forget(url) {
        LocalStorageJSON.remove(this.key_prefix + url);
    },

    validate(key, value) {
        if (!isNonEmptyString(key) || !isObject(value) || !isInteger(value.day)) return false;
        const age = self.today - value.day;
        if (age < -1) return false;
        return isNonEmptyString(value.uri) ? age < this.expiration_days
                                           : age < this.expiration_days_fail;
    },

    cull() {
        if (!LocalStorageJSON._ready) return;
        const keys_used = new Set(actions_list.map(a => (this.key_prefix + this.urlFromActionTemplate(a.template))));
        const keys_trash = LocalStorageJSON.keys().filter(key => key.startsWith(this.key_prefix) && (!keys_used.has(key) || !this.validate(key, LocalStorageJSON.get(key))));
        for (const key of keys_trash) LocalStorageJSON.remove(key);
    },

    clear() {
        const keys_trash = LocalStorageJSON.keys().filter(key => key.startsWith(this.key_prefix));
        for (const key of keys_trash) LocalStorageJSON.remove(key);
    }
};

function RefTrackedObject(propsObj) {
    Object.assign(this, propsObj);
    this.references = new Set();
}

RefTrackedObject.prototype = {
    trackRef(holder) { if (holder !== undefined) this.references.add(holder); return this; },
    dropRef(holder)  { if (holder !== undefined) this.references.delete(holder); return this; },
    noRefs()         { return this.references.size === 0; }
};

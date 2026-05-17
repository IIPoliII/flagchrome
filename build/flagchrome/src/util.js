"use strict";
// FLAGCHROME — altered source version of Flagfox 6.1.98 / util.js
// Modifications (May 2026): switched `this` to `self` for service worker context;
// otherwise identical to the original. See LICENSE.flagfox.

const debug = 0;
const debug_levels = ["disabled", "logging", "events", "menus", "cache", "traffic"];

const Nothing = (() => {});
const Identity = (x => x);

const maybe     = (x => (x ? x : undefined));
const maybeBool = (x => (x ? true : undefined));

const isDebugLevelEnabled = (debug ? (name => (debug_levels.indexOf(name) <= debug)) : (() => false));

function assert(expectation, message, ...args) {
    if (expectation) return;
    message = "ASSERTION FAILED: " + message;
    console.error(message, ...args);
    throw new Error(message.dropSuffix(":"));
}

const debugAssert = (debug ? assert : Nothing);
const debugLog   = (debug ? console.log   : Nothing);
const debugWarn  = (debug ? console.warn  : Nothing);
const debugError = (debug ? console.error : Nothing);

const debugLog_events  = (isDebugLevelEnabled("events")  ? ((...args) => console.info("[EVENTS]",  ...args)) : Nothing);
const debugLog_cache   = (isDebugLevelEnabled("cache")   ? ((...args) => console.info("[CACHE]",   ...args)) : Nothing);
const debugLog_menus   = (isDebugLevelEnabled("menus")   ? ((...args) => console.info("[MENUS]",   ...args)) : Nothing);
const debugLog_traffic = (isDebugLevelEnabled("traffic") ? ((...args) => console.info("[TRAFFIC]", ...args)) : Nothing);

const isBoolean  = (x => (typeof x === "boolean"));
const isNumber   = (x => (typeof x === "number"));
const isString   = (x => (typeof x === "string"));
const isFunction = (x => (typeof x === "function"));

const isInteger = Number.isInteger;
const isArray = Array.isArray;

const isSet = (x => (x instanceof Set));
const isMap = (x => (x instanceof Map));

const isRegExp = (x => (x instanceof RegExp));

const isObject = (x => (typeof x === "object" && x !== null && !isArray(x)));

const isNonEmptyString = ((x,min=1) => (isString(x) && x.length >= min));
const isNonEmptyArray  = ((x,min=1) => (isArray(x)  && x.length >= min));

const isNonEmptySet = ((x,min=1) => (isSet(x) && x.size >= min));
const isNonEmptyMap = ((x,min=1) => (isMap(x) && x.size >= min));

const isIntegerInRange = ((x,a,b) => (isInteger(x) && a <= x && x <= b));

const escapableChars = (/\W/g);
const escapeJSstring = (str => str.replace(escapableChars, "\\$&"));

const maybeArray = (x => ((x === undefined || x === null) ? [] : (isArray(x) ? x : [x])));

function range(a,b) {
    const r = new Array(b-a+1).fill(0);
    r.forEach((u,i,s) => (s[i] = i+a));
    return r;
}

const matchLineStart = (/^/gm);
function objToSimpleString(obj,indent=4) {
    if (isInteger(indent))
        indent = String(" ").repeat(indent);
    let doIndent = Identity;
    if (isString(indent))
        doIndent = (str => str.replace(matchLineStart, indent));
    const lines = [];
    for (let [p,v] of Object.entries(obj)) {
        if (isObject(v))
            lines.push(p + ":\n" + objToSimpleString(v));
        else if (isArray(v))
            lines.push(p + ": [" + v.join(", ") + "]");
        else
            lines.push(p + ": " + String(v));
    }
    return doIndent(lines.join("\n"));
}

function sleep(t) {
    return new Promise(resolve => setTimeout(resolve,t));
}

function repeat(interval,doJob) {
    return sleep(interval)
          .then(() => doJob() ? Promise.resolve() : repeat(interval,doJob))
          .catch(Nothing);
}

function wait(doJob,timeout=60000) {
    let elapsed = 0, tick = 1;
    return (function tock() {
        if (doJob())
            return Promise.resolve();
        else if ((elapsed+=tick) < timeout)
            return sleep(tick*=2).then(tock).catch(Nothing);
        else
            return Promise.reject(new Error("timeout"));
    })();
}

function defineLazyGetter(obj,name,getter) {
    Object.defineProperty(obj,name, {
        get() {
            delete obj[name];
            const value = getter.apply(obj);
            Object.defineProperty(obj,name, {
                value, writable: true, configurable: true, enumerable: true
            });
            return value;
        },
        configurable: true, enumerable: true
    });
}

function defineLazyTmpGetter(obj,name,timeout,getter) {
    defineLazyGetter(obj,name, () => {
        defineLazyGetter(obj,name,getter);
        sleep(timeout).then(() => {
            delete obj[name];
            defineLazyTmpGetter(obj,name,timeout,getter);
        });
        return obj[name];
    });
}

function defineTypeExtension(type,name,method) {
    if (!type.prototype.hasOwnProperty(name)) {
        Object.defineProperty(type.prototype, name, {
            value: method, writable: false, configurable: false, enumerable: false
        });
    }
}

function defineTypeExtensions(scope,extObj) {
    for (const type of Object.keys(extObj))
        for (const name of Object.keys(extObj[type]))
            defineTypeExtension(scope[type], name, extObj[type][name]);
}

// CHANGE FROM FLAGFOX: original used `this`; service-worker global is `self`.
defineTypeExtensions(self, {
    String : {
        replaceAll(find,replacer) {
            if (!isRegExp(find))
                find = new RegExp(escapeJSstring(String(find)),"g");
            return this.replace(find,replacer);
        },
        dropSuffix(suffix) {
            return (this.endsWith(suffix) && suffix.length) ? this.slice(0,-suffix.length) : this.valueOf();
        },
        suffixAfter(sep) {
            const pos = this.lastIndexOf(sep);
            return pos !== -1 ? this.substring(pos+sep.length) : this.valueOf();
        },
        prefixBefore(sep) {
            const pos = this.indexOf(sep);
            return pos !== -1 ? this.substring(0,pos) : this.valueOf();
        },
        splitOnce(sep) {
            const pos = this.indexOf(sep);
            return pos !== -1 ? [this.substring(0,pos), this.substring(pos+sep.length)] : [this.valueOf()];
        },
        splitChunks(count) {
            return this.match(new RegExp(".{1,"+Number(count)+"}","g"));
        },
        countChar(find) {
            return this.length - this.replaceAll(find,"").length;
        }
    },
    Map : {
        getAndDelete(key) {
            const value = this.get(key);
            this.delete(key);
            return value;
        }
    },
    Array : {
        flat(depth=1) {
            if (depth < 1) return Array.from(this);
            const flattened = [].concat(...this);
            return (depth > 1 && flattened.some(isArray)) ? flattened.flat(depth-1) : flattened;
        },
        flatMap(mapFn) {
            return this.map(mapFn).flat(1);
        }
    }
});

// MV3 service workers can't use document.createElement; use OffscreenCanvas/ImageBitmap instead.
// Returns a data URI for an image URL, used by the favicon cache.
async function getDataURIforImageURL(url, size) {
    const response = await fetch(url, { credentials: "omit" });
    if (!response.ok) throw new Error("fetch failed: " + response.status);
    const blob = await response.blob();
    const bitmap = await createImageBitmap(blob);
    const w = isInteger(size) ? size : (isArray(size) ? size[0] : bitmap.width);
    const h = isInteger(size) ? size : (isArray(size) ? size[1] : bitmap.height);
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext("2d");
    ctx.drawImage(bitmap, 0, 0, w, h);
    const outBlob = await canvas.convertToBlob({ type: "image/png" });
    return await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(outBlob);
    });
}

// MV3 service workers can't use localStorage. We back the favicon cache with chrome.storage.session
// (in-memory, survives SW restarts during a browser session). All access is async.
const LocalStorageJSON = {
    _cache: new Map(),
    _ready: false,
    _readyPromise: null,
    init() {
        if (this._readyPromise) return this._readyPromise;
        this._readyPromise = chrome.storage.session.get(null).then(data => {
            for (const [k, v] of Object.entries(data || {})) {
                try { this._cache.set(k, JSON.parse(v)); } catch { /* ignore */ }
            }
            this._ready = true;
        }).catch(e => { console.warn("Flagchrome session storage init failed:", e); this._ready = true; });
        return this._readyPromise;
    },
    get(key) {
        return this._cache.get(key) ?? null;
    },
    set(key, value) {
        this._cache.set(key, value);
        chrome.storage.session.set({ [key]: JSON.stringify(value) }).catch(() => {});
    },
    remove(key) {
        this._cache.delete(key);
        chrome.storage.session.remove(key).catch(() => {});
    },
    clear() {
        this._cache.clear();
        chrome.storage.session.clear().catch(() => {});
    },
    keys() {
        return Array.from(this._cache.keys());
    }
};

function withTimeLimit(job, timeout) {
    return Promise.race([job, sleep(timeout).then(() => Promise.reject(new Error("timeout")))]);
}

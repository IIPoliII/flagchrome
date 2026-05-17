"use strict";
// FLAGCHROME — altered source version of Flagfox 6.1.98 / location.js
// Modifications (May 2026): minor changes for Chrome (TAB_ID_NONE constant kept,
// removed nsIEffectiveTLDService comment, validateTabId works the same).

function iconPath(name) { return "/icons/" + name + ".png"; }

const GeotoolDomainName = "iplookup.flagfox.net";
const FlagfoxForumDomainName = "flagfox.net";
const FlagfoxBlogDomainName = "flagfox.wordpress.com";

const favicons_ownlogos = new Map([
    [GeotoolDomainName, "/icons/default.png"],
    [FlagfoxForumDomainName, "/icons/default.png"],
    [FlagfoxBlogDomainName, "/icons/default.png"]
]);

// Firefox-specific neterror detection via favicon — not applicable in Chrome; treat as no-op.
const isNetErrorIcon = (favIconUrl => false);

const preprotocols = [
    { prefix: "formfield:", endchar: "|" },
    { prefix: "about:reader?url=" },
    { prefix: "view-source:" },
    { prefix: "blob:" },
    { prefix: "jar:", endchar: "!" }
];

const blank_address_URLs = new Set(["about:blank", "chrome://newtab/", "chrome://new-tab-page/", "edge://newtab/", "?", ""]);

const meaningless_ccTLDs = new Set([
    "ad","as","bz","cc","cd","co","dj","fm","io","la","me","ms","nu","sc","sr","su","tv","tk","ws",
    "am","gl","ly","to",
    "ap","eu"
]);

const country_gTLDs = new Map([
    ["US", ["edu","gov","mil"]],
    ["GB", ["uk"]],
    ["AE", ["xn--mgbaam7a8h","abudhabi","dubai","xn--mgbca7dzdo"]],
    ["AM", ["xn--y9a3aq"]],
    ["AT", ["tirol","wien"]],
    ["AU", ["melbourne","sydney"]],
    ["BD", ["xn--54b7fta0cc"]],
    ["BE", ["brussels","gent","vlaanderen"]],
    ["BG", ["xn--90ae"]],
    ["BH", ["xn--mgbcpq6gpa1a"]],
    ["BR", ["rio"]],
    ["BY", ["xn--90ais"]],
    ["CA", ["quebec"]],
    ["CH", ["swiss","zuerich"]],
    ["CN", ["xn--fiqs8s","xn--fiqz9s","xn--1qqw23a","xn--xhq521b"]],
    ["DE", ["bayern","berlin","cologne","hamburg","koeln","nrw","ruhr","saarland"]],
    ["DZ", ["xn--lgbbat1ad8j"]],
    ["EG", ["xn--wgbh1c"]],
    ["ES", ["bcn","barcelona","gal","madrid"]],
    ["EU", ["xn--e1a4c","xn--qxa6a"]],
    ["FI", ["helsinki"]],
    ["FR", ["alsace","bzh","corsica","paris"]],
    ["GB", ["cymru","london","scot","wales"]],
    ["GE", ["xn--node"]],
    ["GR", ["xn--qxam"]],
    ["HK", ["xn--j6w193g"]],
    ["HU", ["budapest"]],
    ["IE", ["irish"]],
    ["IN", ["xn--h2brj9c","xn--mgbbh1a71e","xn--fpcrj9c3d","xn--gecrj9c","xn--s9brj9c","xn--xkc2dl3a5ee0h","xn--45brj9c","xn--2scrj9c","xn--rvc1e0am3e","xn--45br5cyl","xn--3hcrj9c","xn--mgbbh1a","xn--h2breg3eve","xn--h2brj9c8c","xn--mgbgu82a"]],
    ["IQ", ["xn--mgbtx2b"]],
    ["IR", ["xn--mgba3a4f16a"]],
    ["JO", ["xn--mgbayh7gpa"]],
    ["JP", ["kyoto","nagoya","okinawa","osaka","ryukyu","tokyo","yokohama"]],
    ["KR", ["xn--3e0b707e"]],
    ["KZ", ["xn--80ao21a"]],
    ["LA", ["xn--q7ce6a"]],
    ["LK", ["xn--fzc2c9e2c","xn--xkc2al3hye2a"]],
    ["MA", ["xn--mgbc0a9azcg"]],
    ["MK", ["xn--d1alf"]],
    ["MN", ["xn--l1acc"]],
    ["MO", ["xn--mix082f","xn--mix891f"]],
    ["MR", ["xn--mgbah1a3hjkrd"]],
    ["MY", ["xn--mgbx4cd0ab"]],
    ["NL", ["amsterdam","frl"]],
    ["NZ", ["kiwi"]],
    ["OM", ["xn--mgb9awbf"]],
    ["PK", ["xn--mgbai9azgqp6j"]],
    ["PS", ["xn--ygbi2ammx"]],
    ["QA", ["xn--wgbl6a","doha"]],
    ["RS", ["xn--90a3ac"]],
    ["RU", ["xn--p1ai","moscow","xn--80adxhks","xn--p1acf"]],
    ["SA", ["xn--mgberp4a5d4ar"]],
    ["SD", ["xn--mgbpl2fh"]],
    ["SE", ["stockholm"]],
    ["SG", ["xn--yfro4i67o","xn--clchc0ea0b2g2a9gcd"]],
    ["SY", ["xn--ogbpf8fl"]],
    ["TH", ["xn--o3cw4h"]],
    ["TN", ["xn--pgbs0dh"]],
    ["TR", ["ist","istanbul"]],
    ["TW", ["xn--kprw13d","xn--kpry57d","taipei"]],
    ["UA", ["xn--j1amh"]],
    ["US", ["boston","miami","nyc","vegas"]],
    ["YE", ["xn--mgb2ddes"]],
    ["ZA", ["capetown","durban","joburg"]]
].flatMap(([cc,tlds]) => tlds.map(tld => [tld,cc])));

const common_eTLD_components = new Set([
    "com","edu","gov","int","mil","net","org",
    "jobs","name",
    "aero","info","mobi","ngo","pro",
    "biz","coop","hotel","museum","travel","web",
    "art","arts","firm","gob","ltd","nom","sch","store","rec",
    "k12","lib"
]);

const ccTLD = (/^[a-z]{2}$/i);

function stripPreProtocols(url) {
    for (const pp of preprotocols) {
        if (url.startsWith(pp.prefix)) {
            const innerURL = decodeURIComponent(url.substring(pp.prefix.length, (pp.endchar ? url.indexOf(pp.endchar) : undefined)));
            if (innerURL.includes(":"))
                url = innerURL;
        }
    }
    return url;
}

function safeURL(url) {
    try {
        this.parsed = new URL(url);
    } catch {
        this.parsed = { protocol: String(url).prefixBefore(":"), hostname: "", pathname: "" };
    }
}

safeURL.prototype = {
    get protocol() { return this.parsed.protocol.dropSuffix(":").toLowerCase(); },
    get host()     { return this.parsed.hostname.dropSuffix(".").toLowerCase(); },
    get path()     { return this.parsed.pathname; }
};

function parseURL(url) { return new safeURL(url); }

function dissectDomain(host) {
    const dot = ".";
    let levels = host.split(dot);
    let rv = {};
    rv.tld = levels.pop();
    if (levels.length > 1 && levels[0] === "www") {
        levels.shift();
        rv.www = true;
    }
    rv.etld = rv.tld;
    while (levels.length > 1) {
        let next = levels[levels.length-1];
        if ( !(next.length <= 2 || common_eTLD_components.has(next)) )
            break;
        rv.etld = levels.pop() + dot + rv.etld;
    }
    if (levels.length !== 0) {
        rv.host_main = levels.pop();
        rv.host_base = rv.host_main + dot + rv.etld;
        rv.host_sub = levels.join(dot);
    } else {
        rv.host_base = rv.etld;
        rv.host_sub = rv.host_main = "";
    }
    return rv;
}

function newLocation(url, tabId, neterror, lookuptimeout) {
    url = (isNonEmptyString(url) ? url : undefined);
    tabId = (validateTabId(tabId) ? tabId : undefined);
    if (url !== undefined) {
        return (new Location(url, tabId, neterror)).lookup(lookuptimeout);
    }
    if (tabId !== undefined) {
        return chrome.tabs
                      .get(tabId)
                      .then(tab => {
                          url = tab.url;
                          if (isNonEmptyString(url))
                              return newLocation(url, tabId, false, lookuptimeout);
                          return Promise.reject(new Error("newLocation() was passed an ID for a tab without a URL!"));
                      });
    }
    return Promise.reject(new Error("newLocation() needs a URL or tab ID!"));
}

const newLocationForTab = (({url, id}) => newLocation(url, id, false));

const isLocation = (x => (x instanceof Location));

function Location(url, tabId, neterror) {
    assert(isString(url), "Location() requires a URL string!");

    if (url === "?") {
        this.url = this.host = this.protocol = "?";
        this.local = true;
        return;
    }

    this.url = stripPreProtocols(url);

    if (tabId !== undefined) {
        this.tabId = tabId;
        const cacheObj = TabCache.lookup(tabId);
        if (cacheObj.hsts) this.hsts = true;
        if (cacheObj.http) this.http = cacheObj.http;
        if (cacheObj.proxied) this.proxied = true;
    }

    if (neterror) this.error = true;

    const parsed = parseURL(this.url);
    this.host = parsed.host;
    this.protocol = parsed.protocol;

    switch (this.protocol) {
        case "data":
            this.icon = "special/script";
            this.special = ["datauri", this.url.prefixBefore(",")];
            this.local = false;
            break;
        case "javascript":
            this.icon = "special/script";
            this.local = false;
            break;
        case "file":
            this.icon = "special/localfile";
            this.special = ["localfile"];
            this.local = true;
            break;
        case "about":
        case "chrome":
        case "chrome-extension":
        case "edge":
        case "brave":
        case "opera":
            this.icon = "special/about";
            this.special = ["internalfile", this.url.prefixBefore("?"), (blank_address_URLs.has(this.url) ? "HIDE" : "SHOW")];
            this.local = true;
            break;
        case "resource":  case "moz-icon":  case "moz-extension":  case "blob":
            this.icon = "special/resource";
            this.special = ["internalfile", this.protocol+"://"];
            this.local = true;
            break;
        case "copystring":
            this.icon = "copy";
            this.local = true;
            break;
        default:
            break;
    }
}

Location.prototype.lookup = function(timeout) {
    if (!this.host || this.country !== undefined || this.special !== undefined)
        return Promise.resolve(this);

    if (this.lookupInProgress)
        return wait(() => !this.lookupInProgress).then(() => Promise.resolve(this));
    this.lookupInProgress = true;

    return IPDB.lookupByHost(this.host, timeout)
               .then(({ip, code}) => {
                   this.ip = ip;
                   switch (code) {
                       case "-A":  case "-B":  case "-C":
                           this.icon = "special/privateip";
                           this.local = true;
                           break;
                       case "-L":
                           this.icon = "special/localhost";
                           this.local = true;
                           break;
                       case "A1":  case "A2":
                       case "AP":
                       case null:
                           this.icon = "special/global";
                       case undefined:
                           this.local = (ip ? false : undefined);
                           break;
                       default:
                           assert(isString(code) && code.length === 2, "IPDB error: got bogus country code", code, this);
                           this.icon = "flags/" + code.toLowerCase();
                           this.local = false;
                           break;
                   }
                   this.country = code;
               })
               .catch(console.error)
               .then(() => {
                   delete this.lookupInProgress;
                   return Promise.resolve(this);
               });
};

Location.prototype.getFavicon = function() {
    if (this.host && prefs.get("showfavicons")) {
        if (favicons_ownlogos.has(this.host)) return favicons_ownlogos.get(this.host);
        if (this.protocol.startsWith("http") && this.host.includes(".") && !this.error) {
            const src = favicons_defaults_nonstandard.get(this.host);
            return this.protocol + "://" + this.host + (src ? src : "/favicon.ico");
        }
    }
    return iconPath(this.icon ? this.icon : "default");
};

Location.prototype.getEffectiveLocation = function() {
    let eLocation = Object.assign({}, this);
    if (eLocation.icon === undefined) {
        if (inOfflineMode()) {
            eLocation.icon = "special/offline";
            eLocation.special = ["offlinemode"];
        } else if (eLocation.error) {
            eLocation.icon = "special/error";
            eLocation.special = ["lookuperror"];
        } else if (eLocation.proxied) {
            eLocation.icon = "special/global";
            eLocation.special = ["nodnserror"];
        } else {
            eLocation.icon = "special/global";
            eLocation.special = ["unknownsite"];
        }
    }
    return eLocation;
};

Location.prototype.getDomainDetails = function() {
    if (!this.host || this.host === this.ip) return;
    Object.assign(this, dissectDomain(this.host));
    if (!this.tld) return;
    this.cctld = ccTLD.test(this.tld);
    this.tld_country = country_gTLDs.get(this.tld);
    if (!this.tld_country && this.cctld)
        this.tld_country = this.tld.toUpperCase();
};

Location.prototype.getParameterValue = function(parameter, encodeValue=Identity) {
    assert(isNonEmptyString(parameter), "Location.getParameterValue() requires a parameter string!", parameter, encodeValue, this);
    assert(isFunction(encodeValue), "Location.getParameterValue() requires an encode function reference!", parameter, encodeValue, this);
    const [parameter_lhs, parameter_rhs] = parameter.splitOnce("-");
    const unEncodedValue = (() => {
        switch (parameter_lhs) {
            case "fullurl": return this.url;
            case "basedomainname": return this.host_base;
            case "domainname":
                switch (parameter_rhs) {
                    default:      return this.host;
                    case "sub":   return this.host_sub;
                    case "main":  return this.host_main;
                    case "base":  return this.host_base;
                    case "tld":   return this.tld;
                    case "etld":  return this.etld;
                }
            case "tld":
                return this.etld;
            case "ipaddress":
                return this.ip;
            case "countrycode":
                return (parameter_rhs !== "tld") ? this.country : this.tld_country;
            case "countryname":
                return (parameter_rhs !== "tld") ? this.countryname : this.tld_countryname;
            case "title":
                return this.title;
            case "baselocale":
                var base = true;
            case "locale":
                var value;
                switch (parameter_rhs) {
                    default:  value = LocaleInfo.content_primary;  break;
                    case "os":
                    case "app":   value = LocaleInfo.browser;   break;
                    case "ui":    value = LocaleInfo.flagfox;   break;
                    case "page":  value = this.locale;          break;
                }
                return (base && value) ? value.prefixBefore("-") : value;
            case "meta":
                return this.meta ? this.meta[parameter_rhs] : "";
            default:
                throw new Error("invalid parameter name");
        }
    })();
    try { return unEncodedValue ? encodeValue(unEncodedValue) : ""; }
    catch { return ""; }
};

Location.prototype.hasMetadata = function(neededTypes) {
    neededTypes = maybeArray(neededTypes);
    if (neededTypes.length === 0) return true;
    if (this.loadedMetadataTypes === undefined) return false;
    for (let type of neededTypes)
        if (!this.loadedMetadataTypes[type]) return false;
    return true;
};

Location.prototype.getMetadata = function(neededTypes) {
    neededTypes = maybeArray(neededTypes);
    return Promise.all([
        waitGeneralStartup(),
        this.lookup()
    ])
    .then(() => {
        this.getDomainDetails();
        if (!this.loadedMetadataTypes) this.loadedMetadataTypes = {};
        let todo = [];
        const isContentTab = (this.tabId !== undefined);
        if (isContentTab && neededTypes.includes("title")) {
            todo.push(chrome.tabs.get(this.tabId)
                                  .then(({title}) => Object.assign(this, {title})));
        }
        if (isContentTab && neededTypes.includes("page")) {
            todo.push(runContentScript({type:"getmetadata"}, this.tabId)
                                 .then(meta => meta && Object.assign(this, meta)));
        }
        if ((this.country || this.tld_country) && neededTypes.includes("cnames")) {
            todo.push(lazyLoadPropertiesFile("countrynames")
                       .then(() => Object.assign(this, {
                           countryname: getLoadedString(this.country),
                           tld_countryname: getLoadedString(this.tld_country)
                       })));
        }
        return Promise.all(todo);
    })
    .then(() => {
        neededTypes.forEach(type => (this.loadedMetadataTypes[type] = true));
        return Promise.resolve(this);
    });
};

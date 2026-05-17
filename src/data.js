"use strict";
// FLAGCHROME — altered source version of Flagfox 6.1.98 / data.js
// Modifications (May 2026): chrome.storage.local for prefs; Hotkeys.registerAll no-op
// (Chrome only lets the user set shortcuts via chrome://extensions/shortcuts).

const prefs_store = chrome.storage.local;

const prefs_userData = new Map();
const prefs_defaultData = new Map([
    ["useractions","[]"],
    ["showfavicons",true],
    ["openactionsin","tabF"],
    ["warn.proxy","enabled"],
    ["warn.stale","enabled"],
    ["warn.tld","once"]
]);

let actions_list = [];

let actions_hotKeys = new Map();
let actions_hotClicks = new Map();

let actions_refresh_in_progress = null;

let actions_hotkey_migrated = false;

const favicons_defaults_nonstandard = new Map();

function loadAllData() {
    const onError = ((m,e) => console.error("Flagchrome load error " + m + ":", e));
    return Promise.all([
        fetch("/defaultactions.json")
             .then(response => response.json())
             .catch(e => onError("loading defaultactions.json", e)),
        prefs.load()
             .catch(e => onError("loading prefs from storage", e))
    ])
    .then(([actions_list_default]) => actions.load("useractions", actions_list_default))
    .catch(e => onError("loading actions from pref", e))
    .then(migrateOldFlagfoxPrefs)
    .catch(e => onError("migrating old prefs", e));
}

var prefs = {
    load() {
        return prefs_store.get(null)
              .then(data => {
                  for (let name in data)
                      prefs.set(name, data[name], false);
              });
    },

    save() {
        let dataToStore = {};
        for (let name of prefs_userData.keys())
            dataToStore[name] = prefs_userData.get(name);
        prefs_store.clear();
        prefs_store.set(dataToStore);
    },

    reset(arg) {
        maybeArray(arg).forEach((name, i, a) => prefs.set(name, undefined, i === a.length-1));
    },

    resetAll() {
        prefs_userData.clear();
        return prefs_store.clear().then(loadAllData);
    },

    get(name) {
        const currentValue = prefs_userData.get(name);
        return currentValue !== undefined ? currentValue : prefs_defaultData.get(name) ;
    },

    set(name, value, save=true) {
        assert(isNonEmptyString(name), "prefs.set() requires a pref name string!", name, value);
        if (value === prefs_defaultData.get(name) || (!value && value !== false))
            prefs_userData.delete(name);
        else
            prefs_userData.set(name, value);
        if (save) prefs.save();
    },

    getDefault(name) { return prefs_defaultData.get(name); },

    setDefault(name, value) {
        assert(isNonEmptyString(name), "prefs.setDefault() requires a pref name string!", name, value);
        prefs_defaultData.set(name, value);
    },

    hasUserValue(name) { return prefs_userData.has(name); },

    all() {
        return [...(new Map([...prefs_defaultData, ...prefs_userData]))]
                    .sort()
                    .reduce(((output, [name, value]) => {
                        try { output[name] = JSON.parse(value); }
                        catch { output[name] = value; }
                        return output;
                    }), {});
    }
};

function migrateOldFlagfoxPrefs() {
    // No 5.x→6.x migration needed in this port; users will set up fresh.
}

var actions = {
    prefname : null,

    load(prefname, actions_list_default) {
        this.prefname = prefname;
        extractDefaultActionsMetadata(actions_list_default);
        prefs.setDefault(this.prefname, packActionsJSON(actions_list_default));
        actions_list = (prefs.hasUserValue(this.prefname) ? unpackActionsJSON(actions_list_default, prefs.get(this.prefname), true) : actions_list_default);
        this.ensureNonEmptyMenus();
        this.refresh();
    },

    save() {
        this.validateAllActions();
        prefs.set(this.prefname, packActionsJSON(actions_list));
    },

    refresh() {
        if (actions_refresh_in_progress !== null) {
            return actions_refresh_in_progress.then(() => this.refresh());
        }
        const done = (() => void (actions_refresh_in_progress = null));
        const p1 = resetAllMenus();
        actions_hotKeys.clear();
        actions_hotClicks.clear();
        for (let [ index, action ] of actions_list.entries()) {
            if (action.iconclick)
                actions_hotClicks.set(action.iconclick, index);
            if (action.hotkey)
                actions_hotKeys.set(action.hotkey, index);
        }
        const p2 = Hotkeys.registerAll(actions_hotKeys)
                          .then(newlyBoundHotkeys => { actions_hotKeys = newlyBoundHotkeys; });
        return actions_refresh_in_progress = Promise.all([p1,p2]).finally(done);
    },

    setBindings(id, bindingsObj) {
        let action = actions_list[id];
        this.assertValidAction(action);

        if ("hotclick" in bindingsObj) {
            const hotclick = bindingsObj.hotclick;
            for (let a of actions_list)
                if (a.iconclick == hotclick)
                    a.iconclick = undefined;
            action.iconclick = maybe(hotclick);
        }

        if ("hotkey" in bindingsObj) {
            const hotkey = bindingsObj.hotkey;
            for (let a of actions_list)
                if (a.hotkey == hotkey)
                    a.hotkey = undefined;
            action.hotkey = maybe(hotkey);
        }
    },

    getMouseBoundActionID(clickType) { return actions_hotClicks.get(clickType); },
    getKeyboardBoundActionID(bindingID) { return actions_hotKeys.get(bindingID); },

    getLocalizedName(action) {
        return action.custom ? Promise.resolve(action.name)
                             : lazyLoadPropertiesFile("actions")
                               .then(() => Promise.resolve(getLoadedString(getDefaultActionNameStringId(action.name)) || action.name));
    },

    getLocalizedNameSync(action) {
        if (action.custom) return action.name;
        return getLoadedString(getDefaultActionNameStringId(action.name)) || action.name;
    },

    validateID(id) { return isIntegerInRange(id, 0, actions_list.length-1); },
    validateAction(action) { return isObject(action) && isNonEmptyString(action.name) && isNonEmptyString(action.template); },

    validateAllActions() {
        for (let i=actions_list.length-1; i>=0; i--) {
            if (!this.validateAction(actions_list[i])) actions_list.splice(i,1);
        }
    },

    assertValidAction(action) {
        assert(this.validateAction(action), "invalid action!", action);
    },

    ensureLoaded() {
        return wait(() => isNonEmptyArray(actions_list));
    },

    ensureNonEmptyMenus() {
        if (!actions_list.some(a => a.show)) {
            const geotool = this.getDefaultActionByName("Geotool");
            if (geotool) {
                geotool.show = true;
                this.save();
            }
        }
    },

    getDefaultActionIdByName(name) {
        for (let [id,action] of actions_list.entries())
            if (!action.custom && action.name === name)
                return id;
        return -1;
    },

    getDefaultActionByName(name) {
        return actions_list[this.getDefaultActionIdByName(name)];
    },

    getAllDefaultActions() {
        return actions_list.filter(a => !a.custom);
    },

    getById(id) { return actions_list[id]; },

    create()           { return actions_list.push({custom:true})-1; },
    remove(id)         { return actions_list.splice(id,1)[0]; },
    insert(id, action) { actions_list.splice(id,0,action); },
    append(newactions) { actions_list = actions_list.concat(newactions); },

    get length() { return actions_list.length; },

    getMenuVisibleActions() {
        return actions_list.filter(a => a.show);
    },

    getActionIdsMap() {
        return new WeakMap(actions_list.map((v,i) => [v,i]));
    },

    isActionAllowed(id, location) {
        if (id === "options") return true;
        if (!this.validateID(id)) return false;
        assert(isLocation(location), "actions.isActionAllowed() requires a location object!");

        const requires = queryTemplateRequirements(actions_list[id].template);

        if (location.tabId === undefined && requires.content) return false;
        if (inOfflineMode() && requires.remote) return false;
        if (location.local && requires.remote && requires.nolocal) return false;
        if (!location.host && requires.host) return false;
        if (!location.ip && requires.ip && !requires.host) return false;
        if (!location.country && requires.country) return false;
        if (locationIsContentProtected(location) && requires.nolock) return false;

        return true;
    },

    doAction(id, location, openInOverride=undefined) {
        if (id === "options") return chrome.runtime.openOptionsPage();
        if (!this.isActionAllowed(id, location)) return Promise.reject(new Error("N/A"));

        let parsed;
        return parseTemplate(actions_list[id].template, location)
                            .then(rv => {
                                parsed = rv;
                                if (parsed.type === "url" && parseURL(parsed.value).host === GeotoolDomainName)
                                    return setGeotoolCookie();
                            })
                            .then(() => {
                                if (parsed.remote) return openURL(parsed.value, openInOverride);
                            })
                            .then(maybeTab => {
                                if (parsed.content) return runContentScript(parsed, (maybeTab ? maybeTab.id : location.tabId));
                            })
                            .catch(e => console.error("Flagchrome error attempting to do action:", e, actions_list[id], location));
    }
};

// Chrome restricts content scripts on its own chrome:// URLs and on the Chrome Web Store.
const ContentProtectedDomains = ["chrome.google.com", "chromewebstore.google.com", "addons.mozilla.org"];

function locationIsContentProtected({host, protocol}) {
    return !host || !protocol ||
           protocol === "data" || protocol === "about" || protocol === "chrome" ||
           protocol === "chrome-extension" || protocol === "edge" || protocol === "moz-extension" ||
           ContentProtectedDomains.some(d => host.endsWith(d));
}

const placeholders_basic = (/\{[^{}\s]+\}/g);
const placeholders_encoded = (/%7B[^%\s]+%7D/gi);
const placeholders_static = (/\{(base)?locale(-(os|app|ui))?\}/gi);

function getStaticParameterValue(token) {
    return Location.prototype.getParameterValue.call({}, token.slice(1,-1).toLowerCase());
}

function cleanTemplateAsURL(template, replacementString="") {
    if (!template.includes(":") && template.includes("."))
        template = "https://" + template;
    return template.replace(placeholders_static, getStaticParameterValue)
                   .replace(placeholders_basic, replacementString);
}

function getHostForActionTemplate(template) {
    return parseURL(stripPreProtocols(cleanTemplateAsURL(template))).host;
}

function newLocationForActionTemplate(template) {
    return new Location(cleanTemplateAsURL(template));
}

const templateRequirement = (pattern => RegExp("{("+pattern+")}","i"));
const templateRequirements = {
    url     : templateRequirement("fullurl"),
    host    : templateRequirement("(base)?domainname(-.*)?|tld"),
    ip      : templateRequirement("ipaddress"),
    country : templateRequirement("country(code|name)"),
    page    : templateRequirement("(base)?locale-page|meta-.*"),
    title   : templateRequirement("title"),
    cnames  : templateRequirement("countryname(-tld)?")
};

function TemplateRequirementsQuery(template) {
    assert(isNonEmptyString(template), "TemplateRequirementsQuery() requires a template string!", template);
    this.template = template;
    this.cached = new Map();
    switch (template.prefixBefore(":")) {
        case "javascript": this.js = true;   break;
        case "formfield":  this.form = true; break;
        case "copystring": this.copy = true; break;
    }
}

TemplateRequirementsQuery.prototype = {
    needs(requirementRegExp) {
        let value = this.cached.get(requirementRegExp);
        if (value === undefined) {
            value = requirementRegExp.test(this.template);
            this.cached.set(requirementRegExp, value);
        }
        return value;
    },
    get remote() {
        if (this._remote !== undefined) return this._remote;
        return this._remote = !newLocationForActionTemplate(this.template).local;
    },
    get url()     { return this.needs(templateRequirements.url);     },
    get host()    { return this.needs(templateRequirements.host);    },
    get ip()      { return this.needs(templateRequirements.ip);      },
    get country() { return this.needs(templateRequirements.country); },
    get _page()   { return this.needs(templateRequirements.page);   },
    get _title()  { return this.needs(templateRequirements.title);  },
    get _cnames() { return this.needs(templateRequirements.cnames); },
    get page()    { return this.js || this._page;   },
    get title()   { return this.js || this._title;  },
    get cnames()  { return this.js || this._cnames; },
    get content() { return this.js || this._page || this._title || this._cnames; },
    get nolock()  { return this.js || this._page || this.form || this.copy; },
    get nolocal() { return this.url || this.host || this.ip || this.country; }
};

function queryTemplateRequirements(template) {
    return new TemplateRequirementsQuery(template);
}

function parseTemplate(template, location) {
    assert(isNonEmptyString(template), "parseTemplate() requires a template string!", template, location);
    assert(isLocation(location), "parseTemplate() requires a location object!", template, location);

    let rv, encoder_default;
    const protocol = template.prefixBefore(":");
    switch (protocol) {
        default:
            rv = { type : "url", remote : true, content : false };
            encoder_default = encodeURIComponent;
            break;
        case "formfield":
            template = template.slice(10);
            return Promise.all(template.split("|").map(component => parseTemplate(component, location)))
                          .then(parsed => {
                                parsed = parsed.map(p => p.value);
                                return Promise.resolve({
                                    type : protocol, remote : true, content : true,
                                    value : parsed[0],
                                    params : { formID : parsed[1], formValue : parsed[2], buttonID : parsed[3] }
                                });
                          });
        case "javascript":
            template = template.slice(11);
            rv = { type : protocol, remote : false, content : true, location : "needed" };
            encoder_default = escapeJSstring;
            break;
        case "copystring":
            template = template.slice(11);
            rv = { type : protocol, remote : false, content : true };
            encoder_default = Identity;
            break;
        case "":
            rv = { type : "none", remote : false, content : false };
            encoder_default = Identity;
            break;
    }

    const getTokenParameter = (token => {
        switch (token[0]) {
            case "{":  return token.slice(1,-1).toLowerCase();
            case "%":  return token.slice(3,-3).toLowerCase();
            default:   throw new Error("invalid token!");
        }
    });

    const getTokenEncoder = ((token,pos) => {
        if (rv.type == "url" && token.toLowerCase().includes("url")) {
            const precedingChar = template[pos-1];
            return (precedingChar == "=" || precedingChar == ":") ? encodeURIComponent : Identity;
        }
        return encoder_default;
    });

    const requires = queryTemplateRequirements(template);
    const neededMetadataTypes = ["title","page","cnames"].filter(type => requires[type]);

    return location.getMetadata(neededMetadataTypes)
                   .then(location_detail => {
                       const getReplacement = ((token,pos) => {
                           try {
                               return location_detail.getParameterValue(getTokenParameter(token), getTokenEncoder(token,pos));
                           } catch {
                               return token;
                           }
                       });
                       rv.value = (rv.type == "url" ? encodeURI(template).replace(placeholders_encoded, getReplacement)
                                                    : template.replace(placeholders_basic, getReplacement));
                       if (rv.location == "needed")
                           rv.location = location_detail.getEffectiveLocation();
                       return Promise.resolve(rv);
                   });
}

function packActionsJSON(actionsListArray) {
    assert(isNonEmptyArray(actionsListArray), "packActionsJSON() requires an array to pack!", actionsListArray);

    function packAction(obj) {
        assert(isObject(obj), "packAction() requires an action object to pack!");
        const { name, template, custom, show, iconclick, hotkey } = obj;
        if (!custom && !show && !iconclick && !hotkey) return name;

        let packedAction = [name];
        if (show)      packedAction[1] = 1;
        if (iconclick) packedAction[2] = iconclick;
        if (hotkey)    packedAction[3] = hotkey;
        if (custom && template) packedAction[4] = template;

        for (let i=0; i<packedAction.length; i++)
            if (packedAction[i] === undefined) packedAction[i] = 0;

        return packedAction;
    }

    return JSON.stringify(actionsListArray.map(packAction));
}

function unpackActionsJSON(defaultActionsList, userJSONtext, applyUpdatesAndSave) {
    assert(isNonEmptyArray(defaultActionsList), "unpackActionsJSON() requires unpacked default actions array!", defaultActionsList);
    assert(isNonEmptyString(userJSONtext), "unpackActionsJSON() requires packed actions string to unpack!", userJSONtext);

    let actionsToPromote = [];

    let loadedActions;
    try { loadedActions = JSON.parse(userJSONtext); }
    catch { loadedActions = []; }
    if (!isNonEmptyArray(loadedActions)) return defaultActionsList;

    let defaultActionsBuffer = new Map(defaultActionsList.map(a => [a.name, a]));

    function unpackAction(entry) {
        entry = maybeArray(entry);
        const name = entry[0];
        const isCustom = Boolean(entry[4]);

        if (!isCustom) {
            const defaultAction = defaultActionsBuffer.get(name);
            if (defaultAction) {
                entry[4] = defaultAction.template;
                defaultActionsBuffer.delete(name);
            } else {
                const replacement = replacedDefaultActions[name];
                if (replacement) actionsToPromote.push([name,replacement]);
                return null;
            }
        }

        const action = {
            custom : maybe(isCustom),
            name : name,
            show : maybe(Boolean(entry[1])),
            iconclick : maybe(entry[2]),
            hotkey : maybe(entry[3]),
            template : entry[4]
        };
        return actions.validateAction(action) ? action : null;
    }

    loadedActions = loadedActions.map(unpackAction).filter(e => (e !== null));

    if (applyUpdatesAndSave) {
        for (let i=0; defaultActionsBuffer.size>0 && i<defaultActionsList.length; i++) {
            let defaultAction = defaultActionsList[i];
            if (defaultActionsBuffer.has(defaultAction.name)) {
                loadedActions.splice(i,0,defaultAction);
                defaultActionsBuffer.delete(defaultAction.name);
            }
        }
        for (let [oldName,newName] of actionsToPromote) {
            let replacementAction = actions.getDefaultActionByName(newName);
            if (replacementAction) replacementAction.show = true;
        }
        actions.ensureLoaded().then(() => { actions.save(); FaviconCache.cull(); });
    }

    return loadedActions;
}

function extractDefaultActionsMetadata(defaultActionsList) {
    for (let action of defaultActionsList) {
        if (action.favicon) {
            favicons_defaults_nonstandard.set(getHostForActionTemplate(action.template), action.favicon);
            delete action.favicon;
        }
    }
}

const replacedDefaultActions = {
    "tr.im URL" : "Tiny URL",
    "bit.ly URL" : "Tiny URL",
    "SiteAdvisor" : "Google Cache",
    "Is It Up?" : "Check Server Status"
};

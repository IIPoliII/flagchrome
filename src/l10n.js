"use strict";
// FLAGCHROME — altered source version of Flagfox 6.1.98 / l10n.js
// Modifications (May 2026): removed jar:// hint; uses chrome.i18n only.

const LTR_START = "⁦";
const RTL_START = "⁧";
const DIR_RESET = "⁩";
const LTR = (str => (LTR_START + str + DIR_RESET));
const RTL = (str => (RTL_START + str + DIR_RESET));

const localeFilesPath = "/locales/";

const maybeLocale = (code => (isNonEmptyString(code,2) ? code.replace("_","-") : LocaleInfo.flagfox_default));

// FLAGCHROME: English-only build. Runtime UI strings are loaded from /locales/en/ regardless
// of the user's browser locale. The manifest description still goes through chrome.i18n so it
// gets picked up correctly in chrome://extensions/, but everything else is forced to English.
const LocaleInfo = {
    browser : maybeLocale(chrome.i18n.getUILanguage()),
    flagfox : "en",
    flagfox_default : "en"
};
LocaleInfo.flagfox_usingDefault = true;
LocaleInfo.flagfox_textDir = "ltr";

const fetchAcceptLanguages = (() => {
    return chrome.i18n.getAcceptLanguages().then(languages => {
        LocaleInfo.content = languages;
        LocaleInfo.content_primary = maybeLocale(languages ? languages[0] : null);
        return Promise.resolve(LocaleInfo.content);
    });
});

const strings = new Map();
const strings_timeout = debug ? 300000 : 1200000;

const locale_files = {
    timestamps : new Map(),
    needToLoad(fileName)  { return !this.timestamps.has(fileName);   },
    isLoaded(fileName)    { return !!this.timestamps.get(fileName);  },
    setLoading(fileName)  { return this.timestamps.set(fileName, 0); },
    setUnloaded(fileName) { return this.timestamps.delete(fileName); },
    setUsed(fileName) {
        this.timestamps.set(fileName, Date.now());
        queueStringsCleanup();
    },
    cantUnload(fileName) { return (!this.isLoaded(fileName) || fileName === "countrynames"); },
    autounload_queued : false
};

const stringPrefixToFileName = new Map([["abt","about"],["act","actions"],["hlp","help"],["msg","notify"],["opt","options"],["ttp","tooltip"]]);
const fileNametoStringPrefix = (fileName => (fileName.substring(0,3) + "."));

const nonAlphaNumChars = (/\W/g);
const getDefaultActionNameStringId = (actionName => ("act." + actionName.replace(nonAlphaNumChars,"").toLowerCase()));

function lazyLoadPropertiesFile(fileName, fallback=false) {
    if (isArray(fileName))
        return Promise.all(fileName.map(name => lazyLoadPropertiesFile(name, fallback)));

    const fileLocale = (fallback ? LocaleInfo.flagfox_default : LocaleInfo.flagfox);
    assert(isNonEmptyString(fileLocale), "lazyLoadPropertiesFile() requires a selected locale code!", fileName, fileLocale);
    assert(isNonEmptyString(fileName), "lazyLoadPropertiesFile() requires a file name string or array of strings!", fileName, fileLocale);

    if (!locale_files.needToLoad(fileName) && !fallback)
        return wait(() => locale_files.isLoaded(fileName))
              .then(() => locale_files.setUsed(fileName));
    locale_files.setLoading(fileName);

    const filePath = localeFilesPath + fileLocale + "/" + fileName + ".properties";
    return fetch(filePath)
          .then(response => {
              if (!response.ok) throw new Error("HTTP " + response.status + " for " + filePath);
              return response.text();
          })
          .then(data => {
              data = data.split("\n");
              for (let line of data) {
                  line = line.trim();
                  if (!line || line[0] === "#")
                      continue;
                  const [key, value] = line.splitOnce("=");
                  if (!key || !value || strings.has(key))
                      continue;
                  strings.set(key, value);
              }
              if (!fallback && !LocaleInfo.flagfox_usingDefault)
                  return lazyLoadPropertiesFile(fileName, true);
              locale_files.setUsed(fileName);
              return Promise.resolve();
          }).catch(e => {
              // If selected locale file is missing, try fallback to English
              if (!fallback) {
                  locale_files.setUnloaded(fileName);
                  return lazyLoadPropertiesFile(fileName, true);
              }
              console.error("Flagchrome error loading \""+filePath+"\":", e);
          });
}

function unloadPropertiesFileStrings(fileName) {
    if (locale_files.cantUnload(fileName)) return;
    const stringNamePrefix = fileNametoStringPrefix(fileName);
    for (let stringName of strings.keys())
        if (stringName.startsWith(stringNamePrefix))
            strings.delete(stringName);
    locale_files.setUnloaded(fileName);
}

function queueStringsCleanup() {
    if (locale_files.autounload_queued) return;
    const queueTime = Date.now();
    let timeUntilNextCleanup = Infinity;
    for (let [fileName,lastUsedTime] of locale_files.timestamps) {
        if (locale_files.cantUnload(fileName)) continue;
        timeUntilNextCleanup = Math.min(timeUntilNextCleanup, strings_timeout - (queueTime-lastUsedTime));
    }
    if (timeUntilNextCleanup === Infinity) return;
    locale_files.autounload_queued = true;
    void sleep(timeUntilNextCleanup).then(() => {
        const cleanupTime = Date.now();
        for (let [fileName,lastUsedTime] of locale_files.timestamps) {
            if (locale_files.cantUnload(fileName)) continue;
            else if (cleanupTime-lastUsedTime >= strings_timeout)
                unloadPropertiesFileStrings(fileName);
        }
        locale_files.autounload_queued = false;
        queueStringsCleanup();
    });
}

function listFilesNeededForStrings(stringNames) {
    let filesNeeded = new Set();
    for (let name of stringNames) {
        let file = (name.length === 2 ? "countrynames" : stringPrefixToFileName.get(name.substring(0,3)));
        assert(file, "invalid string name!", name);
        filesNeeded.add(file);
    }
    return Array.from(filesNeeded);
}

function getLoadedString(stringName) {
    return strings.get(stringName);
}

function getString(stringNames) {
    const one = !isArray(stringNames);
    if (one) stringNames = [stringNames];
    assert(isNonEmptyArray(stringNames) && isNonEmptyString(stringNames[0]), "getString() requires a string or string array argument!", stringNames);
    return lazyLoadPropertiesFile(listFilesNeededForStrings(stringNames))
          .then(() => {
              const stringValues = stringNames.map(getLoadedString);
              return Promise.resolve(one ? stringValues[0] : stringValues);
          })
          .catch(e => console.error("error getting string(s):", e, stringNames));
}

function getStringF(stringName, stringParams=[]) {
    assert(isNonEmptyString(stringName), "getStringF() requires a string argument!", stringName, stringParams);
    return getString(stringName).then(stringValue => {
        for (let [i,p] of stringParams.entries())
            stringValue = stringValue.replace("%"+String(i+1)+"$S", p);
        return Promise.resolve(stringValue);
    })
    .catch(e => console.error("error parsing string:", e, stringName, stringParams));
}

function getFullCountriesList() {
    return lazyLoadPropertiesFile("countrynames").then(() => {
        let output = [];
        for (let [key,value] of strings)
            if (key.length === 2)
                output.push([key,value]);
        return Promise.resolve(output);
    });
}

const DEBUG_checkAllDefaultActionNameL10N = Nothing;

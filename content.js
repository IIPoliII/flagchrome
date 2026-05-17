"use strict";
// FLAGCHROME — altered source version of Flagfox 6.1.98 / content.js
// Modifications (May 2026): chrome.* APIs; copystring is no longer handled here (the background
// service worker writes to the clipboard via an offscreen document).

function receiveMessage(msg, senderInfo, sendResponse) {
    if (!msg || msg.name !== "Flagfox:contentscript") return false;

    chrome.runtime.onMessage.removeListener(receiveMessage);

    function doWhenReady(fn, ...args) {
        const callFn = (() => fn(...args));
        if (document.readyState === "loading")
            window.addEventListener("readystatechange", callFn, {once:true,capture:true});
        else
            callFn();
    }

    const data = msg.data;
    switch (data.type) {
        case "formfield":    doWhenReady(doFormFieldAction, data.params); return false;
        case "javascript":   doWhenReady(doJavaScriptAction, data.value, data.location); return false;
        case "getmetadata":  doWhenReady(handleMetadataRequest, sendResponse); return true;
    }
    return false;
}

chrome.runtime.onMessage.addListener(receiveMessage);

function doFormFieldAction({formID, formValue, buttonID}) {
    function getElementByIdIsh(id_ish) {
        if (!id_ish) return null;
        id_ish = CSS.escape(id_ish);
        const not_hidden = ":not([type='hidden'])";
        const selector = "#"+id_ish+not_hidden+", [name='"+id_ish+"']"+not_hidden;
        return document.querySelector(selector);
    }
    const field = getElementByIdIsh(formID);
    const button = getElementByIdIsh(buttonID);
    if (field) {
        field.value = formValue;
        field.dispatchEvent(new Event("input", { bubbles: true }));
        field.dispatchEvent(new Event("change", { bubbles: true }));
        if (button) setTimeout((() => button.click()), 100);
    }
}

function doJavaScriptAction(script, locationInfo) {
    const log         = console.log;
    const copystring  = (text => navigator.clipboard.writeText(text).catch(() => {}));
    const openurl     = (url => window.open(url, "_new_tab_for_action"));
    const getinfo     = (dat => locationInfo[dat]);
    const getmetadata = getMetadata;
    const copyString  = copystring;
    const openUrl     = openurl;
    const openURL     = openurl;
    const getInfo     = getinfo;
    try { eval(script); } catch (e) { console.error("Flagchrome JS action error:", e); }
}

function handleMetadataRequest(sendResponse) {
    const meta = getMetadata();
    const locale = document.documentElement.lang;
    sendResponse({ meta, locale });
}

function getMetadata() {
    const nameAttributes = ["name","http-equiv","property"];
    const getMetaTagName = (element => element.getAttributeNames().find(n => nameAttributes.includes(n)));
    return Array.from(document.getElementsByTagName("meta"))
                .reduce(((obj, element) => {
                    let name = element.getAttribute(getMetaTagName(element));
                    if (name) obj[name.toLowerCase()] = element.content;
                    return obj;
                }), {});
}

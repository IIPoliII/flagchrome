"use strict";

const el = id => document.getElementById(id);

const fields = {
  flagIcon: el("flagIcon"),
  hostName: el("hostName"),
  countryName: el("countryName"),
  countryValue: el("countryValue"),
  cityValue: el("cityValue"),
  ipv4Value: el("ipv4Value"),
  ipv6Value: el("ipv6Value"),
  ispValue: el("ispValue"),
  statusLine: el("statusLine"),
  mapShell: el("mapShell"),
  mapFrame: el("mapFrame"),
  morePanel: el("morePanel"),
  moreList: el("moreList"),
  seeMoreButton: el("seeMoreButton"),
  openGeotoolButton: el("openGeotoolButton")
};

let currentGeotoolUrl = "";
let moreVisible = false;

function text(value, fallback = "-") {
  const cleaned = String(value || "").replace(/\s+/g, " ").trim();
  if (!cleaned || /^unknown$/i.test(cleaned)) return fallback;
  return cleaned;
}

function ipVersion(ip) {
  if (!ip) return "";
  return ip.includes(":") ? "IPv6" : "IPv4";
}

function setText(node, value, fallback) {
  node.textContent = text(value, fallback);
}

function setCountryLine(country, city = "") {
  setText(fields.countryValue, country);
  fields.cityValue.textContent = text(city, "");
  fields.cityValue.title = fields.cityValue.textContent;
}

function setStatus(message) {
  fields.statusLine.textContent = message || "";
}

function showLocalData(data) {
  const host = data.host || data.title || "Flagchrome";
  fields.hostName.textContent = text(host, "Flagchrome");
  fields.hostName.title = host;
  fields.countryName.textContent = text(data.countryName || data.countryCode, "Waiting for lookup");
  fields.flagIcon.src = data.iconUrl || "../icons/default.png";

  setCountryLine(data.countryName || data.countryCode);

  if (ipVersion(data.ip) === "IPv6") {
    setText(fields.ipv6Value, data.ip);
  } else {
    setText(fields.ipv4Value, data.ip);
  }

  currentGeotoolUrl = data.geotoolUrl || "";
  fields.openGeotoolButton.disabled = !currentGeotoolUrl;
  fields.seeMoreButton.disabled = true;
}

function cleanCell(cell) {
  if (!cell) return "";
  const image = cell.querySelector("img[alt]");
  const imageAlt = image ? image.getAttribute("alt") : "";
  return text(cell.textContent, imageAlt || "");
}

function parseDetailsTable(doc) {
  const details = {};
  const table = doc.querySelector("table.table-geotool");
  if (!table) return details;

  for (const row of table.querySelectorAll("tr")) {
    const cells = Array.from(row.children);
    addPair(cells[0], cells[1]);
    addPair(cells[3], cells[4]);
  }

  function addPair(labelCell, valueCell) {
    const label = cleanCell(labelCell);
    const value = cleanCell(valueCell);
    if (label && value) details[label] = value;
  }

  return details;
}

function findValue(details, names) {
  for (const name of names) {
    if (details[name]) return details[name];
  }
  return "";
}

function parseGeotoolHtml(html) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const details = parseDetailsTable(doc);
  const mapSrc = doc.querySelector("#map-canvas iframe")?.getAttribute("src") || "";
  return { details, mapSrc };
}

function mergeRemoteDetails(data, remote) {
  const details = remote.details || {};
  const ipAddress = findValue(details, ["IP Address", "Adresse IP", "Adresse IP (IPv4)"]);
  const ipv6Address = findValue(details, ["IPv6 Address", "Adresse IPv6", "Adresse IP (IPv6)"]);
  const country = findValue(details, ["Country", "Pays"]) || data.countryName || data.countryCode;
  const city = findValue(details, ["City", "Ville"]);
  const isp = findValue(details, ["ISP", "FAI"]);

  setCountryLine(country, city);
  setText(fields.ipv4Value, ipVersion(data.ip) === "IPv4" ? data.ip : ipAddress);
  setText(fields.ipv6Value, ipVersion(data.ip) === "IPv6" ? data.ip : ipv6Address);
  setText(fields.ispValue, isp);
  fields.countryName.textContent = text(country, fields.countryName.textContent);

  if (remote.mapSrc) {
    fields.mapFrame.src = remote.mapSrc;
    fields.mapShell.hidden = false;
  }

  renderMore(details);
  fields.seeMoreButton.disabled = fields.moreList.childElementCount === 0;
}

function renderMore(details) {
  const preferredRows = [
    ["Hostname", ["Hostname", "Nom de l'hote", "Nom de l'hôte"]],
    ["Continent", ["Continent"]],
    ["Region", ["Region", "Région"]],
    ["City", ["City", "Ville"]],
    ["Postal Code", ["Postal Code", "Code Postal"]],
    ["Country Code", ["Country Code", "Code du pays"]],
    ["Local Time", ["Local time", "Heure locale"]],
    ["Latitude", ["Latitude"]],
    ["Longitude", ["Longitude"]]
  ];

  fields.moreList.textContent = "";
  for (const [label, names] of preferredRows) {
    const value = findValue(details, names);
    if (value) appendDetail(label, value);
  }
}

function appendDetail(label, value) {
  const wrapper = document.createElement("div");
  const dt = document.createElement("dt");
  const dd = document.createElement("dd");
  dt.textContent = label;
  dd.textContent = value;
  wrapper.append(dt, dd);
  fields.moreList.append(wrapper);
}

async function fetchRemoteDetails(url) {
  const response = await fetch(url, { credentials: "include" });
  if (!response.ok) throw new Error("HTTP " + response.status);
  return parseGeotoolHtml(await response.text());
}

fields.seeMoreButton.addEventListener("click", () => {
  moreVisible = !moreVisible;
  fields.morePanel.hidden = !moreVisible;
  fields.seeMoreButton.textContent = moreVisible ? "See less" : "See more";
});

fields.openGeotoolButton.addEventListener("click", () => {
  if (currentGeotoolUrl) chrome.tabs.create({ url: currentGeotoolUrl });
});

(async function init() {
  try {
    const data = await chrome.runtime.sendMessage({ cmd: "getPopupInfo" });
    if (!data || data.error) throw new Error(data && data.error || "No lookup data");

    showLocalData(data);

    if (!data.lookupAvailable || !data.geotoolUrl) {
      setStatus(data.status || "No remote lookup available.");
      return;
    }

    setStatus("Loading Geotool...");
    const remote = await fetchRemoteDetails(data.geotoolUrl);
    mergeRemoteDetails(data, remote);
    setStatus("");
  } catch (error) {
    setStatus(String(error && error.message || error));
    fields.countryName.textContent = "Lookup unavailable";
  }
})();

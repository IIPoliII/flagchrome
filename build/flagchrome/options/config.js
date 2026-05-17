"use strict";
// FLAGCHROME — options page logic.
// Communicates with the background service worker via chrome.runtime.sendMessage.

const $ = id => document.getElementById(id);

let state = null; // current snapshot of background state
let editingId = null;

function send(cmd, extra = {}) {
    return chrome.runtime.sendMessage(Object.assign({ cmd }, extra));
}

async function refresh() {
    state = await send("getState");
    if (!state || state.error) {
        document.body.insertAdjacentHTML("afterbegin",
            "<div class='banner'>Failed to load Flagchrome state: " + ((state && state.error) || "no response") + "</div>");
        return;
    }

    $("versionInfo").textContent = "v" + state.version + " (IPDB " + (state.ipdbVersion || "?") + ")";
    $("showFaviconsCheckbox").checked = !!state.prefs.showfavicons;
    $("openInMenu").value = state.prefs.openactionsin || "tabF";

    renderActions();
}

function renderActions() {
    const list = $("actionsList");
    list.innerHTML = "";

    // Map hotkey strings of the form "slot-N" to slot indices (0..3).
    const slotByActionId = new Map();
    let slotCounter = 0;
    for (const a of state.actions) {
        if (a.hotkey && a.hotkey.startsWith("slot-")) {
            slotByActionId.set(a.id, parseInt(a.hotkey.slice(5), 10));
        }
    }
    // Fallback: order-based slot assignment for actions whose hotkey is a string like "Alt+Shift+G"
    // (from imported Flagfox prefs). We don't honor the exact key, but we do tell the user which
    // slot it's been mapped to.
    let nextOrderSlot = 0;
    for (const a of state.actions) {
        if (a.hotkey && !a.hotkey.startsWith("slot-") && !slotByActionId.has(a.id)) {
            if (nextOrderSlot < 4) slotByActionId.set(a.id, nextOrderSlot++);
        }
    }

    state.actions.forEach((a, idx) => {
        const li = document.createElement("li");

        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = !!a.show;
        cb.title = "Show in context menu";
        cb.addEventListener("change", async () => {
            await send("setActionShow", { id: a.id, value: cb.checked });
            await refresh();
        });
        li.appendChild(cb);

        const icon = document.createElement("img");
        icon.className = "favicon";
        icon.src = chrome.runtime.getURL("icons/default.png");
        li.appendChild(icon);

        const nameWrap = document.createElement("div");
        const name = document.createElement("span");
        name.className = "action-name";
        name.textContent = a.localizedName || a.name;
        nameWrap.appendChild(name);
        if (a.custom) {
            const badge = document.createElement("span");
            badge.className = "custom-badge";
            badge.textContent = "custom";
            nameWrap.appendChild(badge);
        }
        const bindings = document.createElement("div");
        bindings.className = "action-bindings";
        const parts = [];
        if (a.iconclick) parts.push(`<code>${a.iconclick}</code>`);
        if (slotByActionId.has(a.id)) parts.push(`<code>hotkey slot ${slotByActionId.get(a.id) + 1}</code>`);
        bindings.innerHTML = parts.join(" ") || "<span class='muted'>no binding</span>";
        nameWrap.appendChild(bindings);
        li.appendChild(nameWrap);

        // Move up
        const up = document.createElement("button");
        up.className = "icon";
        up.textContent = "↑";
        up.disabled = idx === 0;
        up.addEventListener("click", async () => {
            await send("moveAction", { id: a.id, newId: idx - 1 });
            await refresh();
        });
        li.appendChild(up);

        // Move down
        const down = document.createElement("button");
        down.className = "icon";
        down.textContent = "↓";
        down.disabled = idx === state.actions.length - 1;
        down.addEventListener("click", async () => {
            await send("moveAction", { id: a.id, newId: idx + 1 });
            await refresh();
        });
        li.appendChild(down);

        // Edit
        const editBtn = document.createElement("button");
        editBtn.className = "icon";
        editBtn.textContent = "Edit";
        editBtn.addEventListener("click", () => openEditDialog(a));
        li.appendChild(editBtn);

        // Spacer
        const spacer = document.createElement("span");
        li.appendChild(spacer);

        list.appendChild(li);
    });
}

function openEditDialog(action) {
    editingId = action.id;
    $("editTitle").textContent = action.custom ? "Edit custom action" : "Edit action: " + action.name;
    $("editName").value = action.name;
    $("editName").disabled = !action.custom;
    $("editTemplate").value = action.template || "";
    $("editTemplate").disabled = !action.custom;
    $("editIconclick").value = action.iconclick || "";
    // Existing hotkey: if it's "slot-N", select it; otherwise leave "none".
    $("editHotkey").value = (action.hotkey && action.hotkey.startsWith("slot-")) ? action.hotkey : "";
    $("editDeleteBtn").style.display = action.custom ? "" : "none";
    $("editDialog").showModal();
}

$("editSaveBtn").addEventListener("click", async () => {
    const action = state.actions.find(a => a.id === editingId);
    if (!action) return;

    if (action.custom) {
        await send("updateAction", {
            id: editingId,
            name: $("editName").value.trim(),
            template: $("editTemplate").value.trim()
        });
    }
    await send("setActionBinding", {
        id: editingId,
        bindings: {
            hotclick: $("editIconclick").value || undefined,
            hotkey: $("editHotkey").value || undefined
        }
    });
    $("editDialog").close();
    await refresh();
});

$("editCancelBtn").addEventListener("click", () => $("editDialog").close());

$("editDeleteBtn").addEventListener("click", async () => {
    if (!confirm("Delete this custom action?")) return;
    await send("deleteAction", { id: editingId });
    $("editDialog").close();
    await refresh();
});

$("newActionBtn").addEventListener("click", async () => {
    const name = prompt("Name for new custom action:", "");
    if (!name) return;
    const template = prompt(
        "Template URL (use placeholders like {domainName}, {IPaddress}, {countryCode}):",
        "https://example.com/?q={domainName}"
    );
    if (!template) return;
    await send("createCustomAction", { name, template });
    await refresh();
});

$("showFaviconsCheckbox").addEventListener("change", async (e) => {
    await send("setPref", { name: "showfavicons", value: e.target.checked });
});

$("openInMenu").addEventListener("change", async (e) => {
    await send("setPref", { name: "openactionsin", value: e.target.value });
});

$("resetMessagesBtn").addEventListener("click", async () => {
    await send("resetNotifications");
    alert("Notifications reset for this session.");
});

$("resetAllBtn").addEventListener("click", async () => {
    if (!confirm("Reset ALL Flagchrome settings to defaults? This will erase your custom actions.")) return;
    await send("resetAll");
    await refresh();
});

refresh();

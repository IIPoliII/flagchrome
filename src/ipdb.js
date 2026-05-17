"use strict";
// FLAGCHROME — altered source version of Flagfox 6.1.98 / ipdb.js
// Modifications (May 2026): inlined into the service worker (no Worker subprocess).
// Provides global `IPDB_DIRECT` for synchronous (after load) IP->country lookups.

const IPv4DB = { type : "IPv4", filename : "ip4.cdb", bytesPerInt : 4, maxInt : 0xffffffff };
const IPv6DB = { type : "IPv6", filename : "ip6.cdb", bytesPerInt : 6, maxInt : 0xffffffffffff };
const IPDBmetadata = { filename : "metadata.json" };

function ipdb_load(db) {
    if (Object.is(db, IPDBmetadata)) {
        return fetch("/ipdb/"+IPDBmetadata.filename)
               .then(response => response.json())
               .then(data => loadIPDBmetadataJSON(data))
               .catch(e => { console.error("IPDB METADATA LOAD ERROR:", e, IPDBmetadata); throw e; });
    } else {
        return Promise.all([
                   fetch("/ipdb/"+db.filename),
                   ipdb_autoload(IPDBmetadata)
               ])
               .then(([response]) => response.arrayBuffer())
               .then(data => loadCompressedIPDBdata(db, data))
               .catch(e => { console.error("IPDB LOAD ERROR:", e, db); throw e; });
    }
}

function ipdb_autoload(obj) {
    switch (obj.loadstate) {
        case undefined:
            obj.loadstate = false;
            return ipdb_load(obj).then(() => void (obj.loadstate = true));
        case false:
            return wait(() => (obj.loadstate === true));
        case true:
            return Promise.resolve();
        default:
            throw new Error("invalid loadstate!");
    }
}

function decStringToInteger(string) { return parseInt(string, 10); }
function hexStringToInteger(string) { return parseInt(string, 16); }

function IPv4StringToInteger(ipString) {
    const octets = ipString.split(".").map(decStringToInteger);
    assert(octets.length === 4, "invalid IPv4 address string!");
    return ((octets[0] << 24) | (octets[1] << 16) | (octets[2] << 8) | octets[3]) >>> 0;
}

function expandIPv6String(ipString) {
    const blocks = ipString.toLowerCase().split(":"), block0 = "0000";
    for (let i=0; i<blocks.length; i++) {
        if (blocks[i].length === 0) {
            blocks[i] = block0;
            while (blocks.length < 8)
                blocks.splice(i,0,block0);
        } else while (blocks[i].length < 4)
            blocks[i] = "0" + blocks[i];
    }
    const expanded = blocks.join("");
    assert(blocks.length === 8 && expanded.length === 32, "invalid IPv6 address string!");
    return expanded;
}

const IPv4inIPv6rules = [
    {
        prefix : "00000000000000000000",
        extractIPv4Integer(ipString) {
            const block6 = ipString.substr(20,4);
            if (block6 === "ffff" || block6 === "0000")
                return hexStringToInteger(ipString.substr(24,8));
            return null;
        }
    },
    {
        prefix : "0064ff9b",
        extractIPv4Integer(ipString) { return hexStringToInteger(ipString.substr(24,8)); }
    },
    {
        prefix : "2002",
        extractIPv4Integer(ipString) { return hexStringToInteger(ipString.substr(4,8)); }
    },
    {
        prefix : "20010000",
        extractIPv4Integer(ipString) { return ~hexStringToInteger(ipString.substr(24,8)); }
    }
];

function loadIPDBmetadataJSON(data) {
    assert(isIntegerInRange(data.created, Date.parse("2018"), Date.now()), "missing/invalid IPDB timestamp!", data);
    assert(isNonEmptyString(data.hmac, 8), "missing/invalid metadata HMAC!", data);
    data.countryIDs = data.countryIDs.splitChunks(2);
    Object.assign(IPDBmetadata, data);
}

function loadCompressedIPDBdata(db, data) {
    assert(isObject(IPDBmetadata.size), "can't load IPDB data without loaded metadata", db);
    assert(data instanceof ArrayBuffer && data.byteLength, "missing/invalid data received on attempt to load " + db.filename);
    assert(data.byteLength === IPDBmetadata.size[db.type],
           db.filename + " or " + IPDBmetadata.filename + " is corrupt (got " + data.byteLength + " bytes but expected " + IPDBmetadata.size[db.type] + " bytes)");

    let pos = 0;
    function newFastDataView(length, intbytes) {
        const size = (intbytes>1) ? length*intbytes : length ;
        const view = new FastDataViewUBE(data,pos,size,intbytes);
        pos += size;
        return view;
    }

    const header = newFastDataView(6);
    const entries = header.getUint32(0);
    const rangewidthsdictlength = header.getUint16(4);
    const rangewidthsdict = newFastDataView(rangewidthsdictlength,db.bytesPerInt);
    const rangewidthIDs = newFastDataView(entries,2);
    const codeIDs = newFastDataView(entries,1);
    assert(pos === data.byteLength, db.filename + " read error");

    const rangeIPs = new (db.bytesPerInt==4 ? Uint32Array : Float64Array)(entries);
    const rangeCodes = new Uint8Array(codeIDs.bytes);

    (function(){
        let lastIP = 0;
        for (let i=0; i<entries; i++)
            rangeIPs[i] = (lastIP += rangewidthsdict.get(rangewidthIDs.get(i)));
    })();

    db.entryCount = entries;
    db.rangeIPs   = rangeIPs;
    db.rangeCodes = rangeCodes;
}

const countryCode8toString = (code8 => (code8 ? IPDBmetadata.countryIDs[code8] : null));

function ipdb_searchDB(db, int) {
    const { maxInt, entryCount, rangeIPs, rangeCodes } = db;
    assert(isIntegerInRange(int, 0, maxInt), "invalid IP integer");
    let min = 0, max = entryCount-1, mid;
    while (min <= max) {
        mid = Math.floor((min + max) / 2);
        if (int < rangeIPs[mid]) max = mid - 1;
        else if (int >= rangeIPs[mid+1]) min = mid + 1;
        else return countryCode8toString(rangeCodes[mid]);
    }
    return null;
}

function FastDataViewUBE(buffer, offset, size, bytesPerInt) {
    this.bytes = new Uint8Array(buffer, offset, size);
    switch (bytesPerInt) {
        case 2:  this.get = (i => this.getUint16(i*2));  return;
        case 4:  this.get = (i => this.getUint32(i*4));  return;
        case 6:  this.get = (i => this.getUint48(i*6));  return;
    }
}

FastDataViewUBE.prototype = {
    getUint8(offset) { return this.bytes[offset]; },
    getUint16(offset) {
        const bytes = this.bytes;
        return ((bytes[offset] << 8) | bytes[offset + 1]);
    },
    getUint32(offset) {
        const bytes = this.bytes;
        return ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
    },
    getUint48(offset) {
        return this.getUint16(offset)*0x100000000 + this.getUint32(offset+2);
    }
};

// Inline IPDB. Returns { meta, lookupIp(ip_str) -> code|null|undefined }.
const IPDB = {
    meta: { version: "?" },
    _readyPromise: null,

    load() {
        if (this._readyPromise) return this._readyPromise;
        this._readyPromise = Promise.all([
            ipdb_autoload(IPDBmetadata),
            ipdb_autoload(IPv4DB),
            ipdb_autoload(IPv6DB)
        ]).then(() => {
            const cdate = new Date(IPDBmetadata.created);
            this.meta = {
                version: cdate.getUTCFullYear() + "-" + (cdate.getUTCMonth()+1),
                age:     Math.floor((Date.now() - IPDBmetadata.created) / 86400000),
                hmac:    IPDBmetadata.hmac
            };
        }).catch(e => {
            console.error("Flagchrome IPDB load failure:", e);
            this.meta = { version: "ERROR", hmac: "ERROR", age: Infinity };
        });
        return this._readyPromise;
    },

    // Returns a country code string ("US", "FR", ...), null if not in DB, or special codes like "-L" for localhost.
    lookupIp(ip_str) {
        if (!isNonEmptyString(ip_str)) return null;

        // IPv4
        if (!ip_str.includes(":")) {
            try {
                return ipdb_searchDB(IPv4DB, IPv4StringToInteger(ip_str));
            } catch { return null; }
        }
        // IPv6 special: ::1 localhost
        if (ip_str === "::1") return "-L";
        // mixed notation ::ffff:1.2.3.4
        if (ip_str.includes(".")) {
            try { return ipdb_searchDB(IPv4DB, IPv4StringToInteger(ip_str.suffixAfter(":"))); }
            catch { return null; }
        }

        const longIPv6 = expandIPv6String(ip_str);
        for (const rule of IPv4inIPv6rules) {
            if (longIPv6.startsWith(rule.prefix)) {
                const int = rule.extractIPv4Integer(longIPv6);
                if (int === null) return null;
                try { return ipdb_searchDB(IPv4DB, int >>> 0); } catch { return null; }
            }
        }
        try { return ipdb_searchDB(IPv6DB, hexStringToInteger(longIPv6.substr(0,12))); }
        catch { return null; }
    },

    // Lookup country code by host. The Chrome port does not have a DNS API, so we rely on the
    // HostCache populated from webRequest IP observations. If we have no IP for the host,
    // resolves with an empty IP string.
    async lookupByHost(host, timeout) {
        await this.load(); // ensure DB is loaded before any lookup
        try {
            const cacheObj = await HostCache.lookup(host, timeout);
            if (cacheObj.ip === undefined) throw null;
            if (cacheObj.code === undefined) {
                cacheObj.code = this.lookupIp(cacheObj.ip);
            }
            return cacheObj;
        } catch {
            return { host, ip: "" };
        }
    }
};

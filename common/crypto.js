
const PREFIX_UID = "remembered_uid_for_"
const PREFIX_REMEMBER_DENIED = "remembered_denied_for_"
const PREFIX_CREDENTIAL = "credential_"
const PREFIX_ALT_SERVER = "alternative_server_"



function base32Decode(encodedString) {
  const base32Chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const encodedStringUpperCase = encodedString.toUpperCase();
  let buffer = '';
  let output = [];

  for (let i = 0; i < encodedStringUpperCase.length; i++) {
      const index = base32Chars.indexOf(encodedStringUpperCase[i]);
      if (index === -1) continue; // Skip invalid characters

      buffer += index.toString(2).padStart(5, '0'); // Convert to binary
      while (buffer.length >= 8) {
          output.push(parseInt(buffer.slice(0, 8), 2)); // Get byte
          buffer = buffer.slice(8); // Remove used bits
      }
  }

  return new Int8Array(output);
}


function generateWebClientId() {
  const rnd = crypto.getRandomValues(new Uint8Array(32));
  const s = bytesToBase64(rnd).replace(/[^a-z]/gi, '').substring(0, 6).toUpperCase();
  return [s.slice(0, 3), '-', s.slice(3)].join('');
}

async function generateOrGetSessionKey() {
  const sessionKey = await getKey("session_key");
  if (sessionKey != null) {
    console.debug("Current session key found");
    return sessionKey;
  }
  else {
    console.debug("No session key, generate new");
    const sessionKey = await generateAesKey(128);
    await setKey("session_key", sessionKey);
    return sessionKey;
  }
}

async function generateAesKey(length) {
  return crypto.subtle.generateKey(
    {
      name: "AES-GCM",
      length: length,
    },
    true,
    ["encrypt", "decrypt"]
  );
}


async function hashKeys(key1, key2, key3) {
  if (key3) {
    var key = new Uint8Array(key1.byteLength + key2.byteLength + key3.byteLength);
    key.set(new Uint8Array(key1), 0);
    key.set(new Uint8Array(key2), key1.byteLength);
    key.set(new Uint8Array(key3), key1.byteLength + key2.byteLength);
  }
  else {
    var key = new Uint8Array(key1.byteLength + key2.byteLength);
    key.set(new Uint8Array(key1), 0);
    key.set(new Uint8Array(key2), key1.byteLength);
  }

  const digest = await crypto.subtle.digest("SHA-256", key);

  return new Uint8Array(digest);
}



async function sha256(byteArray) {

  const key = new Uint8Array(byteArray.byteLength);
  key.set(new Uint8Array(byteArray), 0);

  const digest = await crypto.subtle.digest("SHA-256", key);

  return new Uint8Array(digest);
}

async function generateClientKeyPair() {
  return await crypto.subtle.generateKey(
      {
        name: "RSA-OAEP",
        modulusLength: 4096,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: "SHA-256",
      },
      true,
      ["encrypt", "decrypt"],
    );
}

async function destroyAllKeys() {
  clientKeyPair = null;
  await deleteKey("temp_client_keypair");
  await deleteKey("client_keypair");
  await deleteKey("app_public_key");
  await deleteKey("base_key");
  await destroySessionKey();
}

async function getSupportedKeyLength(isFromBg) {
  return await getTempOrLocalKey("symmetric_key_length", isFromBg) || 128;
}

async function destroySessionKey() {
  await deleteKey("session_key");
}

async function jwkToPublicKey(jwk) {

  return crypto.subtle.importKey(
    "jwk",
    jwk,
    {
      name: "RSA-OAEP",
      hash: "SHA-1",
    },
    true,
    ["encrypt"],
  );
}

async function publicKeyToJWK(key) {
  return await crypto.subtle.exportKey("jwk", key);
}

async function getPublicKeyFingerprint(key, separator) {
  const jwk = await publicKeyToJWK(key);
  const buffer = new TextEncoder().encode(jwk.n);
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return bytesToHex(new Uint8Array(digest), separator);
}

async function getPublicKeyStandarizedFingerprint(key, separator) {
  const jwk = await publicKeyToJWK(key);
  const buffer = base64ToBytes(jwk.n);
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return bytesToHex(new Uint8Array(digest), separator);
}

async function getPublicKeyShortenedFingerprint(key) {
  const jwk = await publicKeyToJWK(key);
  const buffer = new TextEncoder().encode(jwk.n);

  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return toShortenedFingerprint(new Uint8Array(digest));
}

function toShortenedFingerprint(keyAsArray) {
  const fingerprint = bytesToBase64(keyAsArray).replace(/[^a-z]/gi, '').substring(0, 7).toUpperCase();
  return fingerprint.substring(0, 2) + "-" + fingerprint.substring(2, 5) + "-" + fingerprint.substring(5, 7);
}

async function aesKeyToArray(aesKey) {
  const exported = await crypto.subtle.exportKey("raw", aesKey);
  return new Uint8Array(exported); 
}

async function arrayToAesKey(array) {
  return crypto.subtle.importKey("raw", array, 
  "AES-GCM", true, [
    "encrypt",
    "decrypt",
  ]);
}

function createRandomValues(length) {
  return crypto.getRandomValues(new Uint8Array(length));
}

async function encryptMessage(key, message) {
  const enc = new TextEncoder();
  const encoded = enc.encode(message); 
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv },
    key,
    encoded,
  );

  return "EWM:" + bytesToBase64(iv) + ":" + bytesToBase64(new Uint8Array(ciphertext));
}

async function decryptMessage(key, encrypted) {
  const splitted = encrypted.split(":");
  const type = splitted[0];
  if (type !== "EWM" ) {
    throw new Error("Unknown type");
  }
  const iv = base64ToBytes(splitted[1]);
  const ciphertext = base64ToBytes(splitted[2]);
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv }, 
    key, 
    ciphertext
  );
  return new TextDecoder().decode(new Uint8Array(decrypted));
}


async function encryptWithPublicKey(publicKey, payload) {
  const rsaEncrypted = await crypto.subtle.encrypt(
    {
      name: "RSA-OAEP",
    },
    publicKey,
    payload,
  );

  return new Uint8Array(rsaEncrypted);
}

async function decryptWithPrivateKey(privateKey, encrypted) {
  const rsaDecrypted = await crypto.subtle.decrypt(
    {
      name: "RSA-OAEP",
    },
    privateKey,
    encrypted,
  );

  return new Uint8Array(rsaDecrypted);
}


async function hmac(hashAlgorithm, secret, message) {

  const hmacParams = {
    name: "HMAC",
    hash: hashAlgorithm
  };
  const key = await crypto.subtle.importKey("raw", secret, hmacParams, false, ["sign"]);

  const signature = await crypto.subtle.sign("HMAC", key, message);
  return new Uint8Array(signature);
}


function parseOtpAuth(otpAuthUrl) {
  try {
    const url = new URL(otpAuthUrl.toLowerCase());
    const type = url.hostname;
    if (type !== "hotp" && type !== "totp") {
      console.error("Cannot parse OTP auth url, unknown type: " + type, otpAuthUrl);
      return null;
    }

    const params = url.searchParams;
    if (!params || params === null || params.length == 0) {
      console.error("Cannot parse OTP auth url, no params provided", otpAuthUrl);
      return null;
    }

    const secret = params.get("secret");
    if (!secret || secret === null) {
      console.error("Cannot parse OTP auth url, no secret provided", otpAuthUrl);
      return null;
    }
    const decodedSecret = base32Decode(secret);
    if (decodedSecret.length == 0) {
      console.error("Cannot parse OTP auth url, empty secret provided", otpAuthUrl);
      return null;
    }

    let algorithm = params.get("algorithm");
    if (algorithm === "sha1") {
      algorithm = "SHA-1";
    }
    else if (algorithm === "sha256") {
      algorithm = "SHA-256";
    }
    else if (algorithm === "sha512") {
      algorithm = "SHA-512";
    }
    else {
      console.error("Cannot parse OTP auth url, no valid algorithm provided: " + algorithm, otpAuthUrl);
      return null;
    }

    let digits;
    if (!params.has("digits")) {
      console.error("Cannot parse OTP auth url, no digits provided", otpAuthUrl);
      return null;
    }
    else {
      digits = parseInt(params.get("digits"));
      if (isNaN(digits) || digits < 1 || digits > 9) {
        console.error("Cannot parse OTP auth url, invalid digits provided: " + digits, otpAuthUrl);
        return null;
      }
    }

    let counter;
    let period;

    if (type === "hotp") {
      if (!params.has("counter")) {
        console.error("Cannot parse OTP auth url, no counter for HOTP provided", otpAuthUrl);
        return null;
      }
      else {
        counter = parseInt(params.get("counter"));
        if (isNaN(counter) || counter < 0) {
          console.error("Cannot parse OTP auth url, invalid counter provided: " + counter, otpAuthUrl);
          return null;
        }
      }
    }
    else if (type === "totp") {
      if (!params.has("period")) {
        console.error("Cannot parse OTP auth url, no period for TOTP provided", otpAuthUrl);
        return null;
      }
      else {
        period = parseInt(params.get("period"));
        if (isNaN(period) || period < 1) {
          console.error("Cannot parse OTP auth url, invalid period provided: " + period, otpAuthUrl);
          return null;
        }
      }
    }

    return {
      type: type,
      secret: decodedSecret,
      algorithm: algorithm,
      digits: digits,
      counter: counter,
      period: period
    };
  } catch(e) {
    console.error("Cannot parse OTP auth url:" + otpAuthUrl, e);
    return null;
  }
}

function byteArrayToDigitsRFC6238(bytes, digits) {
  const offset = bytes[bytes.length - 1] & 0xf;

  const binary =
      ((bytes[offset] & 0x7f) << 24) |
      ((bytes[offset + 1] & 0xff) << 16) |
      ((bytes[offset + 2] & 0xff) << 8) |
      (bytes[offset + 3] & 0xff);

  return Math.floor(binary % Math.pow(10, digits));
}

function longToByteArrayRFC6238(long) {
  const buffer = new ArrayBuffer(8); 
  const view = new DataView(buffer);
  view.setBigInt64(0, BigInt(long));
  return new Uint8Array(buffer); 
}

async function parseAndCalcOtp(credential) {
  if (credential.otp) {
    const otpAuth = parseOtpAuth(credential.otp);
    if (otpAuth !== null) {
      return await calcOtp(otpAuth);
    }
  }
  return null;
}

async function calcOtp(otpAuth, format) {

  let counter = otpAuth.counter; 
  if (otpAuth.type === "totp") {
    counter = Math.floor( Date.now() / (otpAuth.period * 1000) );
  }
  const input = longToByteArrayRFC6238(counter);
  const bytes = await hmac(otpAuth.algorithm, otpAuth.secret, input);

  const otp = byteArrayToDigitsRFC6238(bytes, otpAuth.digits);

  const otpString = otp.toString().padStart(otpAuth.digits, '0');
  if (format) {
    return formatOtp(otpString);
  }
  else {
    return otpString;
  }
}

function calcTotpRemainingTime(otpAuth) {

  if (otpAuth.type === "totp") {
    const periodInMillis = otpAuth.period * 1000;
    const elapsedMillisOfPeriod = Date.now() % periodInMillis;

    const duration = periodInMillis - elapsedMillisOfPeriod;
    return duration / periodInMillis;
  }
  else {
    return null;
  }
}

function indicateTotpRemainingTime(otpAuth) {
  const t = calcTotpRemainingTime(otpAuth);
  if (t == null) {
    return "";
  }
  if (t >= 0.8) return "\u25CB";
  if (t >= 0.6) return "\u25D4";
  if (t >= 0.4) return "\u25D1";
  if (t >= 0.2) return "\u25D5";
  return "\u25CF";
}

function base64ToBytes(base64) {
  base64 = base64
            .replace(/=\\n/g, '')
            .replace(/-/g, '+')
            .replace(/_/g, '/');
  const binString = atob(base64);
  return Uint8Array.from(binString, (m) => m.codePointAt(0));
}

function formatOtp(otpString) {
  if (otpString.length === 6) {
      return otpString.substring(0, 3) + ' ' + otpString.substring(3);
  } else if (otpString.length === 7) {
      return otpString.substring(0, 2) + ' ' + otpString.substring(2, 5) + ' ' + otpString.substring(5);
  } else if (otpString.length === 8) {
      return otpString.substring(0, 4) + ' ' + otpString.substring(4);
  } else if (otpString.length === 9) {
      return otpString.substring(0, 3) + ' ' + otpString.substring(3, 6) + ' ' + otpString.substring(6);
  } else {
      return otpString;
  }
}

function bytesToBase64(bytes) {
  const byteArray = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binString = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < byteArray.length; i += chunkSize) {
    binString += String.fromCharCode(...byteArray.subarray(i, i + chunkSize));
  }
  return btoa(binString);
}

function bytesToHex(bytes, separator) {
  return Array.from(bytes, function(byte) {
    return ('0' + (byte & 0xFF).toString(16)).slice(-2);
  }).join(separator || '');
}


function openDb() {
  return new Promise((resolve, reject) => {

    // Open (or create) the database
    var open = indexedDB.open("anotherpass-webext", 1);

    // Create the schema
    open.onupgradeneeded = function() {
        var db = open.result;
        db.createObjectStore("keyStore", {keyPath: "key"});
    };

    open.onerror = event => reject(event.target.error);
    open.onsuccess = function() {
      var db = open.result;
      resolve(db);
    };
  });
}

/**
 * Sets a key/value pair that only lives in memory and is bound to the browser session.  

 */
function setTemporaryKey(key, value, isFromBg) {
  return new Promise(async (resolve, reject) => {

    if (isFromBg) {  
      setSessionValue(key, value).then(value => resolve(value));
    }
    else {
      chrome.runtime.sendMessage({
        action: "set_session_value",
        key: key,
        value: value,
      })
      .then(response => resolve(response.result))
      .catch(e => {
        console.error(e);
        reject();
      });
    }
  
  });
}

/**
 * Gets the value of a key that only lives in memory and is bound to the browser session.  
 */
function getTemporaryKey(key, isFromBg) {
  return new Promise(async (resolve, reject) => {

    if (isFromBg) {  
      getSessionValue(key).then(value => resolve(value));
    }
    else {
      const response = await chrome.runtime.sendMessage({
        action: "get_session_value",
        key: key,
      });
      resolve(response.result);
    }
  });
 
}

/**
 * Deletes the value of a key that only lived in memory and is bound to the browser session.  
 */
function deleteTemporaryKey(key, isFromBg) {
  return new Promise(async (resolve, reject) => {

    if (isFromBg) {  
      deleteSessionValue(key).then(value => resolve(value));
    }
    else {
      const response = await chrome.runtime.sendMessage({
        action: "delete_session_value",
        key: key,
      });
      resolve(response.result);
    }
  });
}

/**
 * Gets the value of a key that first lives in memory and is bound to the browser session, or, if nothing found, lives in the local storage.
 */
function getTempOrLocalKey(key, isFromBg) {
  return new Promise(async (resolve, reject) => {
    const value = await getTemporaryKey(key, isFromBg);
    
    if (value) {
      console.debug("found temp key value for local " + key);
      resolve(value);
      return;
    }
    resolve(await getLocalValue(key));
  });
}

async function getLocalValue(key) {
  const result = await chrome.storage.local.get([key]);
  if (result === undefined) {
    return null;
  }
  const value = result[key];
  if (value === undefined) {
    return null;
  }
  else {
    return value;
  }
}

async function setLocalValue(key, value) {
  return chrome.storage.local.set({ [key]: value });
}

async function removeLocalValue(key) {
  const result = await chrome.storage.local.remove([key]);
  if (result === undefined) {
    return null;
  }
  const value = result[key];
  if (value === undefined) {
    return null;
  }
  else {
    return value;
  }
}

async function getAllLocalValues() {
  const all = await chrome.storage.local.get();
  if (all === undefined) {
    return [];
  }
  return Object.entries(all);
}

async function clearLocalValues() {
  return chrome.storage.local.clear();
}


async function getSessionValue(key) {
  const result = await chrome.storage.session.get([key]);
  if (result === undefined) {
    return null;
  }
  const value = result[key];
  if (value === undefined) {
    return null;
  }
  else {
    return value;
  }
}

async function setSessionValue(key, value) {
  return chrome.storage.session.set({ [key]: value });
}

async function deleteSessionValue(key) {
  const result = await chrome.storage.session.remove([key]);
  if (result === undefined) {
    return null;
  }
  const value = result[key];
  if (value === undefined) {
    return null;
  }
  else {
    return value;
  }
}

async function clearSessionValues() {
  return chrome.storage.session.clear();
}


function setKey(key, value) {
  return new Promise(async (resolve, reject) => {
    const db = await openDb();
    const tx = db.transaction("keyStore", 'readwrite');
    let result;    

    tx.onerror = event => {
      console.error("Cannot store key " + key, event.target.error);
      return reject(event.target.error);
    };
    
    const store = tx.objectStore("keyStore");
    const request = store.put({key: key, value: value});
    request.onsuccess = _ => result = request.result;
    
    tx.oncomplete = function() {
      db.close();
      resolve(result);
    };
  });
}

function getKey(key) {
  return new Promise(async (resolve, reject) => {

    const db = await openDb();
    const tx = db.transaction("keyStore", 'readwrite');
   
    let result;    
    tx.onerror = event => reject(event.target.error);
    
    const store = tx.objectStore("keyStore");
    const data = store.get(key);
    data.onsuccess = () => {
      //console.debug("Got back: " + JSON.stringify(data.result));
      if (data.result) {
        result = data.result.value;
      }
      else {
        result = null;
      }
    };
    
    tx.oncomplete = function () {
      db.close();
      resolve(result);
    };
  });
}

function deleteKey(key) {
  return new Promise(async (resolve, reject) => {
    const db = await openDb();
    const tx = db.transaction("keyStore", 'readwrite');
   
    let result;    
    tx.onerror = event => reject(event.target.error);
    
    const store = tx.objectStore("keyStore");
    const request = store.delete(key);
    request.onsuccess = _ => result = request.result;
    
    tx.oncomplete = function() {
      resolve(result);
      db.close();
    };
  });
}



async function getClientKey(isFromBg) {
  const clientKeyData = await getTemporaryKey("clientKey", isFromBg);

  if (!clientKeyData) {
    console.log("No client key found");
    return;
  }
  const timestamp = clientKeyData.timestamp;
  const now = Date.now();
  const age = now - timestamp;

  const lockTimeout = await getLocalValue("lock_timeout") || 60;
  const threshold = 1000 * 60 * lockTimeout;
  console.debug("Client key age " + age + "ms (now " + now + " old timestamp " + timestamp + "), lock timeout (ms): " + threshold);
  if (age > threshold) { 
    console.log("Client key too old, logging out");
    deleteTemporaryKey("clientKey", isFromBg); 
    deleteTemporaryKey("last_used_credential", isFromBg);
    return;
  }

  const clientKeyBase64 = clientKeyData.clientKey;
  const clientKeyArray = base64ToBytes(clientKeyBase64);
  const clientKey = await arrayToAesKey(clientKeyArray);

  // update access timestamp
  await setTemporaryKey("clientKey", 
  {
    clientKey: clientKeyBase64,
    timestamp: Date.now()
  },
  isFromBg);

  return clientKey;
}


async function isLocalVaultUnlocked(isFromBg) {
  const clientKey = await getClientKey(isFromBg);
  if (clientKey) {
    return true;
  }
  return false;
}


const MULTI_PART_PUBLIC_SUFFIXES = new Set([
  "co.uk", "org.uk", "gov.uk", "ac.uk", "me.uk", "net.uk",
  "com.au", "net.au", "org.au", "edu.au", "gov.au",
  "co.jp", "ne.jp", "or.jp", "ac.jp", "go.jp",
  "com.br", "net.br", "org.br",
  "com.cn", "net.cn", "org.cn", "gov.cn",
  "co.in", "net.in", "org.in",
  "com.mx", "com.tw", "com.hk", "com.sg", "com.tr",
  "co.nz", "co.za", "co.kr", "co.il", "co.id",
  "github.io", "gitlab.io", "pages.dev", "vercel.app", "netlify.app",
  "herokuapp.com", "appspot.com", "blogspot.com", "wordpress.com",
  "firebaseapp.com", "web.app", "s3.amazonaws.com",
]);

function isIpHostname(hostname) {
  if (!hostname) {
    return false;
  }
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) || hostname.includes(":");
}

function extractHostname(value) {
  if (!value || typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  try {
    const normalized = trimmed.includes("://") ? trimmed : "https://" + trimmed;
    const hostname = new URL(normalized).hostname.toLowerCase().replace(/\.$/, "");
    if (!hostname || hostname.includes(" ")) {
      return null;
    }
    return hostname;
  } catch (e) {
    return null;
  }
}

function getEffectiveSiteDomain(hostname) {
  if (!hostname) {
    return null;
  }
  const cleanHost = hostname.toLowerCase().replace(/\.$/, "");
  if (isIpHostname(cleanHost)) {
    return cleanHost;
  }
  const parts = cleanHost.split(".").filter(Boolean);
  if (parts.length <= 2) {
    return cleanHost;
  }
  if (parts.length >= 4) {
    const lastThree = parts.slice(-3).join(".");
    if (MULTI_PART_PUBLIC_SUFFIXES.has(lastThree)) {
      return parts.slice(-4).join(".");
    }
  }
  const lastTwo = parts.slice(-2).join(".");
  if (MULTI_PART_PUBLIC_SUFFIXES.has(lastTwo)) {
    return parts.slice(-3).join(".");
  }
  return lastTwo;
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isCredentialMatchingUrl(tabUrl, credentialWebsite, credentialName) {
  const tabHost = extractHostname(tabUrl);
  if (!tabHost) {
    return false;
  }
  const tabSiteDomain = getEffectiveSiteDomain(tabHost);

  if (credentialWebsite && typeof credentialWebsite === "string" && credentialWebsite.trim().length > 0) {
    const tokens = credentialWebsite.trim().split(/[\s,;]+/);
    for (const token of tokens) {
      const credHost = extractHostname(token);
      if (!credHost) {
        continue;
      }
      if (isIpHostname(tabHost) || isIpHostname(credHost)) {
        if (tabHost === credHost) {
          return true;
        }
        continue;
      }
      if (tabHost === credHost
        || (credHost.includes(".") && !MULTI_PART_PUBLIC_SUFFIXES.has(credHost) && tabHost.endsWith("." + credHost))) {
        return true;
      }
      if (tabSiteDomain && getEffectiveSiteDomain(credHost) === tabSiteDomain) {
        return true;
      }
    }
  }

  if (credentialName && typeof credentialName === "string" && tabSiteDomain && !isIpHostname(tabHost)) {
    const lowerName = credentialName.trim().toLowerCase();
    const boundaryPattern = new RegExp("(?:^|[^a-z0-9-])" + escapeRegExp(tabSiteDomain) + "(?:$|[^a-z0-9-])");
    if (boundaryPattern.test(lowerName)) {
      return true;
    }
  }

  return false;
}

async function createIndex(targetUrl) {
  const hostname = extractHostname(targetUrl);
  const siteDomain = getEffectiveSiteDomain(hostname) || (hostname || "");
  const utf8Encoded = new TextEncoder();
  const hash = await sha256(utf8Encoded.encode(siteDomain));
  const index = bytesToBase64(hash);
  console.debug("index for " + siteDomain, index);
  return index;
}

const LEGACY_PBKDF2_ITERATIONS = 200361;
const DEFAULT_PBKDF2_ITERATIONS = 1010565;

async function deriveKeyFromPassword(password, salt, iterations = DEFAULT_PBKDF2_ITERATIONS) {
  const enc = new TextEncoder();
  const passwordKey = await crypto.subtle.importKey(
    "raw",
    enc.encode(password),
    "PBKDF2",
    false,
    ["deriveBits", "deriveKey"],
  );
  return await crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: salt,
      iterations: iterations,
      hash: "SHA-256",
    },
    passwordKey,
    { name: "AES-GCM", length: 256 },
    true,
    ["encrypt", "decrypt"],
  );
}

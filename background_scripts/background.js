console.log("Start extension");

const CONTENT_SCRIPT_ALLOWED_ACTIONS = new Set([
  "get_tab_id",
  "get_session_value",
]);

const CONTENT_SCRIPT_READABLE_SESSION_KEYS = new Set([
  "linked",
  "render_content_icon",
  "opacity_content_icon",
  "position_content_icon",
]);

const LAST_USED_CREDENTIAL_TTL_MS = 5 * 60 * 1000;
let lastUsedCredentialTimeout = null;

function isExtensionPageSender(sender) {
  if (!sender || sender.id !== chrome.runtime.id || !sender.url) {
    return false;
  }
  return sender.url.startsWith(chrome.runtime.getURL(""));
}

// global background listener, controlled with an "action"-property
chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
  console.log("background action: " + message.action + ", sender: " + (sender && sender.url));

  const fromExtensionPage = isExtensionPageSender(sender);
  if (!fromExtensionPage) {
    if (!sender || sender.id !== chrome.runtime.id || !CONTENT_SCRIPT_ALLOWED_ACTIONS.has(message && message.action)) {
      console.warn("Rejected unauthorized background action from non-extension sender:", message && message.action, sender && sender.url);
      return false;
    }
  }

  switch (message.action) {
    case "create_context_menu": {
      createContextMenu();

      return false;
    }

    case "remove_context_menu": {
      removeContextMenu();

      return false;
    }

    case "get_tab_id": {
      sendResponse({tabId: sender.tab ? sender.tab.id : undefined});

      return false;
    }

    case "get_caller_tab": {
      sendResponse({
        tabId: sender.tab ? sender.tab.id : undefined,
        url: sender.tab ? sender.tab.url : undefined,
      });

      return false;
    }
   
    case "get_session_value": {
      if (!fromExtensionPage && !CONTENT_SCRIPT_READABLE_SESSION_KEYS.has(message.key)) {
        console.warn("Rejected unauthorized session key read:", message.key, sender && sender.url);
        sendResponse({result: null});
        return false;
      }

      getSessionValue(message.key).then(async value => {
        if (message.key === "last_used_credential" && value && value.expiresAt && Date.now() > value.expiresAt) {
          await deleteSessionValue("last_used_credential");
          sendResponse({result: null});
          return;
        }
        sendResponse({result: value});
      }).catch(() => {
        sendResponse({result: null});
      });

      return true;  
    }
    
    case "set_session_value": {

      setSessionValue(message.key, message.value).then(value => {
        sendResponse({result: value});
      }).catch(() => {
        sendResponse({result: null});
      });

      return true;  
    }
    
    case "delete_session_value": {
      deleteSessionValue(message.key).then(value => {
        sendResponse({result: value});
      }).catch(() => {
        sendResponse({result: null});
      });

      return true;  
    }   

    case "setup_vault_password": {
      setupVaultPassword(message.password).then(() => {
        sendResponse();
      }).catch(() => {
        sendResponse();
      });

      return true;  
    }

    case "unlock_with_password": {
      loadClientKeyFromStorage(message.password).then((result) => {
        sendResponse({result: result});
      }).catch(() => {
        sendResponse({result: false});
      });

      return true;  
    }
    
    case "update_extension_icon": {
      isLocalVaultUnlocked(true).then(isUnlocked => {
        console.log("update_extension_icon", isUnlocked);
        updateExtensionIcon(isUnlocked);
      }).finally(() => {
        sendResponse();
      });

      return true;  
    }

    case "start_password_request_flow": {
      const targetTabId = sender.tab ? sender.tab.id : message.tabId;
      const targetUrl = sender.tab ? sender.tab.url : message.url;
      openPasswordRequestDialog("fetch_credential_for_url", targetTabId, targetUrl, undefined, message.user);

      return false;  
    }

    case "start_password_creation_flow": {
      const targetTabId = sender.tab ? sender.tab.id : message.tabId;
      const targetUrl = sender.tab ? sender.tab.url : message.url;
      openPasswordRequestDialog("create_credential_for_url", targetTabId, targetUrl, undefined, message.user);

      return false;  
    }
    
    case "start_single_password_request_flow": {
      openPasswordRequestDialog("fetch_single_credential");

      return false;  
    }
    
    case "start_multiple_passwords_request_flow": {
      openPasswordRequestDialog("fetch_multiple_credentials");

      return false;  
    }    

    case "start_all_passwords_request_flow": {
      openPasswordRequestDialog("fetch_all_credentials");

      return false;  
    }
    
    case "start_download_vault_backup_flow": {
      openPasswordRequestDialog("download_vault_backup");

      return false;  
    }

    case "start_import_credentials_file_flow": {
      openPasswordRequestDialog("import_credentials_file");

      return false;
    }

    case "start_sync_password_request_flow": {
      openPasswordRequestDialog("fetch_credential_for_uid", undefined, undefined, message.uid);

      return false;  
    }
        
    case "start_sync_passwords_request_flow": {
      openPasswordRequestDialog("fetch_credentials_for_uids");

      return false;  
    }
    
    case "start_client_key_request_flow": {
      const targetTabId = sender.tab ? sender.tab.id : message.tabId;
      openPasswordRequestDialog("get_client_key", targetTabId);

      return false;  
    }
    
    case "request_credential": {
      fetchCredential(message, sendResponse);

      return true;  
    }
    
    case "list_local_credentials": {
      const targetUrl = sender.tab ? sender.tab.url : message.url;
      listLocalCredentials(targetUrl, sendResponse);

      return true;  
    }
    
    case "forward_credential": {
      const targetTabId = sender.tab ? sender.tab.id : message.tabId;
      forwardCredential(targetTabId, message.uid);

      return false;  
    }
    
    case "paste_credential": {
      const targetTabId = sender.tab ? sender.tab.id : message.tabId;
      pasteCredential(targetTabId, message.user, message.password, message.name, message.otp, sendResponse);

      return true;  
    }

        
    case "apply_credential": {


      chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
        if (tabs.length > 0) {
          forwardCredential(tabs[0].id, message.uid);
        }
      });

      return false;  
    }
    
    case "get_username_from_field": {
      const targetTabId = sender.tab ? sender.tab.id : message.tabId;
      if (targetTabId === undefined) {
        sendResponse({});
        return false;
      }
      chrome.tabs.sendMessage(targetTabId, { action: "get_username_from_field" })
        .then(sendResponse)
        .catch(() => sendResponse({}));

      return true;  
    }
        
    case "close_credential_dialog": {
      const targetTabId = sender.tab ? sender.tab.id : message.tabId;
      if (targetTabId !== undefined) {
        chrome.tabs.sendMessage(targetTabId, { action: "close_credential_dialog" }).catch(() => {});
      }

      return false;  
    }

            
    case "close_all_credential_dialogs": {
      closeAllCredentialDialogs(message);

      return false;  
    }
    
    case "refresh_credential_dialog": {
      const targetTabId = sender.tab ? sender.tab.id : message.tabId;
      if (targetTabId !== undefined) {
        chrome.tabs.sendMessage(targetTabId, { action: "refresh_credential_dialog" }).catch(() => {});
      }

      return false;  
    }
    
    case "start_link_flow": {
      openLinkWithQrCodeDialog(message.relink);

      return false;  
    }
    
    case "start_unlink_flow": {
      unlinkApp().then(async _ => {
        sendResponse();
      }).catch(() => {
        sendResponse();
      });

      return true;  
    }
    
    case "link_to_app": {
      linkToApp(sendResponse);

      return true;  
    }
    
  }

  return false; 
});


getLocalValue("linked").then(async (linked) => {
  console.debug("app linked", linked);

  if (linked) {
  
    // init internal cache to avoid accessing local storage from content script
    await setSessionValue("linked", linked);
  
    const renderContentIcon = await getLocalValue("render_content_icon");
    const opacityOfContentIcon = await getLocalValue("opacity_content_icon");
    const positionOfContentIcon = await getLocalValue("position_content_icon");

    await setSessionValue("render_content_icon", renderContentIcon);
    await setSessionValue("opacity_content_icon", opacityOfContentIcon);
    await setSessionValue("position_content_icon", positionOfContentIcon);
  
  
    createContextMenu();
  }
});




function closeAllCredentialDialogs() {

  chrome.tabs.query({ }, function (tabs) {

    for (var i = 0; i < tabs.length; i++) {
      chrome.tabs.sendMessage(tabs[i].id, { action: "close_credential_dialog" }).catch(() => {});
    }
  });
}

function createContextMenu() {
  chrome.contextMenus.create({
    id: "anotherpass-open-dialog",
    title: chrome.i18n.getMessage("lblOpenCredentialChooser"),
    contexts: ["editable"],
  },
    () => void chrome.runtime.lastError
  );

  chrome.contextMenus.create({
    id: "anotherpass-credential-request",
    title: chrome.i18n.getMessage("lblRequestCredential"),
    contexts: ["editable"],
  },
    // See https://extensionworkshop.com/documentation/develop/manifest-v3-migration-guide/#event-pages-and-backward-compatibility
    // for information on the purpose of this error capture.
    () => void chrome.runtime.lastError
  );

  chrome.contextMenus.create({
    id: "anotherpass-credential-create-request",
    title: chrome.i18n.getMessage("lblCreateCredential"),
    contexts: ["editable"],
  },
    // See https://extensionworkshop.com/documentation/develop/manifest-v3-migration-guide/#event-pages-and-backward-compatibility
    // for information on the purpose of this error capture.
    () => void chrome.runtime.lastError
  );

  chrome.contextMenus.onClicked.addListener(onContextMenuClicked);
}


function removeContextMenu() {
  chrome.contextMenus.remove("anotherpass-open-dialog");
  chrome.contextMenus.remove("anotherpass-credential-request");
  chrome.contextMenus.remove("anotherpass-credential-create-request");

  chrome.contextMenus.onClicked.removeListener(onContextMenuClicked);
}


function onContextMenuClicked(info, tab) {
  if (info.menuItemId === "anotherpass-credential-request") {
    console.debug("tabUrl", tab.url);
    openPasswordRequestDialog("fetch_credential_for_url", tab.id, tab.url);
  }
  else if (info.menuItemId === "anotherpass-credential-create-request") {
    console.debug("tabUrl", tab.url);
    openPasswordRequestDialog("create_credential_for_url", tab.id, tab.url);
  }
  else if (info.menuItemId === "anotherpass-open-dialog") {
    chrome.tabs.sendMessage(tab.id, { action: "open_credential_dialog" }).catch(() => {});
  }
}


async function cacheLastUsedCredential(user, password, name, otp) {
  await setSessionValue("last_used_credential", {
    user: user,
    password: password,
    name: name,
    otp: otp,
    expiresAt: Date.now() + LAST_USED_CREDENTIAL_TTL_MS,
  });
  if (lastUsedCredentialTimeout !== null) {
    clearTimeout(lastUsedCredentialTimeout);
  }
  lastUsedCredentialTimeout = setTimeout(() => {
    lastUsedCredentialTimeout = null;
    deleteSessionValue("last_used_credential");
  }, LAST_USED_CREDENTIAL_TTL_MS);
}

async function forwardCredential(tabId, uid) {

  const clientKey = await getClientKey(true);

  if (clientKey) {

    const encCredential = await findLocalByUid(PREFIX_CREDENTIAL, uid);

    if (encCredential) {
      try {
        const credential = JSON.parse(await decryptMessage(clientKey, encCredential));
        const otp = await parseAndCalcOtp(credential);
        await cacheLastUsedCredential(credential.user, credential.password, credential.name, otp);
        chrome.tabs.sendMessage(tabId,
          { action: "paste_credential", password: credential.password, user: credential.user, name: credential.name, otp: otp })
          .catch(() => {});
      } catch(e) {
        console.error("cannot decrypt credential with uid " + uid + ". Ignored.", e);
      }
    }
    
  }
}

async function pasteCredential(tabId, user, password, name, otp, sendResponse) {
  await cacheLastUsedCredential(user, password, name, otp);
  chrome.tabs.sendMessage(tabId, { action: "paste_credential", password: password, user: user, name: name, otp: otp })
    .catch(() => {})
    .finally(() => {
      if (sendResponse) {
        sendResponse();
      }
    });
}

async function findLocalByUid(prefix, uid) {
  const all = await getAllLocalValues();
  for (const [key, value] of all) {
    if (key.startsWith(prefix)) {
      const keyUid = key.substring(prefix.length);
      if (keyUid === uid) {
        return value;
      }
    }
  }
}

function fetchCredential(message, sendResponse) {

  const request = {
    action: "request_credential",
    command: message.command,
    requestIdentifier: message.requestIdentifier,
    website: message.website === null ? undefined : message.website,
    user: message.user,
    uid: message.uid === null ? undefined : message.uid,
    uids: message.uids,
    ...(message.filename ? { filename: message.filename } : {}),
    ...(typeof message.fileSize === "number" ? { fileSize: message.fileSize } : {}),
    ...(message.supportsEncryptedDownload ? { supportsEncryptedDownload: true } : {}),
  };

  getLocalValue("polling_interval").then((value) => {
    const pollingInterval = (value || 2) * 1000;

    let timeout = Math.min(pollingInterval, 2000);
    if (message.command === "cancel_request") {
      timeout = 1000; 
    }
    console.debug("timeout", timeout);
    console.debug("pollingInterval", pollingInterval);
    remoteCall(request, sendResponse, true, timeout);  
  });
  
}

async function listLocalCredentials(url, sendResponse) {

  const clientKey = await getClientKey(true);

  if (clientKey) {

    updateExtensionIcon(true);

    
    const allCredentialNames = [];
    const suggestedCredentialNames = [];

    let preferedUid;
    if (url) {
      const index = await createIndex(url);
      preferedUid = await getLocalValue(PREFIX_UID + index);
      console.debug("found prefered for " + url + ": " + preferedUid);
    }

    console.debug("read local credentials", url);
    const all = await getAllLocalValues();
    for (const [key, value] of all) {

      if (key.startsWith(PREFIX_CREDENTIAL)) {
        try {
          const credential = JSON.parse(await decryptMessage(clientKey, value));
          //console.debug("credential", credential);
          allCredentialNames.push({name: credential.name, uid: credential.uid});

          if (url && isCredentialMatchingUrl(url, credential.website, credential.name)) {
            suggestedCredentialNames.push({name: credential.name, uid: credential.uid});
          }
          else if (preferedUid && credential.uid === preferedUid) {
            suggestedCredentialNames.push({name: credential.name, uid: credential.uid});
          }
        } catch(e) {
          console.error("cannot decrypt credential with key " + key + ". Ignored.", e);
        }
      }
    }

    allCredentialNames.sort((a,b) => (a.name > b.name) ? 1 : ((b.name > a.name) ? -1 : 0));
    suggestedCredentialNames.sort((a,b) => (a.name > b.name) ? 1 : ((b.name > a.name) ? -1 : 0));

    //console.debug("credentials", allCredentialNames);
    //console.debug("matches", suggestedCredentialNames);
  

    sendResponse({matches: suggestedCredentialNames, credentials: allCredentialNames});
  }
  else {
    console.log("Local vault locked for this operation!");
    sendResponse({matches: [], credentials: []});
  }
}


async function linkToApp(sendResponse) {

  let clientKeyPair;
  const isLinking = await getTemporaryKey("is_linking", true);
  const linked = await getLocalValue("linked");
  const currentVaultId = await getLocalValue("linked_vault_id");

  if (isLinking) {
    clientKeyPair = await getKey("temp_client_keypair");
  }
  else {
    clientKeyPair = await getKey("client_keypair");
  }

  const clientPublicKey = clientKeyPair.publicKey;
  const clientPublicKeyAsJWK = await publicKeyToJWK(clientPublicKey);
  let request;
  if (linked && currentVaultId) {
    request = {
      action: "link_app",
      clientPubKey: clientPublicKeyAsJWK,
      vaultId: currentVaultId,
    };  
  }
  else {
    request = {
      action: "link_app",
      clientPubKey: clientPublicKeyAsJWK,
    };  
  }
  
  remoteCall(request, sendResponse, true, 1000 * 60 * 3); // 3 Minutes before timeout to give the app time to generate the keys
}


function openPasswordRequestDialog(command, tabId, website, credentialUid, user) {
  var width = 640;
  var height = 620;
  if (website) {
    width = 660;
    height = 730;
  } else if (command === "import_credentials_file") {
    width = 660;
    height = 700;
  }

  const requestData = JSON.stringify({ 
    command: command,
    tabId: tabId,
    website: website, 
    user: user,
    credentialUid: credentialUid,
  });
  const createData = {
    type: "panel",
    url: "popup/request_password.html?data=" + encodeURIComponent(requestData),
    width: width,
    height: height,
  };
  
  console.log("open request password dialog");

  chrome.windows.create(createData);
}

function openLinkWithQrCodeDialog(relink) {
  
  let createData = {
    type: "panel",
    url: "popup/app_link.html?data=" + encodeURIComponent(JSON.stringify({relink: relink})),
    width: 800,
    height: 910,
  };
  
  chrome.windows.create(createData);
}


async function unlinkApp() {

  console.log("do unlink");

  await clearSessionValues();
  await clearLocalValues();

  removeContextMenu();
  closeAllCredentialDialogs();

  await destroyAllKeys(); 
  console.log("do unlink done");

}

async function setupVaultPassword(password) {
  const clientKey = await getClientKey(true);
  if (clientKey) {

    try {
      const exportedClientKey = await aesKeyToArray(clientKey);


      const salt = createRandomValues(16);
      const iterations = DEFAULT_PBKDF2_ITERATIONS;
      await setLocalValue("local_v_salt", bytesToBase64(salt)); 
      await setLocalValue("local_v_iterations", iterations);
  
      const aesKey = await deriveKeyFromPassword(password, salt, iterations);

      const aesEncryptedClientKey = await encryptMessage(aesKey, bytesToBase64(exportedClientKey));
  
  
      const keyPair = await getKey("client_keypair");
      const appPublicKey = keyPair.publicKey;

      const rsaEncryptedClientKey = await encryptWithPublicKey(appPublicKey, new TextEncoder().encode(aesEncryptedClientKey));
  
      await setLocalValue("local_v_key", bytesToBase64(rsaEncryptedClientKey));
    }
    catch(e) {
      console.error("Cannot save password", e);
      throw e;
    }
  }
}

async function loadClientKeyFromStorage(password) {
  const saltValue = await getLocalValue("local_v_salt");
  const encryptedClientKey = await getLocalValue("local_v_key");
  const storedIterations = await getLocalValue("local_v_iterations");
  const iterations = (typeof storedIterations === "number" && storedIterations > 0)
    ? storedIterations
    : LEGACY_PBKDF2_ITERATIONS;
  
  if (saltValue && encryptedClientKey) {

    try {

      const salt = base64ToBytes(saltValue);
      const keyPair = await getKey("client_keypair");
      const aesEncryptedClientKey = await decryptWithPrivateKey(keyPair.privateKey, base64ToBytes(encryptedClientKey));
    
      const aesKey = await deriveKeyFromPassword(password, salt, iterations);
      const decryptedClientKey = await decryptMessage(aesKey, new TextDecoder().decode(aesEncryptedClientKey));


      if (decryptedClientKey) {
        await setTemporaryKey("clientKey", {
          clientKey: decryptedClientKey,
          timestamp: Date.now(),
        }, true);
        return true;
      }
      else {
        console.warn("Cannot decrypt local clientKey");
      }
    } catch(e) {
      console.error("cannot decrypt password", e);
    }
  }

  return false;
}


// duplicate of ui.js 
function updateExtensionIcon(unlocked) {
  if (unlocked) {
    chrome.action.setIcon({
      path: {
        24: "/icons/anotherpass-open-24.png",
        32: "/icons/anotherpass-open-32.png",
        48: "/icons/anotherpass-open-48.png",
        96: "/icons/anotherpass-open-96.png"
      },
    });
    chrome.action.setTitle({ title: "ANOTHERpass (" + chrome.i18n.getMessage("vaultUnlocked") + ")" });
  }
  else {
    chrome.action.setIcon({
      path: {
        24: "/icons/anotherpass-24.png",
        32: "/icons/anotherpass-32.png",
        48: "/icons/anotherpass-48.png",
        96: "/icons/anotherpass-96.png"
      },
    });
    chrome.action.setTitle({ title: "ANOTHERpass (" + chrome.i18n.getMessage("vaultLocked") + ")" });
  }
}

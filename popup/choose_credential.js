
document.getElementById("search_input").placeholder = chrome.i18n.getMessage("lblSearchCredentials");
document.getElementById("search_input").title = chrome.i18n.getMessage("tooltipSearchCredentials");
document.getElementById("subtitle").innerText = chrome.i18n.getMessage("lblLocalVault");
document.getElementById("fetch_credential").title = chrome.i18n.getMessage("tooltipFetchSingleCredential");
document.getElementById("recent_credential").title = chrome.i18n.getMessage("tooltipPasteRecentCredential");
document.getElementById("create_credential").title = chrome.i18n.getMessage("tooltipCreateNewCredential");


(async () => {
  const linked = await getLocalValue("linked");

  const searchInput = document.getElementById("search_input");


  if (!linked) {
    console.warn("Not linked, cannot continue.");
    return;
  }

  const callerTab = await chrome.runtime.sendMessage({ action: "get_caller_tab" });
  const targetTabId = callerTab && callerTab.tabId;
  const rawTabUrl = callerTab && callerTab.url;
  if (!targetTabId || !rawTabUrl || (!rawTabUrl.startsWith("http://") && !rawTabUrl.startsWith("https://"))) {
    console.warn("Untrusted or non-web caller tab, cannot continue.");
    return;
  }

  searchInput.addEventListener("input", (e) => updateCredentialList(e.target.value));


  document.onkeydown = function(evt) {
    console.debug("key", evt);
    evt = evt || window.event;
    if (evt.key === "Escape") {
      chrome.runtime.sendMessage({ action: "close_credential_dialog", tabId: targetTabId });
    }
  };

  const url = rawTabUrl.toLowerCase();

  document.addEventListener("click", async (e) => {

    if (e.target.id === "fetch_credential") {
      chrome.runtime.sendMessage({
        action: "start_password_request_flow",
        tabId: targetTabId,
        url: url
      });

      // force popup close
      chrome.runtime.sendMessage({ action: "close_credential_dialog", tabId: targetTabId });

    }

    if (e.target.id === "recent_credential") {

      getTemporaryKey("last_used_credential").then(async (credential) => {

        chrome.runtime.sendMessage({ 
          action: "paste_credential", 
          password: credential.password, 
          user: credential.user,
          name: credential.name,
          otp: credential.otp,
          tabId: targetTabId });

        // force popup close
        chrome.runtime.sendMessage({ action: "close_credential_dialog", tabId: targetTabId });
      });
      

    }


    if (e.target.id === "create_credential") {
      const response = await chrome.runtime.sendMessage({
        action: "get_username_from_field",
        tabId: targetTabId
      });
    
      console.debug("create credential prep response", response);
    
      const user = response.user

      chrome.runtime.sendMessage({
        action: "start_password_creation_flow",
        tabId: targetTabId,
        url: url,
        user: user
      });

      // force popup close
      chrome.runtime.sendMessage({ action: "close_credential_dialog", tabId: targetTabId });

    }

    if (e.target.id === "lock" || e.target.id === "lock_icon") {
      const isUnlocked = await isLocalVaultUnlocked();
      if (isUnlocked) {
        // lock local vault
        deleteTemporaryKey("clientKey");
        deleteTemporaryKey("last_used_credential");
        updateVaultUi();
        await chrome.runtime.sendMessage({
          action: "update_extension_icon"
        });
      }
      else {
        const encryptedClientKey = await getLocalValue("local_v_key");
        if (encryptedClientKey) {
          bsAskForPassword(
            chrome.i18n.getMessage("titleUnlockLocalVault"), 
            chrome.i18n.getMessage("messageUnlockLocalVault"))
            .then(async (data) => {
              if (data.doUnlock === true) {
                if (data.password) {
                  chrome.runtime.sendMessage({
                    password: data.password,
                    action: "unlock_with_password"
                  }).then(async (result) => {
                    console.debug("login result", result);

                    if (result.result === true) {
                      // refresh ui
                      const clientKey = await getClientKey();

                      if (!clientKey) {
                        console.debug("Local vault locked, nothing to display");
                        return;
                      }
                      else {
                        updateVaultUi(true);
                        const list = document.getElementById("credential_list");
                        await loadCredentials(url, list);
                      }
                    }
                    else {
                      bsAlert(
                        chrome.i18n.getMessage("titleError"), 
                        chrome.i18n.getMessage("errorMessageUnlockLocalVault"));

                    }
                  });
                }
                else {
                  //request clientKey from app
                  await chrome.runtime.sendMessage({
                    action: "start_client_key_request_flow",
                    tabId: targetTabId
                  });
                  const isUnlocked = await isLocalVaultUnlocked();
                  updateVaultUi(isUnlocked);
                }
                  
              }
            });
          }
          else {
            //request clientKey from app
            await chrome.runtime.sendMessage({
              action: "start_client_key_request_flow",
              tabId: targetTabId
            });
            const isUnlocked = await isLocalVaultUnlocked();
            updateVaultUi(isUnlocked);
          }
        
      }
    }
    else if (e.target.id === "clear_search" || e.target.id === "clear_search_icon") {
      searchInput.value = "";
      updateCredentialList("");
      searchInput.focus();
    }

  });

  const isUnlocked = await isLocalVaultUnlocked();

  updateVaultUi(isUnlocked);

  if (isUnlocked) {
    const list = document.getElementById("credential_list");
    await loadCredentials(url, list);
  }

})()

async function loadCredentials(url, list) {
  const response = await chrome.runtime.sendMessage({
    action: "list_local_credentials",
    url: url
  });

  console.debug("response", response);

  const credentials = response.credentials;
  const matches = response.matches;

  console.debug("credentials", credentials);
  console.debug("matches", matches);

  if (matches.length > 0) {
    renderSection(chrome.i18n.getMessage("lblSuggestedCredentialSection"), list);

    matches.forEach(credential => {
      renderCredential(credential, list);
    });

    renderLine(list);
  }

  if (credentials.length > 0) {
    renderSection(chrome.i18n.getMessage("lblAllCredentialSection"), list);
    credentials.forEach(credential => {
      renderCredential(credential, list);
    });
  }
  else {
    document.getElementById("vault_status").innerText = " - " + chrome.i18n.getMessage("lblNoLocalCredentials") + " - ";
  }

  
}

function updateVaultUi(unlocked) {
  if (unlocked) {
    document.getElementById("lock_icon").innerText = "lock_open";
    document.getElementById("lock").title = chrome.i18n.getMessage("titleLockLocalVault");
    document.getElementById("hint").classList.add("d-none");
    document.getElementById("search_group").classList.remove("d-none");
    document.getElementById("search_input").focus();

    document.getElementById("recent_credential").title = chrome.i18n.getMessage("tooltipPasteRecentCredential");

    getTemporaryKey("last_used_credential").then((value) => {
      if (value != null) {
        document.getElementById("recent_credential").classList.remove("d-none");
        if (value.name) {
          document.getElementById("recent_credential").title = chrome.i18n.getMessage("tooltipPasteRecentCredential") + ": " + value.name;
        }
      }
      else {
        document.getElementById("recent_credential").classList.add("d-none");
      }
    });

  }
  else {
    document.getElementById("lock_icon").innerText = "lock";
    document.getElementById("lock").title = chrome.i18n.getMessage("titleUnlockLocalVault");
    document.getElementById("hint").classList.remove("d-none");
    document.getElementById("hint").innerText = chrome.i18n.getMessage("messageLocalVaultIsLocked");
    const list = document.getElementById("credential_list");
    list.innerHTML = "";
    document.getElementById("search_group").classList.add("d-none");

    document.getElementById("recent_credential").classList.add("d-none");


  }
}


function renderCredential(credential, list) {
  const uuid = credential.uid;
  const displayName = credential.name ? String(credential.name).substring(0, 25) : "";

  const li = document.createElement("li");

  let searchable = (credential.name || "").trim().toLowerCase();
  if (credential.website) {
    searchable = searchable + " " + credential.website.trim().toLowerCase();
  }
  li.setAttribute("searchable", searchable);

  li.classList.add("no-bullets");

  const div = document.createElement("div");
  div.className = "nav-link my-1 mr-3";

  const button = document.createElement("button");
  button.id = "credential_button_" + uuid;
  button.className = "btn";
  button.textContent = displayName;
  button.addEventListener("click", () => {
    sendPasteCredentialMessage(credential.uid);
  });

  div.appendChild(button);
  li.appendChild(div);
  list.appendChild(li);
}


function renderSection(text, list) {

  const li = document.createElement("li");
  li.classList.add("no-bullets");
  const b = document.createElement("b");
  b.textContent = text || "";
  li.appendChild(b);
  list.appendChild(li);
  
}

function renderLine(list) {

  const li = document.createElement("li");
  li.classList.add("no-bullets");
  li.appendChild(document.createElement("hr"));
  list.appendChild(li);
  
}

function updateCredentialList(searchFor) {

  const searchString = searchFor.toLowerCase().trim();

  const list = document.getElementById("credential_list");
  const children = list.children;
  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    const searchable = child.getAttribute("searchable");
    if (searchable) {
      if (searchable.includes(searchString)) {
        child.classList.remove("d-none");
      }
      else {
        child.classList.add("d-none");
      }
    }
  }
}



function sendPasteCredentialMessage(uid) {

  chrome.runtime.sendMessage({ action: "forward_credential", uid: uid });
    
}

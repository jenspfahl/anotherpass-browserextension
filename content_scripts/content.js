

console.debug("app content inject");

let _dialog, _x, _y, _url, _activeInput, popupOpen;

const usernameFields = [];
const passwordFields = [];
const otpFields = [];


getTemporaryKey("linked").then(async (linked) => {
  console.debug("app linked: " + linked);

  if (linked) {

    const renderContentIcon = await getTemporaryKey("render_content_icon");
    const renderIcons = (renderContentIcon == undefined || renderContentIcon === true || renderContentIcon === "true");
    const opacityOfContentIcon = await getTemporaryKey("opacity_content_icon");
    const positionOfContentIcon = await getTemporaryKey("position_content_icon");

    console.debug("renderContentIcon", renderContentIcon);

    
    var obs = new MutationObserver(function (mutations, observer) {
      //console.debug("got mutations", mutations.length);
      for (var j = 0; j < mutations.length; j++) {
        const mutation = mutations[j];
        //console.debug("got mutation", mutation);

        for (var i = 0; i < mutation.addedNodes.length; i++) {
            const addedNode = mutation.addedNodes[i];
            //console.debug("got added node", addedNode);

            if (typeof addedNode.querySelectorAll !== "undefined") { 
              const inputs = addedNode.querySelectorAll("input");
              //console.debug("got password type", inputs);

              for (var l = 0; l < inputs.length; l++) {
                const input = inputs[l];

                console.debug("found password field");
                addButton(input, renderIcons, opacityOfContentIcon, positionOfContentIcon);
              }
            }

        }
      }


    });

    console.log("add observation listener");
    obs.observe(document.body, { childList: true, subtree: true, attributes: false, characterData: false });


    console.log("presearch credential fields");
    const inputs = document.querySelectorAll("input");
    console.log("found input count on research", inputs.length);

    for (var j = 0; j < inputs.length; j++) {
      const input = inputs[j];

      console.debug("found password field");
      addButton(input, renderIcons, opacityOfContentIcon, positionOfContentIcon);
    }

    // delayed search in case of missing loaded elements
    setTimeout(() => {
      console.log("search credential fields");
      const inputs = document.querySelectorAll("input");
      console.log("found input count", inputs.length);

      for (var j = 0; j < inputs.length; j++) {
        const input = inputs[j];

        console.debug("found password field");
        addButton(input, renderIcons, opacityOfContentIcon, positionOfContentIcon);

      }

    }, 2500);

    
  

    const response = await chrome.runtime.sendMessage({ action: "get_tab_id" });
    const currentTabId = response.tabId;


    if (chrome.runtime.onMessage.hasListener(eventHandler)) {
      console.debug("Already found a listener");
      chrome.runtime.onMessage.removeListener(eventHandler);
    }
    chrome.runtime.onMessage.addListener(eventHandler);


    function eventHandler(msg, sender, sendResponse) {

      console.debug("content msg received: action=" + msg.action + " currentTabId=" + currentTabId);

      if (msg.action === "paste_credential") {
        pasteCredential(msg.password, msg.user, msg.otp);
        _activeInput = null;
        closeCredentialDialog();
      }
      if (msg.action === "get_username_from_field") {

        let username;
        const candidates = scopeFieldsToActiveContext(usernameFields);
        for (var i = 0; i < candidates.length; i++) {
          const usernameValue = candidates[i].value;
          console.debug("check user " + usernameValue);

          if (usernameValue !== undefined && usernameValue !== null && usernameValue.trim().length > 0) {
            username = usernameValue;
            break;
          }
        }
        console.debug("found user " + username);

        sendResponse({user: username});
      }
      if (msg.action === "close_credential_dialog") {
        _activeInput = null;
        closeCredentialDialog();
      }
      if (msg.action === "refresh_credential_dialog") {
        if (_dialog) {
          closeCredentialDialog();
          console.debug("Reopen dialog at x:" + _x + ", y:" + _y + " with url:" + _url);
          showCredentialModal(_x, _y, _url);
        }
      }
      if (msg.action === "open_credential_dialog") {
        const input = document.activeElement;
        if (input && input.nodeName && input.nodeName.toLowerCase() === "input") {
          const rect = input.getBoundingClientRect();
          openPopup(rect.left, rect.bottom, input);
        }
      }
    }


    function setNativeValue(element, value) {
      const descriptor = Object.getOwnPropertyDescriptor(element, 'value');
      if (descriptor) {
        const valueSetter = descriptor.set;
        const prototype = Object.getPrototypeOf(element);
        const protoDescriptor = Object.getOwnPropertyDescriptor(prototype, 'value');
        let prototypeValueSetter;
        if (protoDescriptor) {
          prototypeValueSetter = protoDescriptor.set;
        }

        if (valueSetter && valueSetter !== prototypeValueSetter) {
          prototypeValueSetter.call(element, value);
        } else {
          valueSetter.call(element, value);
        }
      }
    }

    function isFieldFillable(field) {
      if (!field || !field.isConnected || field.disabled || field.readOnly) {
        return false;
      }
      const style = window.getComputedStyle(field);
      if (!style || style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") {
        return false;
      }
      let current = field;
      while (current && current.nodeType === Node.ELEMENT_NODE) {
        const currentStyle = window.getComputedStyle(current);
        if (currentStyle && parseFloat(currentStyle.opacity) === 0) {
          return false;
        }
        current = current.parentElement;
      }
      const rect = field.getBoundingClientRect();
      return field.getClientRects().length > 0 && rect.width >= 4 && rect.height >= 4;
    }

    function scopeFieldsToActiveContext(fields) {
      const fillable = fields.filter(isFieldFillable);
      if (_activeInput && _activeInput.isConnected) {
        if (_activeInput.form) {
          return fillable.filter(field => field.form === _activeInput.form);
        }
        return fillable.filter(field => !field.form);
      }
      return fillable;
    }

    function pasteCredential(password, user, otp) {

      scopeFieldsToActiveContext(passwordFields).forEach(field => {
        field.value = password;
        setNativeValue(field, password);
        field.dispatchEvent(new Event('input', { bubbles: true }));
      });

      if (user && user.trim().length > 0) {
        scopeFieldsToActiveContext(usernameFields).forEach(field => {
          field.value = user;
          setNativeValue(field, user);
          field.dispatchEvent(new Event('input', { bubbles: true }));
        });
      }

      if (otp && otp.trim().length > 0) {
        scopeFieldsToActiveContext(otpFields).forEach(field => {
          field.value = otp;
          setNativeValue(field, otp);
          field.dispatchEvent(new Event('input', { bubbles: true }));
        });
      }

    }

  }
  else {
    console.warn("Cannot inject due to not linked extension");
  }


});

const injectedButtonId = "___synthetic_ANOTHERpass_____";

function addButton(input, renderIcons, opacityOfContentIcon, positionOfContentIcon) {

  console.debug("input.type", input.type);
  console.debug("input.nodeName", input.nodeName);

  if (input.type == "password") {
    if (!passwordFields.includes(input)) {
      passwordFields.push(input);
      console.log("Add to password fields", input);
    }
  }
  else if (input.nodeName.toLowerCase() === "input"
    && (input.type.toLowerCase() === "text" || input.type.toLowerCase() === "email")
    && ((input.autocomplete && (input.autocomplete.toLowerCase().includes("username") || input.autocomplete.toLowerCase().includes("email")))
      || checkUsernameField(input.type)
      || checkUsernameField(input.id)
      || checkUsernameField(input.className)
      || checkUsernameField(input.name)
      || checkUsernameField(input.placeholder)
    )) {
    if (!usernameFields.includes(input)) {
      console.log("Add to username fields", input);
      usernameFields.push(input);
    }
  }
  else if (input.nodeName.toLowerCase() === "input"
    && (input.type.toLowerCase() === "text" || input.type.toLowerCase() === "email" || input.type.toLowerCase() === "tel" || input.type.toLowerCase() === "number")
    && ((input.autocomplete && input.autocomplete.toLowerCase() === "one-time-code")
      || checkOtpField(input.type)
      || checkOtpField(input.id)
      || checkOtpField(input.className)
      || checkOtpField(input.name)
      || checkOtpField(input.placeholder)
    )) {
    if (!otpFields.includes(input)) {
      console.log("Add to otp fields", input);
      otpFields.push(input);
    }
  }
  else {
    return;
  }

  if (!renderIcons) {
    return;
  }
  
  const target = input.parentNode;
  if (target && target.id !== injectedButtonId) {
    const div = document.createElement('div');
    div.id = injectedButtonId;
    div.style.position = "relative";
    const parentStyle = window.getComputedStyle(target);
    if (parentStyle.display.includes("flex") && parentStyle.flexDirection.startsWith("row")) {
      div.style.flex = "1 1 auto";
      div.style.minWidth = "0";
    }

    const button = document.createElement('button');
    button.type = "button";
    button.title = "ANOTHERpass";
    button.classList.add("requestCredentialButton");

    const inputHeight = input.clientHeight + 2;
    let iconUrl;
    if (inputHeight <= 24) {
      iconUrl = chrome.runtime.getURL("icons/anotherpass-24.png");
    }
    else if (inputHeight <= 32) {
      iconUrl = chrome.runtime.getURL("icons/anotherpass-32.png");
    }
    else {
      iconUrl = chrome.runtime.getURL("icons/anotherpass-48.png");
    }
    button.style.width = inputHeight + "px";
    button.style.minWidth = inputHeight + "px";
    button.style.height = inputHeight + "px";
    button.style.minHeight = inputHeight + "px";
    button.style.border = input.border;
    button.style.opacity = opacityOfContentIcon + "%";
    button.style.backgroundImage = "url(" + iconUrl + ")";
    button.style.top = "0px";

    if (positionOfContentIcon === 'right') {
      button.style.right = "0px";
    } else {
      button.style.left = "0px";
    }
   

    target.insertBefore(div, input);

    div.append(button, input);


    button.addEventListener("click", (e) => openPopup(e.clientX, e.clientY, input), false);
  }
  
}



const NON_USERNAME_FIELD_PATTERN = /(^|[^a-z0-9])(comment|feedback|search|query|filter|author)([^a-z0-9]|$)/;
const USERNAME_FIELD_PATTERN = /(^|[^a-z0-9])(login|e?-?mail|emailaddress|user(name|id|login)?|account(name|id)?)([^a-z0-9]|$)/;

const NON_OTP_CODE_PATTERN = /(^|[^a-z0-9])(postal|zip|country|area|coupon|promo|discount|referral|invite|gift|voucher|currency|language|product|order|tracking|bar|qr|color|hex|error|status|course|source)([^a-z0-9]|$)/;
const OTP_FIELD_PATTERN = /(^|[^a-z0-9])(otp|totp|hotp|2fa|mfa|onetime|one-time|one_time|passcode|pincode|code)([^a-z0-9]|$)/;

function normalizeFieldAttribute(field) {
  return field.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
}

function checkUsernameField(field) {
  if (!field || typeof field !== "string") {
    return false;
  }
  const string = normalizeFieldAttribute(field);
  console.debug("check user field", string);
  if (NON_USERNAME_FIELD_PATTERN.test(string)) {
    return false;
  }
  return USERNAME_FIELD_PATTERN.test(string);
}

function checkOtpField(field) {
  if (!field || typeof field !== "string") {
    return false;
  }
  const string = normalizeFieldAttribute(field);
  console.debug("check otp field", string);
  if (NON_OTP_CODE_PATTERN.test(string)) {
    return false;
  }
  return OTP_FIELD_PATTERN.test(string) || string.includes("onetime") || string.includes("otp");
}



function closeCredentialDialog() {
  popupOpen = false;
  if (_dialog) {
    if (_dialog.open) {
      _dialog.close();
    }
    _dialog.remove();
    _dialog = null;
  }
}


const showCredentialModal = (x, y, url) => {

  getTemporaryKey("linked").then((linked) => {
    if (linked) {
      console.log("modal");

      closeCredentialDialog();
      _x = x;
      _y = y;
      _url = url;
      const modal = document.createElement("dialog");
    
      modal.setAttribute("style", `overflow: hidden; padding: 0px; margin: 0px; height: 450px; width: 330px; max-width: none; max-height: none; border: 0.5px solid black; top: ${y}px; left: ${x}px; right: auto; bottom: auto; border-radius: 10px; background-color: white; position: fixed; box-shadow: 0px 12px 48px rgba(29, 5, 64, 0.32);`);
      modal.innerHTML = `
      <iframe id="popup-content" class="credential_popup"></iframe>
      <div class="close_button_position">
        <button class="close_button_style">
         X
        </button>
      </div>`;
      document.body.appendChild(modal);
      _dialog = modal;
    
    
      modal.showModal();
      const iframe = modal.querySelector("#popup-content");
      console.log("iframe", iframe);
    
      iframe.frameBorder = 0;
      modal.querySelector(".close_button_style").addEventListener("click", () => {
        _activeInput = null;
        closeCredentialDialog();
      });
      modal.addEventListener("cancel", () => {
        _activeInput = null;
        closeCredentialDialog();
      });
    
    
      iframe.src = chrome.runtime.getURL("popup/choose_credential.html");
    
    }
    else {
      alert("Please reload the page!");
    }
  }
  );

  

}

async function openPopup(posX, posY, input) {
  popupOpen = true;
  _activeInput = input;
  input.focus();

  const w = window.innerWidth;
  const h = window.innerHeight;
  let x = posX;
  let y = posY;


  if (x > w - 330) {
    x = Math.max(0, w - 330);
  }
  if (y > h - 450) {
    console.log("adjust y:", y);

    y = h - 450;
    if (y < 0)
      y = 0;
  }
  console.log("x:", x);
  console.log("y:", y);


  console.log("window w:" + w + ", h:" + h);
  showCredentialModal(x, y, window.location.href);

}


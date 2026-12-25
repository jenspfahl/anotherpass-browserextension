# Intro

## Disclaimer

This extension is final. The security and communication layer is stable, and the UI is complete. Minor UI bugs or rendering issues may still occur. If you encounter any problems, please report an issue.

## Purpose

This is a browser extension to communicate with the [ANOTHERpass Android app](https://anotherpass.jepfa.de) from a browser on a different device in the same local network to access the stored credentials in the app and use them in the browser.

The browser extension (called "the extension") can be connected to an [ANOTHERpass app](https://github.com/jenspfahl/ANOTHERpass) (V2 or newer, called "the app"; download the latest version [here](https://anotherpass.jepfa.de/download)) running on a device that is reachable from the browser.

To achieve this:

- the device running the app is connected to the same local network as the device running the browser
- the app acts as the server, and the extension acts as the client
- HTTP is used to allow the extension to access the app (HTTPS requires a valid server certificate signed by a CA, which is not currently available)
- to easily locate the app on the network, the app's device can use a device name as its hostname (if you administer the local network), or its IP address can be used by the extension. A so-called handle is a shortened IP address in Base22 format to avoid fiddling around with changing IP addresses.
- a port can be configured on both ends (default: 8787)

More information about the extension can be found [here](https://anotherpass.jepfa.de/extension).

# Installing

This extension is published on AMO (addons.mozilla.org):

<a href="https://addons.mozilla.org/en-US/firefox/addon/anotherpass-browser-extension/" target="_blank"><img src="icons/get-addon-on-moz.png"/></a>

and on the Chrome Web Store as well:

<a href="https://chromewebstore.google.com/detail/anotherpass-browser-exten/hifppbgnnojjdccmikbapfofbloabefb" target="_blank"><img src="icons/get-addon-on-chrome.png"/></a>

To install this extension from the current codebase, download this repository and use `about:debugging#/runtime/this-firefox` to temporarily load this extension in Firefox by selecting `manifest.json`. A similar approach works for Chrome.

# Use Cases (outline)

The use cases are implemented by utilizing the [ANOTHERpass Credential Server API](https://github.com/jenspfahl/ANOTHERpass/blob/master/SERVER-API-SPEC.md).

## Link Extension with the App

To achieve maximum security, the extension and the app must be linked before use. That basically means both parties exchange certain keys to ensure secure communication.

Using HTTPS is not practical because the server (the app) cannot provide a TLS certificate signed by a common CA. One workaround would be to include the certificate in the extension (if accepted by browsers). Either way, we do not want to rely solely on TLS and want to be able to use plain HTTP with our own encryption layer as well. This is achieved by exchanging certain keys beforehand through a secure offline channel in a so-called "linking" step. This is feasible because the user should have physical access to both the app (the server) and the extension in a browser (the client) at the same time and place.

1. The user installs the extension in the browser
2. The user clicks the extension's action button and selects "Link with ANOTHERpass app"
3. A dialog opens displaying a unique identifier and a generated QR code
4. The user opens the app on the mobile device and starts the server
5. The user taps "Link new device", and a new screen is shown
6. The app asks:
   1. for a human-readable name for the new link (e.g. "My laptop")
   2. to scan the QR code presented by the browser extension
7. Once scanned, the app displays the same unique identifier as the extension
8. The user enters the IP, hostname, or handle displayed in the app into the corresponding field in the extension and clicks the "Next" button
9. The app and the extension begin processing. When done, both show a linking confirmation with a fingerprint, which should match
10. Once the user confirms that both fingerprints match, the linking process is complete

## Request a password for a website

1. The user browses a website that contains a username or password field (or both), and the extension marks this field with an "ANOTHERpass" button
2. The user clicks this button
3. The extension shows a dialog that:
   - says "Open the app and accept this request"
   - contains the configured IP address / hostname / handle (see the "Link Extension with the App" flow above)
   - also contains a shortened fingerprint
   - shows a timer counting down from 60s (the request will be aborted once the timer expires)
4. The extension polls the configured host and port every few seconds
5. The user opens the app and unlocks the vault
6. The user turns on the server (if not started automatically when unlocking the vault) by tapping the server switch at the top of the credential list
   - when turned on, the IP address / hostname is displayed and the server switch turns red to indicate that the server is listening
7. The app receives the next polling request from the extension
8. A prompt is shown in the app to confirm the incoming request
   - the prompt contains the linked client name and the requested website, e.g. "'Home-PC' wants to know credentials for github.com. Accept / Deny"
   - the prompt also contains a short fingerprint for verification
9. The extension keeps polling until the user accepts, denies, or cancels the request
10. The user verifies that the short fingerprints match and accepts or denies the incoming request
11. The app performs a UI search using the website as the search query (just like it does when autofilling a browser password field)
12. The user either taps an existing credential or creates a new one (similar to the Autofill flow)
13. As a result, the app replies to the next incoming poll with the selected credential
14. The extension stops polling, decrypts the username and password, and uses them for autofilling

## Unlink an app

To delete a linked app in the extension:

1. The user clicks the extension's action button and selects "Unlink from the app"
2. A confirmation dialog is shown.
3. Once confirmed, the extension deletes:
   - the IP/host details
   - all exchanged secret keys

## Unlink in the app

To delete a linked extension in the app:

1. Go to "Manage linked devices"
2. Select the link by its name and tap the trash icon
   - The app deletes:
     - the stored Web Identifier
     - all exchanged secret keys

# Security mechanisms

## Common communication between extension and app

Each communication is secured by two layers of encryption:

1. AES encryption of the payload (request and response body) with a changing 128/256-bit **Transport Key** (`TK`)
   * `TK` is derived from:
     * a shared and on each side persisted 128/256-bit **Base Key** (`BK`)
     * a randomly generated 128/256-bit **One-Time Key** (`OTK`)
     * `TK` is derived/generated for each communication direction:
       * request (extension to app): **Request Transport Key** --> `TKrq = SHA256(BK + OTKrq)`
       * response (app to extension): **Response Transport Key** --> `TKrs = SHA256(BK + OTKrs + TKrq)`
2. RSA encryption of the **One-Time Keys** (`OTKn`)
   * since the `BK` is shared and known by each side, only the `OTK` must be sent to the peer:
     * `OTKrq` is encrypted with the **Public Key of the app** (`PKapp`)
     * `OTKrs` is encrypted with the **Public Key of the extension** (`PKext`)

## Linking phase

Before common communication can happen, some information must be exchanged between the extension and the app:

* **Public Keys** (`PKn`) must be exchanged
* **Base Key** (`BK`) must be exchanged
* Both `PKn` and `BK` are securely stored on each side.

Exchange happens through these steps:

1. The extension generates:
   * a temporary AES-128-bit **Session Key** (`SK`) designated to secure the linking phase
   * the **extension-side RSA key pair** (4096-bit, `PKext` and `PrivKext`; the latter never leaves the extension)
   * the fingerprint of `PKext` (`F`)
2. The extension sends `SK` and `F` through a secure offline channel (QR code scan) to the app
3. The user initiates an HTTP request to the app by providing the app's IP or domain name. The extension submits the following content encrypted with `SK`:
   * the **Extension's Public Key** `PKext`
4. The app imports `PKext` and:
   * verifies `PKext` with `F` to mitigate MITM key substitution (fails if not valid)
   * stores `PKext` for future communication
5. The app generates:
   * the **app-side RSA key pair** (`PKapp` and `PrivKapp`; the latter never leaves the app)
   * the shared **Base Key** (`BK`) and stores it for future communication (either 128- or 256-bit, depending on the app's device)
   * a **One-Time Key** (`OTKrs`)
   * a **Transport Key** derived from the previously scanned **Session Key**, since `BK` is not yet known by the extension --> `TKrs = SHA256(SK + OTKrs)`
6. Now the app responds to the extension as described in "Common communication", but with a different **Transport Key**:
   * using `PKext` to encrypt `OTKrs` (common behavior)
   * using derived `TKrs` to encrypt the payload (common behavior)
   * the payload contains:
     * `PKapp`
     * `BK`
7. The extension decrypts `OTKrs` with its `PrivKext` and derives `TKrs` using `SK` (instead of `BK` in the common flow)
8. The extension stores the received `PKapp` and `BK` in the browser for later use

## Security considerations

The two layers of encryption described above ensure resilience against at least the following scenarios:

### Man-in-the-Middle attacks

The communication between app and extension usually happens in a local network, but there is still a risk of malicious actors in the same network. For instance, an attacker could have gained access to the local network and be able to sniff any network communication.

Mitigations:

* Each communication is encrypted as described above.
* The `PKext` used to encrypt the `OTKrs` is confirmed using a QR code and a fingerprint `F`. Therefore, all data encrypted with `PKext` can only be decrypted by the extension, not by any man-in-the-middle.
* For each link request and each credential request, a shortened fingerprint is prompted to the user on both ends to confirm uniqueness. This ensures that `PKapp` is indeed the public key of the app, and not from a man-in-the-middle.

### Offline observers

This refers to an attacker who is able to capture the QR code during the linking phase, either through physical presence or by obtaining a screenshot of the QR code.

Mitigations:

* Even if an attacker captures `SK`, they will not be able to read `BK`, since it is encrypted with a `TKrs` derived and encrypted using `PKext`.

### Leak of stored extension secret keys

In case an attacker is able to obtain all stored secret keys from the extension (`BK`, `PrivKext`), e.g. through malware on the computer or a malicious admin decoding the local browser storage, all previous and future communication from the app back to the extension could be revealed.

Mitigations:

* To protect the reply communication from the app back to the extension (which might contain fetched credentials), the app response is additionally encrypted with `TKrq`, which only lives in memory on the extension side and is never stored on any device.
* Proposal: The extension stores all secret keys encrypted. This could be achieved by the user themselves (encrypting their storage), by introducing another user password required to use the extension, or by using the user's keychain.

### Post-Quantum consideration

Suppose RSA is broken by quantum computing. If so, all encrypted data—even old recorded data—protected by the involved RSA keys would be revealed.

Mitigations:

* `BK` is also required to decrypt the Transport Keys (`TKn`).
* `BK` is shared during the linking phase through a confirmed and secure channel (encrypted with `SK`, which only lived for a short time in memory). As long as `SK` was not leaked, `BK` remains safe for decrypting `TKn`.

### Conclusion

As long as only one aspect is ever leaked, at least the critical communication back to the extension—which contains the passwords—can still be considered secure. This also applies to recorded communications.

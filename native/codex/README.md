# Muty local AI connector

Standalone Go connector for registered Muty web applications. It discovers compatible installed terminals and invokes their noninteractive content-generation protocols. It does not bundle Node.js or any AI terminal. Each terminal must already be installed and signed in; requests use that terminal's configured default model and account. Vendor subscriptions, service availability and terminal platform support still apply.

The connector can also find the Codex executable bundled with supported macOS and Windows desktop installs. The web setup screen offers official installation instructions when no compatible executable is found. After the browser has paired, it can check Codex sign-in status and start the vendor login flow. Terminal names are discovered before pairing, while account status stays behind the existing authorization.

| Terminal | Invocation | Web research | Native image generation |
| --- | --- | --- | --- |
| Codex | `codex exec` | Live web search | Built-in Codex image tool |
| Claude Code | `claude --print` | WebSearch / WebFetch | No |
| Gemini CLI | `gemini --prompt` | Google search / web fetch | No |
| Cursor Agent | `cursor-agent --print --mode ask` | Agent web tools | No |
| OpenCode | `opencode run --format json` | Websearch / webfetch | No |
| Qwen Code | `qwen --prompt` | Web search / fetch | No |
| GitHub Copilot CLI | `copilot` with piped stdin | Web search / fetch | No |
| Pi | `pi --print` | No | No |
| WorkBuddy Code | `codebuddy --print` | No | No |
| DeepSeek Harness | `dsh headless` | No | No |
| Droid | `droid exec` | WebSearch / FetchUrl | No |

The capabilities above are connector adapters; individual accounts may restrict their tools. The model decides when research is useful. The web editor may use a separately connected image-capable provider for artwork. Image input currently uses the existing Codex attachment path. Older or incompatible CLI versions may need updating. Cursor's platform availability follows Cursor Agent; this connector does not install WSL or translate Windows calls into WSL.

Install the signed .pkg on macOS 13 or newer, or the current-user Windows setup .exe. Quit any older portable connector before switching. The connector runs in the menu bar or notification area. Choose **Open Muty Design** to open the home page. The connector checks quietly after launch and daily. Choose **Check for Updates** (or **Update Available**) to view the version and confirm downloading and opening the installer. **Start Muty Connector when I sign in** is selected by default on a fresh installation. Use **Login Startup Settings** in the Connector menu to open the operating system’s startup settings and change your choice. Upgrades retain the current setting. Quit from the menu to stop the current session. Remove the Mac app from Applications or use Installed Apps on Windows to uninstall. Select **Local AI terminals**, connect and approve once in the local browser window. The browser receives an origin-bound token, saved independently of API keys. Later sessions reconnect automatically while the connector is running. Disconnecting in model settings revokes that browser's token. Requests must come from a registered HTTPS origin and target the exact loopback host. Tokens are saved in the user's OS config directory with restricted file permissions. Do not expose the listener to the network.

The adapter architecture is independently implemented. No Multica implementation code is incorporated.

## Add a website on this computer

In Connector 1.0.6 and later, choose **Settings…** from the tray or menu bar. Add a product name and an HTTPS domain. Connect and approve from the website itself. **Disconnect** revokes its saved connections on this computer. **Remove** also deletes the manually added website. The default Muty Design domains remain available for new approvals. Use **Website to open from the menu** to choose the tray shortcut. Removing the selected site restores the Muty Design shortcut.

## Register a SaaS application

Add an entry such as `{"name":"Notes Studio","domains":["notes.example.com"]}` to `config/connector-apps.json` and deploy the web project. Connector 1.0.5 and later read the published catalog from the Muty release directory. Allow up to five minutes for cached registrations to refresh. Use a dedicated HTTPS domain or subdomain for each independently authorized product. Each listed domain is an exact browser origin with its own consent. Keep the two original Muty Design origins for existing installations.

From a user click, open the loopback connector’s `/authorize` page with `origin=location.origin` and a fresh random 64-character hex `state`. Check the popup source, loopback origin, response type `muty-connector-authorized` and matching state before saving the token for this origin. Use the browser integration in `cloud/browser-models.js` as a reference. The consent page takes its display name from the catalog.

Send authenticated POST requests to `http://127.0.0.1:49321` with `Authorization: Bearer <token>`. Use `/connect` to discover terminals and capabilities, `/generate` or `/search` with `{"terminal":"codex","prompt":"…","images":[]}` for text, and `/image` with `{"prompt":"…"}` for Codex artwork. On disconnect, POST to `/disconnect` and clear the local token. Other origins and browser pairings retain their own access.

## Terminal networking

Regular Codex generation and web research prefer HTTPS. Clients can request the CLI default with `"transport":"auto"` on `/generate` or `/search`. An explicit OPENAI_BASE_URL is preserved. Other terminal adapters retain their native transport.

The connector inherits existing proxy environment variables. When a scheme is missing and macOS or Windows has an active proxy policy, the child receives a temporary, authenticated loopback proxy for that scheme. System exceptions and automatic proxy configuration are evaluated for each destination. HTTP requests expose the full URL to the system resolver. The OS determines what it exposes to a PAC script. HTTPS tunnels expose only the destination host and port. Localhost stays local. The proxy closes when the task ends. Terminals must support HTTP proxy environment variables to use this fallback.

## Development checks

```sh
cd native/codex
go test -race ./...
# Optional, consumes the developer's installed terminals/accounts:
MUTY_TERMINAL_LIVE=1 go test -run TestInstalledTerminals -v -timeout 7m
```

From the repository root, `node --test test/local-codex-smoke.mjs` builds a connector and eleven protocol fixtures, then checks consent, origin binding, routing, persistence and revocation. Set `MUTY_GO_BINARY` when Go is not on PATH. Set `MUTY_CONNECTOR_TEST_PORT` to use an isolated port without replacing a running connector. `node --test test/browser-local-connector.test.js` checks the browser approval callback, terminal selection, reload and disconnect. For the actual Go authorization page in Chrome, run `MUTY_CONNECTOR_BROWSER_TEST=1 node --test test/local-codex-smoke.mjs`. This covers a real form POST with the connector’s headers and CSP, popup callback, localized appearance and styled errors. `MUTY_CONNECTOR_SCREENSHOT_DIR` optionally saves visual snapshots. The CI browser job runs the same path in Chromium. The GitHub workflow runs native protocol checks on macOS and Windows.

Build a desktop release on macOS with Xcode command-line tools, Go and NSIS installed. Set `MUTY_APP_SIGN` and `MUTY_PKG_SIGN` to the Developer ID Application and Installer identities. From the repository root, run `scripts/package-connector.sh "$PWD/connector-release"`. Set the release version in `native/codex/VERSION` before packaging. After notarizing and stapling the macOS installers and completing any Windows signing, run `node scripts/record-connector-release.mjs connector-release` to record the checksums of the final files. Publish the manifest and all four installers in the same deploy. The web build verifies their checksums before publishing.

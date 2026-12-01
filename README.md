# TabDump

> 🥟 Dump all your tabs that you'll never read again

## Features

- One-click save and close all tabs in the current window
- Automatic grouping by time or keywords
- Click a link to reopen that tab (it leaves the list); Ctrl/⌘-click opens a copy and keeps it
- Restore entire groups with one click
- Optional "Keep tabs alive": dumped tabs wait in a minimized window and come back without reloading
- Export/Import backups

## Installation

### Chrome Web Store

<https://chromewebstore.google.com/detail/ojkcnaiakclmkagelihjlcalnndicplk>

### Firefox Add-ons

<https://addons.mozilla.org/addon/tabdump/>

### Manual Installation

#### Chrome

1. Download the latest release
2. Open `chrome://extensions/`
3. Enable "Developer mode"
4. Click "Load unpacked"
5. Select the extracted folder

#### Firefox

1. Download the latest Firefox release
2. Open `about:debugging#/runtime/this-firefox`
3. Click "Load Temporary Add-on"
4. Select the `manifest.json` file

## Development

```bash
pnpm install

# Development mode
pnpm dev              # Chrome
pnpm dev:firefox      # Firefox

# Build for production
pnpm build            # Chrome
pnpm build:firefox    # Firefox

# Package for store
pnpm zip              # Chrome Web Store
pnpm zip:firefox      # Firefox AMO (includes source code)
```

## Releasing to the stores

Publishing a stable GitHub release automatically builds and submits the tagged version to both stores. The tag must match `package.json`, for example `v0.1.1` for version `0.1.1`. The Firefox submission includes its source ZIP. If one store job fails, rerun the failed job in GitHub Actions.

Set these [repository secrets in GitHub Actions](https://github.com/EastSun5566/tab-dump/settings/secrets/actions) before the first automated submission:

- **Chrome Web Store.** Enable the Chrome Web Store API in a Google Cloud project and create a service account in that project. Under **Account** in the Chrome Web Store Developer Dashboard, add the service account email to the publisher. Create a JSON key for that service account in Google Cloud. Set `CHROME_SERVICE_ACCOUNT_CLIENT_EMAIL` to `client_email` and `CHROME_SERVICE_ACCOUNT_PRIVATE_KEY` to `private_key` from the JSON. Use the full PEM key with actual line breaks. [Chrome setup guide](https://developer.chrome.com/docs/webstore/service-accounts)
- **Firefox Add-ons.** Sign in to [AMO API credentials](https://addons.mozilla.org/developers/addon/api/key/) with an account that can update TabDump. Set `FIREFOX_JWT_ISSUER` to the JWT issuer and `FIREFOX_JWT_SECRET` to the JWT secret shown there.

Run the Release workflow manually from the default branch to verify both sets of credentials without uploading packages.

To reproduce the Firefox submission from its source ZIP, extract it, use Node.js 22 or later and pnpm 10, then run `pnpm install --frozen-lockfile` followed by `pnpm zip:firefox`. The extension ZIP will be in `.output/`.

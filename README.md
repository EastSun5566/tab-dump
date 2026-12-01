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

# TabDump

> 🥟 Dump all your tabs that you'll never read again

[![Chrome Web Store version][chrome-badge]][chrome-store]
[![Firefox Add-ons version][firefox-badge]][firefox-store]
[![Latest GitHub release][release-badge]][releases]

## Features

- One-click save and close all tabs in the current window
- Automatic grouping by time or keywords
- Click a link to reopen that tab (it leaves the list); Ctrl/⌘-click opens a copy and keeps it
- Restore entire groups with one click
- Optional "Keep tabs alive": dumped tabs wait in a minimized window and come back without reloading
- Export/Import backups

## Screenshots

![Timeline view showing two saved sessions and their Restore All controls](docs/screenshots/timeline.png)

![Grouped view showing the same saved tabs organized by topic](docs/screenshots/grouped.png)

## Install

Install from the [Chrome Web Store][chrome-store] or [Firefox Add-ons][firefox-store].

To try a build from [GitHub Releases][releases], download the ZIP for your browser.

- **Chrome.** Unzip the file, open `chrome://extensions/`, enable Developer mode, then choose **Load unpacked** and select the folder.
- **Firefox.** Open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on**, then select the ZIP. Firefox removes it when you restart the browser.

## Development

Use Node.js 22 or later and pnpm 10.

```bash
pnpm install --frozen-lockfile

# Development mode
pnpm dev              # Chrome
pnpm dev:firefox      # Firefox

# Build for production
pnpm build            # Chrome
pnpm build:firefox    # Firefox

# Create ZIPs in .output/
pnpm zip              # Chrome
pnpm zip:firefox      # Firefox and source archive
```

[chrome-badge]: https://img.shields.io/chrome-web-store/v/ojkcnaiakclmkagelihjlcalnndicplk?label=Chrome%20Web%20Store&logo=googlechrome
[firefox-badge]: https://img.shields.io/amo/v/tabdump?label=Firefox%20Add-ons&logo=firefoxbrowser
[release-badge]: https://img.shields.io/github/v/release/EastSun5566/tab-dump?label=GitHub%20Release&logo=github
[chrome-store]: https://chromewebstore.google.com/detail/ojkcnaiakclmkagelihjlcalnndicplk
[firefox-store]: https://addons.mozilla.org/addon/tabdump/
[releases]: https://github.com/EastSun5566/tab-dump/releases/latest

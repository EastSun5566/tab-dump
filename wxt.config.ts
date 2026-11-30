import { defineConfig } from "wxt";

export default defineConfig({
  // `version` comes from package.json
  manifest: ({ browser }) => ({
    name: "TabDump",
    description: "Dump all your tabs that you'll never read again",
    // Shown on the browser's extension page and used for the manager footer links
    homepage_url: "https://github.com/EastSun5566/tab-dump",
    permissions: [
      "tabs",
      "storage",
      "unlimitedStorage",
      // Chromium only: favicons from the browser's local cache (`/_favicon/`)
      ...(browser === "firefox" || browser === "safari" ? [] : ["favicon"]),
    ],
    icons: {
      16: "/icons/icon16.png",
      48: "/icons/icon48.png",
      128: "/icons/icon128.png",
    },
    action: {
      default_title: "Dump all your tabs that you'll never read again",
      default_icon: {
        16: "/icons/icon16.png",
        48: "/icons/icon48.png",
      },
    },
    browser_specific_settings: {
      gecko: {
        id: "tabdump@eastsun.me",
        strict_min_version: "109.0",
        data_collection_permissions: {
          required: ["none"],
        },
      },
    },
  }),
});

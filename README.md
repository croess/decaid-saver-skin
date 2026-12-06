# Streamline + Saver

A Decaid skin for Decent Espresso machines: the official [Streamline.js](https://github.com/decentespresso/streamline-js) skin, unchanged except for **one loader line** (plus its own id and version in the manifest and in `src/version.js`, so the skin's update prompt follows this skin, not the original). That line loads the screensaver dashboard served by the Decaid plugin `saver.reaplugin`. The dashboard shows shot statistics while the machine sleeps.

## What is changed

Only two things change compared with the upstream release zip:

1. `index.html` gets one `<script id="streamline-saver-loader">` before `</head>`. It waits until the skin has created its screensaver element, then loads `http://<this host>:8080/api/v1/plugins/saver.reaplugin/saver.js`. If the plugin is not installed, that request fails and the normal screensaver stays.
2. The skin manifest gets its own id `streamline-saver`, the name "Streamline + Saver" and the version `<upstream>-saver.1`. Decaid therefore installs it next to the bundled original and leaves the original alone.

Every other file is Decent Espresso's release, byte for byte.

## How releases are made

A GitHub Action checks the latest Streamline.js release every 6 hours. If this repo has no matching release yet, the Action:

1. downloads the upstream zip;
2. applies `scripts/patch.ts`;
3. verifies the result: exactly one loader line, the new id, the same file count, and a readable zip;
4. publishes the result as `<upstream tag>-saver.1` with the asset `streamline-saver.zip`.

If a check fails, no release is made. Test it locally with:

```
bun test scripts/
bun scripts/patch.ts streamline.js-v0.2.37.zip streamline-saver.zip
```

## Install

You need the plugin `saver.reaplugin` installed in Decaid.

1. In Decaid open **Launcher → Skins**, then the cogwheel menu.
2. Choose **Install skin → GitHub Release**.
3. Enter `croess/decaid-saver-skin` as the repository and `streamline-saver.zip` as the asset.
4. Select "Streamline + Saver" as the skin.

Decaid records the source and fetches new releases on its own update check.

## Switch back

Select **Streamline.js** again under **Launcher → Skins**. The original was never touched.

Settings that the skin mirrors to Decaid carry over, for example theme, zoom, screensaver options and presets. The following live only in the browser origin, which changes with the skin's port, and must be set again:

- uploaded screensaver images;
- unsaved note drafts.

## License

GPL-3.0-or-later. Streamline.js is Copyright (C) 2025-2026 Decent Espresso; see [LICENSE](LICENSE). This repository only adds the loader line, the id/version change and the build scripts.

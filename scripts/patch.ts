// Patches an upstream Streamline.js release zip into "Streamline + Saver".
//
// Three changes, nothing else:
//   1. index.html gets ONE loader line before </head>. It waits for the skin's screensaver
//      element and then loads saver.js from the saver.reaplugin Decaid plugin on the same host.
//   2. The manifest gets its own id, name and version, so Decaid installs it next to the
//      bundled original instead of replacing it.
//   3. src/version.js carries the same id and version. The skin compares its running version
//      with the on-disk version of SKIN_ID; left at 'streamline.js' it would offer "tap to
//      reload" whenever Decaid updated the original before our release caught up.
//
// Every check that fails throws, and the workflow then publishes nothing: the only failure
// mode is "no new release". Uses the system zip/unzip (present on macOS and GitHub runners).
//
// Usage: bun scripts/patch.ts <upstream.zip> <out.zip> [suffix]   (suffix defaults to "saver.1")
import { $ } from "bun";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const SKIN_ID = "streamline-saver";
export const SKIN_NAME = "Streamline + Saver";
export const MARKER = "streamline-saver-loader";

// The loader. Plain ES5, no dependencies. It polls for #screensaver (the skin creates it after
// load) for up to 60 s, then adds the plugin's script once. If the plugin is missing the script
// 404s and the normal screensaver stays: nothing else depends on it.
export const LOADER =
  `<script id="${MARKER}">(function(){var n=0,t=setInterval(function(){` +
  `if(document.getElementById('screensaver')||++n>120){clearInterval(t);if(n>120)return;` +
  `var s=document.createElement('script');s.async=true;` +
  `s.src='http://'+location.hostname+':8080/api/v1/plugins/saver.reaplugin/saver.js';` +
  `document.head.appendChild(s);}},500);})();</script>`;

const MANIFESTS = ["skin-manifest.json", "manifest.json"];

/** Pure: patch the entry HTML. Throws unless there is exactly one </head> and no loader yet. */
export function patchHtml(html: string): string {
  if (html.includes(MARKER)) throw new Error("index.html already contains the loader");
  const count = html.split("</head>").length - 1;
  if (count !== 1) throw new Error(`index.html has ${count} </head> anchors, expected exactly 1`);
  return html.replace("</head>", `${LOADER}\n</head>`);
}

/** Pure: point the skin's own id and version at the derived skin. Exactly one of each. */
export function patchVersionJs(js: string, version: string): string {
  const id = /export const SKIN_ID = '[^']*';/g;
  const ver = /export const APP_VERSION = '[^']*';/g;
  const ids = js.match(id)?.length ?? 0;
  const vers = js.match(ver)?.length ?? 0;
  if (ids !== 1 || vers !== 1) throw new Error(`version.js: ${ids} SKIN_ID and ${vers} APP_VERSION lines, expected 1 each`);
  if (!/^[0-9A-Za-z.+-]+$/.test(version)) throw new Error(`bad version ${version}`);
  return js.replace(id, `export const SKIN_ID = '${SKIN_ID}';`).replace(ver, `export const APP_VERSION = '${version}';`);
}

/** Pure: the derived manifest. Throws unless upstream has an id and a version. */
export function patchManifest(raw: string, suffix: string): Record<string, unknown> {
  let m: Record<string, unknown>;
  try {
    m = JSON.parse(raw);
  } catch {
    throw new Error("manifest is not valid JSON");
  }
  if (typeof m.id !== "string" || !m.id) throw new Error("upstream manifest has no id");
  if (typeof m.version !== "string" || !m.version) throw new Error("upstream manifest has no version");
  if (!/^[a-z0-9.]+$/i.test(suffix)) throw new Error(`bad suffix ${suffix}`);
  return {
    ...m,
    id: SKIN_ID,
    name: SKIN_NAME,
    version: `${m.version}-${suffix}`,
    description: `${String(m.description ?? "Streamline.js").replace(/[.\s]*$/, "")}. With the saver dashboard from the saver.reaplugin plugin.`,
    upstreamId: m.id,
    upstreamVersion: m.version,
  };
}

export async function patchZip(input: string, output: string, suffix = "saver.1") {
  const work = await mkdtemp(join(tmpdir(), "saver-skin-"));
  try {
    const src = join(work, "src");
    await $`unzip -q ${resolve(input)} -d ${src}`;
    const before = await count(src);

    const index = Bun.file(join(src, "index.html"));
    if (!(await index.exists())) throw new Error("upstream zip has no index.html at its root");
    await Bun.write(index, patchHtml(await index.text()));

    let found = 0;
    let version = "";
    for (const name of MANIFESTS) {
      const f = Bun.file(join(src, name));
      if (!(await f.exists())) continue;
      const m = patchManifest(await f.text(), suffix);
      version = String(m.version);
      await Bun.write(f, `${JSON.stringify(m, null, 2)}\n`);
      found++;
    }
    if (!found) throw new Error("upstream zip has no skin-manifest.json or manifest.json");

    const vjs = Bun.file(join(src, "src/version.js"));
    if (!(await vjs.exists())) throw new Error("upstream zip has no src/version.js");
    await Bun.write(vjs, patchVersionJs(await vjs.text(), version));

    // Built and verified inside the work folder; only a zip that passed every check is moved out.
    const final = resolve(output);
    await rm(final, { force: true });
    const out = join(work, "out.zip");
    await $`cd ${src} && zip -q -r -X ${out} .`;

    // Verify the archive as Decaid will read it, not the folder we wrote.
    await $`unzip -tq ${out}`.quiet();
    const html = await $`unzip -p ${out} index.html`.text();
    if (html.split(MARKER).length - 1 !== 1) throw new Error("patched zip: loader not present exactly once");
    for (const name of MANIFESTS) {
      const listed = (await $`unzip -Z1 ${out}`.text()).split("\n");
      if (!listed.includes(name)) continue;
      const m = JSON.parse(await $`unzip -p ${out} ${name}`.text());
      if (m.id !== SKIN_ID) throw new Error(`patched zip: ${name} id is ${m.id}`);
    }
    const v = await $`unzip -p ${out} src/version.js`.text();
    if (!v.includes(`SKIN_ID = '${SKIN_ID}'`) || !v.includes(`APP_VERSION = '${version}'`)) {
      throw new Error("patched zip: version.js does not carry the derived id and version");
    }
    const check = join(work, "check");
    await $`unzip -q ${out} -d ${check}`;
    const after = await count(check);
    if (after !== before) throw new Error(`patched zip has ${after} files, upstream ${before}`);
    await $`mv ${out} ${final}`;
    return { files: after };
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

async function count(dir: string): Promise<number> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries.filter((e) => e.isFile()).length;
}

if (import.meta.main) {
  const [input, output, suffix] = process.argv.slice(2);
  if (!input || !output) {
    console.error("usage: bun scripts/patch.ts <upstream.zip> <out.zip> [suffix]");
    process.exit(2);
  }
  const r = await patchZip(input, output, suffix);
  console.log(`${output}: ${r.files} files, loader added, id ${SKIN_ID}`);
}

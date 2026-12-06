// The patch must either produce a valid derived skin or throw. These are its refusal rules.
import { describe, expect, test } from "bun:test";
import { $ } from "bun";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LOADER, MARKER, patchHtml, patchManifest, patchZip, SKIN_ID } from "./patch";

const HTML = "<html><head><title>x</title></head><body></body></html>";
const MANIFEST = JSON.stringify({ id: "streamline.js", name: "Streamline.js", version: "0.2.37" });

describe("entry HTML", () => {
  test("gets exactly one loader line before </head>", () => {
    const out = patchHtml(HTML);
    expect(out).toContain(`${LOADER}\n</head>`);
    expect(out.split(MARKER).length - 1).toBe(1);
  });
  test("refuses a page without </head>", () => {
    expect(() => patchHtml("<html><body></body></html>")).toThrow("0 </head>");
  });
  test("refuses a page with two </head>", () => {
    expect(() => patchHtml(`${HTML}</head>`)).toThrow("2 </head>");
  });
  test("refuses to patch twice", () => {
    expect(() => patchHtml(patchHtml(HTML))).toThrow("already");
  });
  test("the loader builds the plugin URL from the page's own host", () => {
    expect(LOADER).toContain("location.hostname+':8080/api/v1/plugins/saver.reaplugin/saver.js'");
    expect(LOADER).not.toMatch(/\d+\.\d+\.\d+\.\d+/);
  });
});

describe("manifest", () => {
  test("gets its own id, name and a suffixed version", () => {
    const m = patchManifest(MANIFEST, "saver.1");
    expect(m.id).toBe(SKIN_ID);
    expect(m.version).toBe("0.2.37-saver.1");
    expect(m.upstreamId).toBe("streamline.js");
  });
  test("refuses invalid JSON, a missing id or version", () => {
    expect(() => patchManifest("{", "saver.1")).toThrow("not valid JSON");
    expect(() => patchManifest(JSON.stringify({ version: "1" }), "saver.1")).toThrow("no id");
    expect(() => patchManifest(JSON.stringify({ id: "a" }), "saver.1")).toThrow("no version");
  });
});

describe("zip", () => {
  async function upstream(files: Record<string, string>) {
    const dir = await mkdtemp(join(tmpdir(), "up-"));
    for (const [name, body] of Object.entries(files)) await Bun.write(join(dir, name), body);
    const zip = join(dir, "up.zip");
    await $`cd ${dir} && zip -q -r ${zip} ${Object.keys(files)}`;
    return { dir, zip };
  }

  test("a good upstream becomes a verified derived skin with the same file count", async () => {
    const { dir, zip } = await upstream({ "index.html": HTML, "skin-manifest.json": MANIFEST, "src/a.js": "1" });
    const out = join(dir, "out.zip");
    expect((await patchZip(zip, out)).files).toBe(3);
    expect(JSON.parse(await $`unzip -p ${out} skin-manifest.json`.text()).id).toBe(SKIN_ID);
  });
  test("an upstream without the anchor produces no zip", async () => {
    const { dir, zip } = await upstream({ "index.html": "<body></body>", "skin-manifest.json": MANIFEST });
    const out = join(dir, "out.zip");
    await expect(patchZip(zip, out)).rejects.toThrow("</head>");
    expect(await Bun.file(out).exists()).toBe(false);
  });
  test("an upstream without a manifest is refused", async () => {
    const { dir, zip } = await upstream({ "index.html": HTML });
    await expect(patchZip(zip, join(dir, "out.zip"))).rejects.toThrow("no skin-manifest.json");
  });
});

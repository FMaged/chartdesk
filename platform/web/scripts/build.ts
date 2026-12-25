// Purpose: Build Chartdesk into dist/, a folder that runs without the source code.

import { existsSync } from "node:fs";
import { cp, glob, readFile, rm, writeFile } from "node:fs/promises";
import { builtinModules, createRequire } from "node:module";
import { basename, dirname, join } from "node:path";
import { build, type Plugin, type Rollup } from "vite";

import { generateWidgetTypesInChild } from "@openchart/app/tooling/widget-types";
import { generateWorkflowTypes } from "@openchart/server/agent/workflow/generate-workflow-types";
import { findOriginalAddresses } from "./original-addresses.ts";

type Manifest = {
  version: string;
  dependencies?: Record<string, string>;
};

const require = createRequire(import.meta.url);
const directory = join(import.meta.dirname, "..");
const repository = join(directory, "../..");
const appDirectory = dirname(require.resolve("@openchart/app/package.json"));
const serverEntry = require.resolve("@openchart/server");
const serverDirectory = dirname(serverEntry);
const teaDirectory = dirname(
  dirname(createRequire(serverEntry).resolve("tea/compiler")),
);
const dist = join(directory, "dist");
/** Packages that read their own files at run time, so they cannot be bundled. */
const runtimePackages = ["ws", "@anthropic-ai/claude-agent-sdk", "typescript"];

async function main() {
  const part = process.argv[2] ?? "all";
  if (!["all", "server", "ui"].includes(part))
    throw new Error(
      `Build "server", "ui", or both by naming none; not ${part}.`,
    );
  process.env.NODE_ENV = "production";
  if (part !== "ui") await buildServer();
  if (part !== "server") await buildUi();
  const found = await findOriginalAddresses(dist);
  if (found.length > 0)
    throw new Error(
      `The build names the original company:\n${found.join("\n")}`,
    );
  console.log(`Built ${part === "all" ? "server and ui" : part} in ${dist}`);
}

async function buildServer() {
  for (const name of ["server", "docs", "tea-lib", "node_modules"])
    await rm(join(dist, name), { recursive: true, force: true });
  await build({
    configFile: false,
    root: directory,
    plugins: [serverFiles],
    resolve: { conditions: ["node"] },
    ssr: { noExternal: true },
    build: {
      target: "node24",
      outDir: join(dist, "server"),
      ssr: join(directory, "src/main.ts"),
      ssrEmitAssets: true,
      rollupOptions: {
        onwarn,
        external: [/^node:/, ...builtinModules, ...runtimePackages],
        output: {
          format: "es",
          entryFileNames: "main.js",
          // One file: migrations and other lazy imports need no sibling chunks.
          inlineDynamicImports: true,
        },
      },
    },
  });
  for (const name of [
    "onboarding-content-schema.sql",
    "onboarding-content.sql",
    "studies",
  ])
    await cp(
      join(directory, "src/onboarding", name),
      join(dist, "server", name),
      { recursive: true },
    );
  // Tea is bundled with the server; its loader still reads ../tea-lib.
  await cp(join(teaDirectory, "dist/tea-lib"), join(dist, "tea-lib"), {
    recursive: true,
  });
  await copyDocumentation();
  await copyRuntimePackages();
  await cp(join(repository, "LICENSE"), join(dist, "LICENSE"));
  // GitHub numbers every release.
  const version =
    process.env.CHARTDESK_VERSION ?? (await readManifest(directory)).version;
  await writeFile(
    join(dist, "package.json"),
    JSON.stringify({ name: "chartdesk", version, type: "module" }, null, 2),
  );
}

/** Adds the files that server modules read from their own folder. */
const serverFiles: Plugin = {
  name: "server-files",
  async buildStart() {
    const generated = {
      // First, while this process is small: its child needs over 2 GB of memory.
      "widget-types": await generateWidgetTypesInChild(),
      "workflow-types": await generateWorkflowTypes(),
    };
    for (const [name, { files }] of Object.entries(generated))
      for (const { fileName, content } of files)
        this.emitFile({
          type: "asset",
          fileName: `.artifacts/${name}/${fileName}`,
          source: content,
        });
    for (const [pattern, target] of [
      ["indicators/builtins/*.tea", "builtins/"],
      ["agent/workflow/templates/*.workflow.ts", "templates/"],
      ["agent/**/*.txt", ""],
    ] as const)
      for await (const file of glob(pattern, { cwd: serverDirectory }))
        this.emitFile({
          type: "asset",
          fileName: target + basename(file),
          source: await readFile(join(serverDirectory, file)),
        });
  },
};

/** Copies the Tea and Chartdesk guides that agents read as ordinary files. */
async function copyDocumentation() {
  const target = join(dist, "docs");
  await cp(join(teaDirectory, "docs"), join(target, "tea"), {
    recursive: true,
    filter: (file) =>
      !["AGENTS.md", "CLAUDE.md", "docs.json"].includes(basename(file)),
  });
  await cp(join(teaDirectory, "dist/tea-lib"), join(target, "tea-lib"), {
    recursive: true,
  });
  await cp(join(repository, "docs/agent"), join(target, "openchart"), {
    recursive: true,
  });
}

/** Copies the runtime packages with everything they depend on. */
async function copyRuntimePackages() {
  const copied = new Set<string>();
  async function copyPackage(name: string, parent: string) {
    if (copied.has(name)) return;
    copied.add(name);
    let source = dirname(createRequire(parent).resolve(name));
    while (!existsSync(join(source, "package.json"))) source = dirname(source);
    await cp(source, join(dist, "node_modules", name), {
      recursive: true,
      dereference: true,
      filter: (file) =>
        !file.slice(source.length).split(/[/\\]/).includes("node_modules"),
    });
    const { dependencies = {} } = await readManifest(source);
    for (const dependency of Object.keys(dependencies))
      await copyPackage(dependency, join(source, "package.json"));
  }
  for (const name of runtimePackages) await copyPackage(name, import.meta.url);
}

/** Needs about 6 GB of memory, so it runs on GitHub. */
async function buildUi() {
  const entry = join(directory, "src/ui.tsx");
  // Tailwind's content paths are relative to the shared app's directory.
  process.chdir(appDirectory);
  await build({
    root: appDirectory,
    configFile: join(appDirectory, "vite.config.ts"),
    base: "/",
    plugins: [
      {
        name: "ui-entry",
        transformIndexHtml: {
          order: "pre",
          handler: () => [
            {
              tag: "script",
              attrs: { type: "module", src: `/@fs/${entry}` },
              injectTo: "body",
            },
          ],
        },
        generateBundle() {
          for (const id of this.getModuleIds())
            if (/\/src\/testing\/mocks\/|\/node_modules\/msw\//.test(id))
              this.error(`The UI must not contain test code: ${id}`);
        },
      },
    ],
    build: {
      outDir: join(dist, "ui"),
      emptyOutDir: true,
      // Measuring compressed sizes costs memory and tells nothing here.
      reportCompressedSize: false,
      rollupOptions: { onwarn },
    },
  });
}

async function readManifest(folder: string): Promise<Manifest> {
  return JSON.parse(
    await readFile(join(folder, "package.json"), "utf8"),
  ) as Manifest;
}

const onwarn: Rollup.WarningHandlerWithDefault = (warning, warn) => {
  // Zod's explanatory comments mention PURE annotations as prose.
  if (
    warning.code === "INVALID_ANNOTATION" &&
    /\/node_modules\/zod\/v4\/core\/(util|regexes)\.js$/.test(warning.id ?? "")
  )
    return;
  warn(warning);
};

await main();

import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const readTranslations = (publicDir) => async (language) =>
  JSON.parse(
    await readFile(path.join(publicDir, "translations", language, "default.json"), "utf8"),
  );

export function staticPagesDevPlugin() {
  return {
    name: "bitsocial-chain-dev-html",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use(async (request, response, next) => {
        if (request.method !== "GET" && request.method !== "HEAD") return next();

        const { pathname } = new URL(request.url ?? "/", "http://localhost");
        const route =
          /^\/(?:(dark)\/)?(?:languages\/([a-z]+)\/)?(?:(chart|names|rich-list)(?:\/(?:index\.html)?)?|index\.html)?$/.exec(
            pathname,
          );
        if (!route) return next();

        try {
          const [, theme = "light", language = "en", section] = route;
          const source = section ? `/${section}/` : "/";
          const { renderStaticPage } = await server.ssrLoadModule("/src/static-pages.tsx");
          const page = await renderStaticPage(
            source,
            language,
            theme,
            readTranslations(server.config.publicDir),
          );
          if (!page) return next();

          const template = await readFile(
            path.join(server.config.root, source, "index.html"),
            "utf8",
          );
          // In dev Vite injects imported CSS through JavaScript. Link to the same stylesheets
          // directly so the prerender also looks right before scripts run or if scripts are off.
          const styles = ["index.css", "theme-bridge.css", "app.css", "sections.css"];
          if (section) styles.push("rich-list/rich-list.css");
          if (section === "chart" || section === "names") styles.push(`${section}/${section}.css`);
          const styleLinks = styles
            .map((style) => `<link rel="stylesheet" href="/src/${style}?direct">`)
            .join("\n");
          const html = await server.transformIndexHtml(
            `${source}index.html`,
            page.decorate(template).replace("</head>", () => `${styleLinks}\n</head>`),
            request.url,
          );
          response.setHeader("Content-Type", "text/html; charset=utf-8");
          response.setHeader("Cache-Control", "no-cache");
          return response.end(request.method === "HEAD" ? undefined : html);
        } catch (error) {
          if (error instanceof Error) server.ssrFixStacktrace(error);
          return next(error);
        }
      });
    },
  };
}

export default function staticPagesPlugin() {
  let config;
  return {
    name: "bitsocial-chain-static-pages",
    apply: "build",
    configResolved(resolved) {
      config = resolved;
    },
    async closeBundle() {
      const out = path.resolve(config.root, config.build.outDir);
      const cache = path.join(config.root, "node_modules", ".cache");
      await mkdir(cache, { recursive: true });
      const scratch = await mkdtemp(path.join(cache, "chain-static-"));
      try {
        const renderer = path.join(scratch, "render.mjs");
        await build({
          absWorkingDir: config.root,
          entryPoints: ["src/static-pages.tsx"],
          outfile: renderer,
          bundle: true,
          packages: "external",
          resolveExtensions: [".tsx", ".ts", ".jsx", ".js", ".json"],
          platform: "node",
          format: "esm",
          jsx: "automatic",
          alias: { "@": path.join(config.root, "src") },
          define: { "import.meta.env": JSON.stringify(config.env) },
        });
        const { renderStaticPages } = await import(pathToFileURL(renderer).href);
        const templates = new Map();
        for await (const page of renderStaticPages(readTranslations(config.publicDir))) {
          if (!templates.has(page.source)) {
            templates.set(
              page.source,
              await readFile(path.join(out, page.source, "index.html"), "utf8"),
            );
          }
          const directory = path.join(out, page.pathname);
          await mkdir(directory, { recursive: true });
          await writeFile(
            path.join(directory, "index.html"),
            page.decorate(templates.get(page.source)),
          );
        }
      } finally {
        await rm(scratch, { recursive: true, force: true });
      }
    },
  };
}

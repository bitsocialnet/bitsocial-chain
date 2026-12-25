import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { createServer } from "vite";
import staticPagesPlugin from "../static-pages.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));

test("the production prerender emits the four Chain pages and localized navigation", async (t) => {
  const outDir = await mkdtemp(path.join(tmpdir(), "chain-pages-test-"));
  t.after(() => rm(outDir, { recursive: true, force: true }));
  const template =
    '<!doctype html><html lang="en"><title>Chain</title><meta name="description" content="English description"><link rel="stylesheet" href="../assets/site.css"><link rel="icon" href="../favicon.ico"><link rel="apple-touch-icon" href="./apple-touch-icon.png"><link rel="preload" href="../fonts/exo/latin.woff2"><div id="root"></div><script type="module" src="../assets/site.js"></script>';
  const html = async (route) => readFile(path.join(outDir, route, "index.html"), "utf8");
  for (const route of ["/", "/chart/", "/rich-list/", "/names/"]) {
    await mkdir(path.join(outDir, route), { recursive: true });
    await writeFile(path.join(outDir, route, "index.html"), template);
  }

  const plugin = staticPagesPlugin();
  plugin.configResolved({
    root,
    publicDir: path.join(root, "public"),
    build: { outDir },
    env: {
      DEV: false,
      PROD: true,
      MODE: "production",
      VITE_NEWSLETTER_SUBSCRIBE_URL: "https://newsletter.example.test/subscribe",
      VITE_NEWSLETTER_LIST_UUIDS: "test-list",
      VITE_TURNSTILE_SITE_KEY: "test-key",
    },
  });
  await plugin.closeBundle();

  const home = await html("/");
  assert.match(home, /<html lang="en" dir="ltr"/);
  assert.match(home, /<h1[^>]*>/);
  assert.match(home, /Enable JavaScript to subscribe to the newsletter\./);
  assert.doesNotMatch(home, /Newsletter signup is temporarily unavailable|name="email"/);
  assert.match(await html("/languages/fr/"), /Activez JavaScript pour vous abonner/);
  assert.match(home, /class="chain-static-mesh[^"]*"><\/div>/);
  assert.match(home, /id="why-a-chain" class="section[^"]* is-visible"/);
  assert.match(await html("/dark/"), /id="why-a-chain" class="section[^"]* is-visible"/);
  for (const prefix of ["", "/dark/languages/ar"]) {
    const landing = await html(prefix || "/");
    const section = landing.match(/<section id="bso-names"[\s\S]*?<\/section>/)?.[0];
    assert.ok(section);
    assert.match(section, /12D3KooW[a-zA-Z0-9]{44}/);
    assert.ok(section.includes(prefix ? "مجتمعك.bso" : "yourcommunity.bso"));
    assert.ok(section.includes(prefix ? "اسمك.bso" : "yourname.bso"));
    assert.ok(section.includes(`href="${prefix}/names/"`));
    assert.ok(section.includes(`href="${prefix}/names/?for=profile"`));
  }
  assert.match(await html("/chart/"), /<polyline[^>]*points="[^"]+"/);
  assert.match(await html("/rich-list/"), /<table[\s\S]+BSO holders by balance/);
  assert.match(await html("/names/"), /Live name lookups and wallet actions require JavaScript\./);
  for (const route of ["/chart/", "/rich-list/"]) {
    assert.match(await html(route), /Enable JavaScript for live data and interactive controls/);
  }
  const names = await html("/names/");
  assert.match(names, /href="\/dark\/names\/\?theme=dark"[^>]*data-static-theme-toggle/);
  assert.match(names, /<h2[^>]*id="nm-static-claim-title"[^>]*>/);
  assert.match(names, /<h2[^>]*id="nm-life-title"[^>]*>/);
  assert.match(names, /<h2[^>]*id="nm-eth-title"[^>]*>/);
  const darkNames = await html("/dark/names/");
  assert.match(darkNames, /<html lang="en" dir="ltr" class="dark"/);
  assert.match(darkNames, /href="\/names\/\?theme=light"[^>]*data-static-theme-toggle/);
  assert.match(darkNames, /href="\/dark\/chart\/"/);
  assert.match(darkNames, /href="\/dark\/languages\/ar\/names\/"/);
  const arabic = await html("/languages/ar/names/");
  assert.match(arabic, /lang="ar" dir="rtl"/);
  assert.match(arabic, /href="\/languages\/ar\/chart\/"/);
  assert.match(arabic, /href="\/names\/\?lang=en"/);
  assert.match(arabic, /href="\/assets\/site\.css"/);
  assert.match(arabic, /src="\/assets\/site\.js"/);
  for (const variant of [darkNames, arabic]) {
    assert.match(variant, /href="\/favicon\.ico"/);
    assert.match(variant, /href="\/apple-touch-icon\.png"/);
    assert.match(variant, /href="\/fonts\/exo\/latin\.woff2"/);
  }
  assert.doesNotMatch(arabic, /English description/);

  // With JavaScript, the page stays hidden while the app starts and shows if the app is not up in time.
  const css = await readFile(path.join(root, "src/index.css"), "utf8");
  assert.match(css, /\[data-starting\] \.chain-static-page \{\s*visibility: hidden;/);
  for (const page of [home, names, darkNames, arabic]) {
    const script = page.match(/<script>([\s\S]*?)<\/script>\s*<div id="root">/);
    assert.ok(script);
    const dataset = {};
    const timers = [];
    runInNewContext(script[1], {
      document: { documentElement: { dataset } },
      performance: { now: () => 300 },
      setTimeout: (run, delay) => timers.push({ run, delay }),
    });
    assert.ok("starting" in dataset);
    assert.deepEqual(
      timers.map(({ delay }) => delay),
      [1700],
    );
    timers[0].run();
    assert.ok(!("starting" in dataset));
  }
});

test("Vite dev serves the prerender and direct styles without a production build", async (t) => {
  const vite = await createServer({
    root,
    configFile: path.join(root, "vite.config.ts"),
    server: { host: "127.0.0.1", port: 0, hmr: false },
  });
  t.after(() => vite.close());
  await vite.listen();
  const { port } = vite.httpServer.address();
  const origin = `http://127.0.0.1:${port}`;

  for (const [route, entry, content] of [
    ["/", "main", /<h1[^>]*>/],
    ["/chart/", "chart-main", /<polyline[^>]*points=/],
    ["/rich-list/", "rich-list-main", /BSO holders by balance/],
    ["/names/", "names-main", /Live name lookups and wallet actions require JavaScript/],
    ["/languages/ar/chart/", "chart-main", /lang="ar" dir="rtl"/],
    ["/dark/names/", "names-main", /<html[^>]*class="dark"/],
    ["/dark/languages/ar/chart/", "chart-main", /lang="ar" dir="rtl" class="dark"/],
  ]) {
    const response = await fetch(origin + route);
    assert.equal(response.status, 200, route);
    const markup = await response.text();
    assert.match(markup, /class="chain-static-page"/);
    assert.match(markup, /href="\/src\/index\.css\?direct"/);
    assert.ok(markup.includes(`src="/src/${entry}.tsx"`), route);
    assert.match(markup, content);
  }

  const stylesheet = await fetch(origin + "/src/index.css?direct");
  assert.match(stylesheet.headers.get("content-type"), /text\/css/);
  assert.match(await stylesheet.text(), /\.chain-static-page/);
});

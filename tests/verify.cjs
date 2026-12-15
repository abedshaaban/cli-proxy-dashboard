const { chromium } = require("playwright-core");
const { pathToFileURL } = require("node:url");
const fs = require("node:fs");
const assert = require("node:assert/strict");
const read = (name) => fs.readFileSync(name, "utf8");
fs.mkdirSync("preview", { recursive: true });
fs.writeFileSync(
  "preview/fixture.html",
  `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>${read("src/monitor.css")}
body{margin:0;padding:24px;font-family:system-ui;background:#f5f8f8}
html[data-theme=dark] body{background:#101719}
@media(max-width:650px){body{padding:12px}}
</style></head><body><main id="pm"></main>
<script>${read("src/monitor.js")}
${read("tests/sample.js")}</script></body></html>`,
);
(async () => {
  const browser = await chromium.launch();
  try {
    const p = await browser.newPage({ viewport: { width: 1240, height: 930 } });
    const errors = [];
    p.on("pageerror", (e) => {
      errors.push(e.message);
      console.log("JS ERROR", e.stack?.slice(0, 400));
    });
    await p.goto(pathToFileURL(process.cwd() + "/preview/fixture.html").href);
    const sample = await p.evaluate(() => demo);
    for (const width of [1240, 1024, 850, 390]) {
      await p.setViewportSize({ width, height: 1000 });
      await p.waitForTimeout(80);
      console.log(
        width,
        await p.evaluate(() => [
          document.body.scrollWidth,
          document.querySelector("#pm").offsetHeight,
          Array.from(document.querySelectorAll(".pm-card")).map(
            (e) => e.offsetHeight,
          ),
        ]),
      );
      await p.locator("#pm").screenshot({ path: "preview/" + width + ".png" });
    }
    await p.setViewportSize({ width: 1240, height: 930 });
    await p.evaluate(() => (document.documentElement.dataset.theme = "dark"));
    await p.locator("#pm").screenshot({ path: "preview/dark.png" });
    await p.evaluate(() => {
      preview.set({ ...demo, logging: false, files: [] });
    });
    assert.equal(await p.locator(".pm-event").count(), 5);
    assert.equal(await p.locator(".pm-card").count(), 0);
    await p.evaluate(() =>
      preview.set({
        ...demo,
        files: [{ name: "<img onerror=alert(1)>", disabled: true }],
      }),
    );
    assert.equal(await p.locator("#pm img").count(), 0);
    assert.equal(await p.locator(".pm-card").count(), 1);
    await p.evaluate(() =>
      preview.set({
        ...demo,
        traffic: { total: 0, totalFailure: 0, buckets: [], successRate: null },
        logging: false,
        files: demo.files.concat(demo.files[0]),
      }),
    );
    assert.equal(await p.locator(".pm-card").count(), 3);
    await p.locator("#pm").screenshot({ path: "preview/three.png" });
    await p.close();
    if (process.argv.includes("--demo")) return;
    const page = await browser.newPage({
      viewport: { width: 1550, height: 1050 },
    });
    page.on("pageerror", (e) => {
      errors.push(e.message);
      console.log("APP ERROR", e.stack?.slice(0, 500));
    });
    page.on("console", (m) => {
      if (m.type() === "error") console.log(m.text().slice(0, 170));
    });
    const calls = new Set();
    const logsOn = process.argv.includes("--logs");
    if (logsOn) {
      sample.files[0].auth_index = "demo";
      sample.files[0].quota = {};
    }
    // Intercept every panel request before navigating. No running proxy is required.
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url()),
        path = url.pathname;
      if (path === "/management.html")
        return route.fulfill({
          path: "management.html",
          contentType: "text/html",
        });
      calls.add(path);
      if (path.endsWith("/observability/logs"))
        return route.fulfill({
          json: {
            lines: Array.from(
              { length: 5 },
              (_, i) =>
                "[2026-12-15 12:11:0" +
                i +
                '] 200 | 23ms | local | POST "/v1/messages?test=hidden"',
            ),
          },
        });
      if (path.endsWith("/requests/api-call"))
        return route.fulfill({
          json: {
            status_code: 200,
            body: {
              five_hour: {
                utilization: 23,
                resets_at: new Date(Date.now() + 300000).toISOString(),
              },
              seven_day: {
                utilization: 41,
                resets_at: new Date(Date.now() + 600000).toISOString(),
              },
            },
          },
        });
      const body =
        path.endsWith("/credentials") || path.endsWith("/auth-files")
          ? { files: sample.files }
          : path.endsWith("/models")
            ? {
                data: Array.from({ length: 22 }, (_, i) => ({
                  id: "model-" + i,
                })),
              }
            : path.endsWith("/config")
              ? {
                  routing: { strategy: "fill-first" },
                  observability: { logs: { "logging-to-file": logsOn } },
                }
              : path.endsWith("/plugins")
                ? { plugins: [] }
                : {};
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        json: body,
        headers: { "X-CPA-VERSION": "8.1.19" },
      });
    });
    await page.goto("http://localhost:8317/management.html#/");
    await page.waitForTimeout(900);
    console.log(
      "Initial",
      await page.evaluate(() => document.body.innerText.slice(0, 300)),
      await page
        .locator("input")
        .evaluateAll((nodes) => nodes.map((i) => [i.type, i.placeholder])),
    );
    if (await page.locator("input[type=password]").count()) {
      await page.locator("input[type=password]").first().fill("offline-sample");
      await page.locator("input[type=password]").first().press("Enter");
    }
    await page.waitForTimeout(1800);
    console.log(
      "After",
      await page.evaluate(() => document.body.innerText.slice(0, 1150)),
      Array.from(calls),
    );
    const sidebar = page.locator(".sidebar");
    assert(await sidebar.isVisible());
    assert.equal(await sidebar.locator('a[href*="/quick-start"]').count(), 0);
    assert(!(await sidebar.innerText()).includes("Quick Start"));
    for (const href of [
      "#/",
      "#/ai-providers",
      "#/routing",
      "#/quota",
      "#/logs",
    ]) {
      assert(await sidebar.locator('a[href="' + href + '"]').isVisible(), href);
    }
    const checkSections = () =>
      page.evaluate(() => {
        const elements = [
          ...document.querySelectorAll(
            ".pm-ready > section:not(#pm), .pm-ready [data-reveal]",
          ),
        ].filter((el) => el.getClientRects().length);
        return {
          below: elements.filter(
            (el) => el.getBoundingClientRect().top >= innerHeight,
          ).length,
          hidden: elements
            .filter(
              (el) =>
                getComputedStyle(el).opacity !== "1" ||
                el.style.transform ||
                el.style.willChange,
            )
            .map((el) => el.className),
        };
      });
    const initial = await checkSections();
    assert(initial.below > 0, "Expected dashboard sections below the viewport");
    assert.deepEqual(
      initial.hidden,
      [],
      "Sections should already be visible before scrolling",
    );
    const last = page.locator(".pm-ready > section").last();
    await last.evaluate((el) =>
      el.scrollIntoView({ block: "end", behavior: "instant" }),
    );
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    );
    assert(
      await last.evaluate((el) => el.getBoundingClientRect().top < innerHeight),
    );
    assert.deepEqual(
      (await checkSections()).hidden,
      [],
      "Scrolling must not animate the sections",
    );
    await page.locator("#pm").evaluate((el) => {
      for (let parent = el.parentElement; parent; parent = parent.parentElement)
        if (parent.scrollTop) parent.scrollTo({ top: 0, behavior: "instant" });
    });
    console.log(
      "Scroll checks passed for",
      initial.below,
      "offscreen elements",
    );
    await page.screenshot({
      path: logsOn ? "preview/withlogs.png" : "preview/app.png",
    });
    if (!logsOn) {
      const root = page.locator("#pm");
      await page.setViewportSize({ width: 1480, height: 1290 });
      const theme = await page.evaluate(
        () => document.documentElement.dataset.theme,
      );
      for (const mode of ["white", "dark", "light"]) {
        await page.evaluate((value) => {
          document.documentElement.dataset.theme = value;
        }, mode);
        await page.waitForTimeout(340);
        const styles = await root.evaluate((el) => {
          const style = getComputedStyle(el),
            css = (s) => getComputedStyle(el.querySelector(s));
          return {
            overview: css(".pm-overview").backgroundColor,
            account: css(".pm-card").backgroundColor,
            progress: css(".pm-progress").stroke,
            line: css(".pm-plot path:last-child").stroke,
            accent: style.getPropertyValue("--accent"),
            lanes: [
              ...el.querySelectorAll(
                '[class*="QuotaTimeline-module__lane___"]',
              ),
            ].map((node) =>
              getComputedStyle(node).getPropertyValue("--provider-accent"),
            ),
          };
        });
        console.log(mode, styles);
        assert.equal(styles.overview, styles.account);
        assert.equal(styles.line, styles.progress);
        assert.equal(styles.lanes.length, 2);
        assert.notEqual(styles.lanes[0], styles.lanes[1]);
        await page.screenshot({ path: "preview/panel-" + mode + ".png" });
      }
      await page.setViewportSize({ width: 390, height: 920 });
      await page.waitForTimeout(400);
      await page.screenshot({ path: "preview/phone.png" });
      assert(await root.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
      await page.setViewportSize({ width: 1550, height: 1050 });
      await page.evaluate((value) => {
        if (value) document.documentElement.dataset.theme = value;
        else delete document.documentElement.dataset.theme;
      }, theme);
      await page.waitForTimeout(380);
    }
    assert.equal(await page.locator("#pm .pm-bucket").count(), logsOn ? 0 : 5);
    assert.equal(
      await page.locator("#pm .pm-dial b").first().textContent(),
      logsOn ? "23%" : "35%",
    );
    assert(!(await page.locator("#pm-feed").innerText()).includes("hidden"));
    assert.equal(await page.locator(".pm-old-traffic").isVisible(), false);
    assert.equal(await page.locator("#pm .pm-branch.pm-on").count(), 1);
    await page.locator("#pm .pm-sample").first().focus();
    assert(await page.locator("#pm .pm-tip").first().isVisible());
    assert.equal(await page.locator("#pm .pm-card").count(), 2);
    assert.equal(await page.locator("#pm .pm-event").count(), 5);
    await page.locator('#pm [data-qm="5h"]').click();
    assert.equal(
      await page.locator('#pm [data-qm="5h"]').getAttribute("aria-pressed"),
      "true",
    );
    await page.locator('#pm a[href="#/routing"]').click();
    await page.waitForTimeout(500);
    assert.equal(await page.locator("#pm").count(), 0);
    await page.goBack();
    await page.waitForTimeout(800);
    assert.equal(await page.locator("#pm .pm-card").count(), 2);
    console.log("Navigation, calendar and dashboard passed", errors);
    assert.equal(errors.length, 0);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

// Checks the running desktop app through the Chrome DevTools protocol
// (started with --remote-debugging-port=9222). Node 22: global fetch + WebSocket.
import { writeFileSync } from "node:fs";

const arch = process.argv[2] ?? "x64";
const APP = "https://app.seebawayhgpt.io";
const note = (m) => console.log(`::notice title=Windows ${arch}::${m}`);
const fail = (m) => {
	console.log(`::error title=Windows ${arch}::${m}`);
	process.exit(1);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Wait for the window to load Seebawayh (up to 90 s on a cold runner).
let page;
for (let i = 0; i < 90 && !page; i++) {
	try {
		const targets = await (await fetch("http://127.0.0.1:9222/json/list")).json();
		page = targets.find((t) => t.type === "page" && t.url.startsWith(APP));
	} catch {}
	if (!page) await sleep(1000);
}
if (!page) fail(`The window never opened ${APP}`);

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((ok, err) => {
	ws.onopen = ok;
	ws.onerror = err;
});
let id = 0;
const pending = new Map();
ws.onmessage = (e) => {
	const msg = JSON.parse(e.data);
	pending.get(msg.id)?.(msg);
	pending.delete(msg.id);
};
const send = (method, params = {}) =>
	new Promise((ok) => {
		pending.set(++id, ok);
		ws.send(JSON.stringify({ id, method, params }));
	});
const evaluate = async (expression) =>
	(await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;

// Let the page finish drawing.
for (let i = 0; i < 30 && (await evaluate("document.readyState")) !== "complete"; i++) await sleep(1000);
await sleep(4000);

const info = await evaluate(`({
	url: location.href,
	title: document.title,
	ua: navigator.userAgent,
	dir: document.documentElement.dir,
	textLength: document.body.innerText.length,
	popup: window.open("https://example.com/") === null,
	nodeExposed: typeof require !== "undefined" || typeof process !== "undefined",
})`);
if (!info) fail("Could not read the page");
note(`Loaded ${info.url} — "${info.title}" (dir=${info.dir || "ltr"})`);

if (!info.url.startsWith(APP)) fail(`Unexpected page: ${info.url}`);
if (info.textLength < 20) fail("The page is blank");
if (!/Windows NT/.test(info.ua) || !/SeebawayhDesktop\//.test(info.ua)) fail(`Wrong user agent: ${info.ua}`);
if (/Electron/.test(info.ua)) fail("User agent names Electron (Google sign-in would refuse it)");
if (!info.popup) fail("Outside links open a window inside the app");
if (info.nodeExposed) fail("Node.js is reachable from the page");
note(`User agent OK: ${info.ua}`);
note("Outside links stay out of the app; the page has no Node.js access");

const shot = await send("Page.captureScreenshot", { format: "png" });
if (shot.result?.data) writeFileSync(`smoke-${arch}.png`, Buffer.from(shot.result.data, "base64"));
ws.close();
process.exit(0);

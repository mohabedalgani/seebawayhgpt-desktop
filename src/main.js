// SeebawayhGPT desktop (macOS + Windows): a window around the live app, so
// every website change reaches the desktop app at once, like the iPhone app.
const { app, BrowserWindow, Menu, shell, session, nativeTheme, screen } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const APP_URL = "https://app.seebawayhgpt.io";
const isMac = process.platform === "darwin";
const isAr = (app.getLocale() || "").toLowerCase().startsWith("ar");

// Pages that open inside the app. Everything else opens in the default browser.
const IN_APP_HOSTS = [
	"app.seebawayhgpt.io",
	"seebawayhgpt.io",
	"www.seebawayhgpt.io",
	// Google sign-in and Polar checkout run their flow inside the window and
	// then return to the app.
	"accounts.google.com",
	"accounts.youtube.com",
	"polar.sh",
	"buy.polar.sh",
	"sandbox.polar.sh",
];

function isInAppUrl(raw) {
	try {
		const url = new URL(raw);
		if (url.protocol === "file:") return true;
		if (url.protocol !== "https:") return false;
		return IN_APP_HOSTS.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`));
	} catch {
		return false;
	}
}

function openOutside(raw) {
	try {
		const url = new URL(raw);
		if (["https:", "http:", "mailto:"].includes(url.protocol)) void shell.openExternal(url.href);
	} catch {
		// ignore malformed links
	}
}

// A plain Chrome user agent: Google refuses sign-in for user agents that name
// Electron. The SeebawayhDesktop token lets the website tell it's the desktop
// app (it is NOT the iPhone app's token, so web features stay as they are).
function userAgent() {
	const chrome = process.versions.chrome;
	const platform = isMac
		? "Macintosh; Intel Mac OS X 10_15_7"
		: "Windows NT 10.0; Win64; x64";
	return `Mozilla/5.0 (${platform}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chrome} Safari/537.36 SeebawayhDesktop/${app.getVersion()}`;
}

// ---- Window size and position, remembered between launches ----
const stateFile = () => path.join(app.getPath("userData"), "window-state.json");

function loadWindowState() {
	try {
		const s = JSON.parse(fs.readFileSync(stateFile(), "utf8"));
		const visible = screen
			.getAllDisplays()
			.some(
				(d) =>
					s.x >= d.bounds.x - 50 &&
					s.y >= d.bounds.y - 50 &&
					s.x < d.bounds.x + d.bounds.width &&
					s.y < d.bounds.y + d.bounds.height,
			);
		return visible ? s : { width: s.width, height: s.height, maximized: s.maximized };
	} catch {
		return { width: 1280, height: 860 };
	}
}

function saveWindowState(win) {
	try {
		const b = win.getNormalBounds();
		fs.writeFileSync(stateFile(), JSON.stringify({ ...b, maximized: win.isMaximized() }));
	} catch {
		// not critical
	}
}

let mainWindow = null;
let quitting = false;

function showOffline(win) {
	void win.loadFile(path.join(__dirname, "..", "assets", "offline.html"));
}

function createWindow() {
	const state = loadWindowState();
	const win = new BrowserWindow({
		x: state.x,
		y: state.y,
		width: state.width || 1280,
		height: state.height || 860,
		minWidth: 380,
		minHeight: 560,
		show: false,
		title: "SeebawayhGPT",
		backgroundColor: nativeTheme.shouldUseDarkColors ? "#0f1115" : "#ffffff",
		icon: isMac ? undefined : path.join(__dirname, "..", "assets", "icon.png"),
		autoHideMenuBar: !isMac,
		webPreferences: {
			contextIsolation: true,
			nodeIntegration: false,
			sandbox: true,
			spellcheck: true,
		},
	});
	if (state.maximized) win.maximize();
	win.once("ready-to-show", () => win.show());

	const wc = win.webContents;
	wc.setUserAgent(userAgent());

	// Links to other sites open in the browser, not in the app.
	wc.setWindowOpenHandler(({ url }) => {
		if (isInAppUrl(url) && new URL(url).hostname.endsWith("seebawayhgpt.io")) {
			void win.loadURL(url);
		} else {
			openOutside(url);
		}
		return { action: "deny" };
	});
	wc.on("will-navigate", (event, url) => {
		if (!isInAppUrl(url)) {
			event.preventDefault();
			openOutside(url);
		}
	});

	// No connection: the bilingual offline screen, which comes back on its own.
	wc.on("did-fail-load", (_e, code, _desc, url, isMainFrame) => {
		if (!isMainFrame || code === -3 /* aborted */) return;
		if (url.startsWith("file:")) return;
		showOffline(win);
	});

	win.on("close", (event) => {
		saveWindowState(win);
		// On the Mac, closing the window keeps the app in the Dock (like Safari).
		if (isMac && !quitting) {
			event.preventDefault();
			win.hide();
		}
	});

	void win.loadURL(APP_URL);
	return win;
}

// Microphone (voice chat with Seebawayh), clipboard and notifications are
// allowed for Seebawayh's own pages only.
function setUpPermissions() {
	const allowed = new Set(["media", "clipboard-read", "clipboard-sanitized-write", "notifications", "fullscreen"]);
	const ours = (origin) => {
		try {
			return new URL(origin).hostname.endsWith("seebawayhgpt.io");
		} catch {
			return false;
		}
	};
	session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => {
		const origin = details.requestingUrl || wc.getURL();
		callback(allowed.has(permission) && ours(origin));
	});
	session.defaultSession.setPermissionCheckHandler((_wc, permission, origin) => {
		return allowed.has(permission) && ours(origin);
	});
}

function buildMenu() {
	const t = (ar, en) => (isAr ? ar : en);
	const template = [
		...(isMac ? [{ role: "appMenu" }] : []),
		{
			label: t("ملف", "File"),
			submenu: [
				{
					label: t("الصفحة الرئيسية", "Home"),
					accelerator: "CmdOrCtrl+Shift+H",
					click: () => mainWindow?.loadURL(APP_URL),
				},
				{
					label: t("افتح في المتصفح", "Open in Browser"),
					click: () => {
						const url = mainWindow?.webContents.getURL();
						openOutside(url && url.startsWith("https:") ? url : APP_URL);
					},
				},
				{ type: "separator" },
				isMac ? { role: "close" } : { role: "quit" },
			],
		},
		{ role: "editMenu" },
		{
			label: t("عرض", "View"),
			submenu: [
				{ role: "reload", label: t("إعادة التحميل", "Reload") },
				{ type: "separator" },
				{ role: "resetZoom", label: t("الحجم الأصلي", "Actual Size") },
				{ role: "zoomIn", label: t("تكبير", "Zoom In") },
				{ role: "zoomOut", label: t("تصغير", "Zoom Out") },
				{ type: "separator" },
				{ role: "togglefullscreen", label: t("ملء الشاشة", "Full Screen") },
			],
		},
		{
			label: t("تنقّل", "Go"),
			submenu: [
				{
					label: t("رجوع", "Back"),
					accelerator: isMac ? "Cmd+[" : "Alt+Left",
					click: () => mainWindow?.webContents.navigationHistory.goBack(),
				},
				{
					label: t("تقدّم", "Forward"),
					accelerator: isMac ? "Cmd+]" : "Alt+Right",
					click: () => mainWindow?.webContents.navigationHistory.goForward(),
				},
			],
		},
		{ role: "windowMenu" },
		{
			role: "help",
			label: t("مساعدة", "Help"),
			submenu: [
				{
					label: t("موقع سيبويه", "SeebawayhGPT Website"),
					click: () => openOutside("https://seebawayhgpt.io"),
				},
			],
		},
	];
	Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// One copy of the app at a time; a second launch brings the window forward.
if (!app.requestSingleInstanceLock()) {
	app.quit();
} else {
	app.setName("SeebawayhGPT");
	// Windows: same id as the installer's shortcuts (build.appId), so
	// notifications show "SeebawayhGPT" and the taskbar groups the window.
	if (process.platform === "win32") app.setAppUserModelId("io.seebawayhgpt.desktop");
	app.userAgentFallback = userAgent();

	app.on("second-instance", () => {
		if (!mainWindow) return;
		if (mainWindow.isMinimized()) mainWindow.restore();
		mainWindow.show();
		mainWindow.focus();
	});

	app.whenReady().then(() => {
		setUpPermissions();
		buildMenu();
		mainWindow = createWindow();

		app.on("activate", () => {
			if (mainWindow) mainWindow.show();
			else mainWindow = createWindow();
		});
	});

	app.on("before-quit", () => {
		quitting = true;
	});

	app.on("window-all-closed", () => {
		if (!isMac) app.quit();
	});

	// Never let a page load arbitrary sites in a sub-window or a webview.
	app.on("web-contents-created", (_e, contents) => {
		contents.on("will-attach-webview", (event) => event.preventDefault());
	});
}

const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { PassThrough } = require("node:stream");
const test = require("node:test");

const { createStaticServer, listenWithFallback } = require("../scripts/serve.js");

function request(server, target, method = "GET") {
	return new Promise((resolve, reject) => {
		const chunks = [];
		const response = new PassThrough();
		response.statusCode = 0;
		response.headers = {};
		response.headersSent = false;
		response.writeHead = function (statusCode, headers) {
			this.statusCode = statusCode;
			for (const [name, value] of Object.entries(headers || {})) {
				this.headers[name.toLowerCase()] = value;
			}
			this.headersSent = true;
			return this;
		};
		response.on("data", (chunk) => chunks.push(chunk));
		response.on("error", reject);
		response.on("finish", () =>
			resolve({
				body: Buffer.concat(chunks).toString("utf8"),
				headers: response.headers,
				status: response.statusCode
			})
		);
		server.emit("request", { method, url: target }, response);
	});
}

test("local server serves emulator files with worker-safe MIME types", async (t) => {
	const server = createStaticServer();

	const page = await request(server, "/");
	assert.equal(page.status, 200);
	assert.match(page.headers["content-type"], /^text\/html/);
	assert.match(page.body, /js\/video\/proxy\.js/);
	assert.match(page.body, /resources\/state-slots-ui\.js/);

	const worker = await request(server, "/js/video/worker.js");
	assert.equal(worker.status, 200);
	assert.match(worker.headers["content-type"], /^text\/javascript/);
	assert.match(worker.body, /importScripts\('software\.js'\)/);

	const saveStore = await request(server, "/js/save-store.js");
	assert.equal(saveStore.status, 200);
	assert.match(saveStore.headers["content-type"], /^text\/javascript/);
	assert.match(saveStore.body, /GameBoyAdvanceSaveStore/);

	const stateSlots = await request(server, "/resources/state-slots-ui.js");
	assert.equal(stateSlots.status, 200);
	assert.match(stateSlots.headers["content-type"], /^text\/javascript/);
	assert.match(stateSlots.body, /confirmStateSlotOverwrite/);

	const head = await request(server, "/index.html", "HEAD");
	assert.equal(head.status, 200);
	assert.equal(head.body, "");
});

test("static server serves every page and referenced startup asset", async () => {
	const server = createStaticServer();
	const pages = ["/index.html", "/debugger.html"];
	const assets = new Set([
		"/js/video/worker.js",
		"/js/video/software.js",
		"/js/audio-worklet.js"
	]);
	const origin = "http://localhost";

	for (const pagePath of pages) {
		const pageResponse = await request(server, pagePath);
		assert.equal(pageResponse.status, 200, `${pagePath} should load`);
		for (const match of pageResponse.body.matchAll(/<(?:script|link)\b[^>]*>/gi)) {
			const tag = match[0];
			const urlAttribute = tag.match(/\b(?:src|href)\s*=\s*["']([^"']+)["']/i);
			if (!urlAttribute) {
				continue;
			}
			const resolved = new URL(urlAttribute[1], origin + pagePath);
			if (resolved.origin === origin) {
				assets.add(resolved.pathname);
			}
		}
	}

	for (const asset of assets) {
		const response = await request(server, asset);
		assert.equal(response.status, 200, `${asset} should load from the static handler`);
		if (/\.js$/i.test(asset)) {
			assert.match(response.headers["content-type"], /^text\/javascript/);
		}
	}
});

test("local HTTP listener serves every page and worker startup dependency", async (t) => {
	const server = createStaticServer();
	server.keepAliveTimeout = 100;
	const pages = ["/index.html", "/debugger.html"];
	const assets = new Set([
		"/js/video/worker.js",
		"/js/video/software.js",
		"/js/audio-worklet.js"
	]);
	try {
		await new Promise((resolve, reject) => {
			server.once("error", reject);
			server.listen(0, "127.0.0.1", resolve);
		});
	} catch (error) {
		if (error && error.code === "EPERM") {
			t.skip("this environment does not permit loopback network listeners");
			return;
		}
		throw error;
	}
	try {
		const baseUrl = `http://127.0.0.1:${server.address().port}`;
		for (const pagePath of pages) {
			const pageResponse = await fetch(baseUrl + pagePath);
			assert.equal(pageResponse.status, 200, `${pagePath} should load`);
			const pageBody = await pageResponse.text();
			for (const match of pageBody.matchAll(/<(?:script|link)\b[^>]*>/gi)) {
				const tag = match[0];
				const urlAttribute = tag.match(/\b(?:src|href)\s*=\s*["']([^"']+)["']/i);
				if (!urlAttribute || /^[a-z]+:/i.test(urlAttribute[1])) {
					continue;
				}
				assets.add(new URL(urlAttribute[1], baseUrl + pagePath).pathname);
			}
		}

		for (const asset of assets) {
			const response = await fetch(baseUrl + asset);
			assert.equal(response.status, 200, `${asset} should load from a local server`);
			if (/\.js$/i.test(asset)) {
				assert.match(response.headers.get("content-type"), /^text\/javascript/);
			}
		}
	} finally {
		await new Promise((resolve, reject) => {
			server.close((error) => error ? reject(error) : resolve());
		});
	}
});

test("local server rejects hidden files and paths outside the project", async (t) => {
	const server = createStaticServer();

	assert.equal((await request(server, "/.git/config")).status, 404);
	assert.equal((await request(server, "/..%2f..%2fetc%2fpasswd")).status, 404);
	assert.equal((await request(server, "/missing-file.js")).status, 404);
	assert.equal((await request(server, "/", "POST")).status, 405);
});

test("default local server retries with an open port when 8080 is occupied", async () => {
	class MockServer extends EventEmitter {
		constructor() {
			super();
			this.attempts = [];
			this.port = null;
		}
		listen(port, host, callback) {
			this.attempts.push({ port, host });
			queueMicrotask(() => {
				if (port === 8080) {
					const error = new Error("address already in use");
					error.code = "EADDRINUSE";
					this.emit("error", error);
					return;
				}
				this.port = port || 49152;
				this.emit("listening");
			});
			return this;
		}
		address() {
			return { port: this.port };
		}
	}
	const server = new MockServer();
	let readyPort = null;
	let startupError = null;
	listenWithFallback(
		server,
		"127.0.0.1",
		8080,
		true,
		() => { readyPort = server.address().port; },
		(error) => { startupError = error; }
	);
	await new Promise((resolve) => setImmediate(resolve));

	assert.equal(startupError, null);
	assert.equal(readyPort, 49152);
	assert.deepEqual(server.attempts, [
		{ port: 8080, host: "127.0.0.1" },
		{ port: 0, host: "127.0.0.1" }
	]);
});

test("an explicitly requested local port does not silently change", async () => {
	class MockServer extends EventEmitter {
		constructor() {
			super();
			this.attempts = [];
		}
		listen(port, host) {
			this.attempts.push({ port, host });
			queueMicrotask(() => {
				const error = new Error("address already in use");
				error.code = "EADDRINUSE";
				this.emit("error", error);
			});
			return this;
		}
	}
	const server = new MockServer();
	let startupError = null;
	listenWithFallback(
		server,
		"127.0.0.1",
		8080,
		false,
		() => {},
		(error) => { startupError = error; }
	);
	await new Promise((resolve) => setImmediate(resolve));

	assert.equal(startupError.code, "EADDRINUSE");
	assert.deepEqual(server.attempts, [{ port: 8080, host: "127.0.0.1" }]);
});

const assert = require("node:assert/strict");
const { PassThrough } = require("node:stream");
const test = require("node:test");

const { createStaticServer } = require("../scripts/serve.js");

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

	const worker = await request(server, "/js/video/worker.js");
	assert.equal(worker.status, 200);
	assert.match(worker.headers["content-type"], /^text\/javascript/);
	assert.match(worker.body, /importScripts\('software\.js'\)/);

	const saveStore = await request(server, "/js/save-store.js");
	assert.equal(saveStore.status, 200);
	assert.match(saveStore.headers["content-type"], /^text\/javascript/);
	assert.match(saveStore.body, /GameBoyAdvanceSaveStore/);

	const head = await request(server, "/index.html", "HEAD");
	assert.equal(head.status, 200);
	assert.equal(head.body, "");
});

test("local server rejects hidden files and paths outside the project", async (t) => {
	const server = createStaticServer();

	assert.equal((await request(server, "/.git/config")).status, 404);
	assert.equal((await request(server, "/..%2f..%2fetc%2fpasswd")).status, 404);
	assert.equal((await request(server, "/missing-file.js")).status, 404);
	assert.equal((await request(server, "/", "POST")).status, 405);
});

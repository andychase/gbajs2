const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const PROJECT_ROOT = path.resolve(__dirname, "..");
const CONTENT_TYPES = {
	".bin": "application/octet-stream",
	".css": "text/css; charset=utf-8",
	".html": "text/html; charset=utf-8",
	".ico": "image/x-icon",
	".js": "text/javascript; charset=utf-8",
	".png": "image/png",
	".wasm": "application/wasm"
};

function resolveRequestPath(requestTarget, root = PROJECT_ROOT) {
	let pathname;
	try {
		pathname = decodeURIComponent(
			new URL(requestTarget, "http://localhost").pathname
		);
	} catch (error) {
		return null;
	}
	if (pathname.split("/").some((part) => part.startsWith("."))) {
		return null;
	}
	if (pathname === "/") {
		pathname = "/index.html";
	}
	const filePath = path.resolve(root, `.${pathname}`);
	if (
		filePath !== root &&
		!filePath.startsWith(root + path.sep)
	) {
		return null;
	}
	return filePath;
}

function createStaticServer(root = PROJECT_ROOT) {
	root = path.resolve(root);
	return http.createServer((request, response) => {
		if (request.method !== "GET" && request.method !== "HEAD") {
			response.writeHead(405, { Allow: "GET, HEAD" });
			response.end();
			return;
		}

		const filePath = resolveRequestPath(request.url || "/", root);
		if (!filePath) {
			response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
			response.end("Not found");
			return;
		}

		fs.stat(filePath, (statError, stat) => {
			if (statError || !stat.isFile()) {
				response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
				response.end("Not found");
				return;
			}

			const headers = {
				"Content-Length": stat.size,
				"Content-Type":
					CONTENT_TYPES[path.extname(filePath).toLowerCase()] ||
					"application/octet-stream",
				"X-Content-Type-Options": "nosniff"
			};
			response.writeHead(200, headers);
			if (request.method === "HEAD") {
				response.end();
				return;
			}

			const stream = fs.createReadStream(filePath);
			stream.on("error", () => {
				if (!response.headersSent) {
					response.writeHead(404);
				}
				response.destroy();
			});
			stream.pipe(response);
		});
	});
}

if (require.main === module) {
	const host = process.env.HOST || "127.0.0.1";
	const requestedPort = process.env.PORT ? Number(process.env.PORT) : 8080;
	if (
		!Number.isInteger(requestedPort) ||
		requestedPort < 0 ||
		requestedPort > 65535
	) {
		console.error("PORT must be an integer from 0 to 65535.");
		process.exitCode = 1;
	} else {
		const server = createStaticServer();
		server.listen(requestedPort, host, () => {
			const address = server.address();
			console.log(`gbajs2 is available at http://${host}:${address.port}/`);
		});
		server.on("error", (error) => {
			console.error(`Could not start gbajs2: ${error.message}`);
			process.exitCode = 1;
		});
	}
}

module.exports = { createStaticServer, resolveRequestPath };

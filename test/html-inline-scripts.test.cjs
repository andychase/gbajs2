const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");

for (const file of ["index.html", "debugger.html"]) {
	test(`${file} inline scripts parse before the page runs`, () => {
		const html = fs.readFileSync(path.join(root, file), "utf8");
		const scripts = html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi);
		let inlineScriptCount = 0;
		for (const match of scripts) {
			if (!match[1].trim()) {
				continue;
			}
			++inlineScriptCount;
			assert.doesNotThrow(
				() => new vm.Script(match[1], { filename: file }),
				`${file} contains invalid inline JavaScript`
			);
		}
		assert.ok(inlineScriptCount > 0, `${file} should contain its page logic`);
	});
}

const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const { pathToFileURL } = require("node:url");
const path = require("node:path");

test("browser convergence, preview, and PNG export", { timeout: 180000 }, async () => {
    const chrome = process.env.CHROME || "google-chrome";
    const page = pathToFileURL(path.join(__dirname, "focus-browser.html")).href;
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), "quilt-test-"));
    const browser = spawn(chrome, [
        "--headless", ...(process.getuid?.() === 0 ? ["--no-sandbox"] : []),
        "--disable-gpu", "--allow-file-access-from-files",
        "--disable-background-networking", "--remote-debugging-port=0",
        `--user-data-dir=${profile}`, "about:blank"
    ], { stdio: ["ignore", "ignore", "pipe"] });
    const exited = new Promise(resolve => browser.once("exit", resolve));
    try {
        const url = await new Promise((resolve, reject) => {
            let stderr = "";
            browser.once("error", reject);
            browser.once("exit", code => reject(new Error(`Chrome exited: ${code}\n${stderr}`)));
            browser.stderr.on("data", chunk => {
                stderr += chunk;
                const match = stderr.match(/DevTools listening on (ws:\/\/\S+)/);
                if (match) resolve(match[1]);
            });
        });
        const socket = new WebSocket(url);
        await new Promise((resolve, reject) => {
            socket.addEventListener("open", resolve, { once: true });
            socket.addEventListener("error", reject, { once: true });
        });
        let nextId = 0;
        const pending = new Map();
        socket.addEventListener("message", event => {
            const response = JSON.parse(event.data);
            const callback = pending.get(response.id);
            if (callback) {
                pending.delete(response.id);
                response.error ? callback.reject(new Error(response.error.message)) : callback.resolve(response.result);
            }
        });
        function send(method, params = {}, sessionId) {
            return new Promise((resolve, reject) => {
                const id = ++nextId;
                pending.set(id, { resolve, reject });
                socket.send(JSON.stringify({ id, method, params, sessionId }));
            });
        }
        const target = await send("Target.createTarget", { url: "about:blank" });
        const { sessionId } = await send("Target.attachToTarget", { targetId: target.targetId, flatten: true });
        await send("Page.navigate", { url: page }, sessionId);
        let text = "";
        for (let i = 0; i < 1200; i++) {
            const response = await send("Runtime.evaluate", {
                expression: "document.querySelector('#result')?.textContent || ''", returnByValue: true
            }, sessionId);
            text = response.result.value;
            if (text.startsWith("PASS:") || text.startsWith("FAIL:")) break;
            await new Promise(resolve => setTimeout(resolve, 100));
        }
        socket.close();
        assert.match(text, /^PASS: /, text || "browser test timed out");
        console.log(text);
    } finally {
        browser.kill();
        await exited;
        fs.rmSync(profile, { recursive: true, force: true });
    }
});

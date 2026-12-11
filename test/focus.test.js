const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

function createApp(settings = {}) {
    const draws = [];
    const alerts = [];
    const elements = new Map();
    const defaults = {
        cols: "3", rows: "1", scale: "1", sections: "2",
        deviceW: "1", deviceH: "1", focus: "0",
        singleWideZoom: "0", zoomAnchor: "0.5",
        ...settings
    };

    function element(id) {
        if (!elements.has(id)) {
            elements.set(id, {
                value: defaults[id] || "", checked: false, hidden: false,
                style: {}, classList: { add() {} }, listeners: {},
                addEventListener(event, callback) { this.listeners[event] = callback; },
                getAttribute() { return "false"; }, setAttribute() {},
                appendChild() {}, click() { return this.listeners.click?.(); }
            });
        }
        return elements.get(id);
    }

    class FakeImage {
        set src(file) {
            this.file = file;
            this.width = file.width;
            this.height = file.height;
            queueMicrotask(() => this.onload());
        }
    }

    const document = {
        getElementById: element,
        querySelector: element,
        createElement(tag) {
            const result = {
                style: {}, appendChild() {}, addEventListener() {}, remove() {},
                getContext() {
                    return {
                        fillRect() {},
                        drawImage(image, ...args) {
                            if (image instanceof FakeImage) draws.push({ name: image.file.name, args });
                        }
                    };
                }
            };
            return result;
        }
    };
    const context = {
        document, Image: FakeImage, URL: { createObjectURL: file => file, revokeObjectURL() {} },
        alert: message => alerts.push(message), console, setTimeout() {}
    };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8"), context);

    const files = [1, 2, 3].map(i => ({
        name: `frame${i}.png`, type: "image/png", width: 100, height: 40
    }));
    element("fileInput").files = files;
    element("fileInput").listeners.change();
    return { element, draws, alerts, generate: () => element("generateBtn").click() };
}

function cropXs(app) {
    return app.draws.map(({ name, args }) => [name, args[0]]);
}

test("focus shifts filename-sorted views progressively and keeps sections aligned", async () => {
    const app = createApp({ focus: "-0.2" });
    await app.generate();
    assert.deepEqual(cropXs(app), [
        ["frame3.png", 14], ["frame2.png", 10], ["frame1.png", 6],
        ["frame3.png", 54], ["frame2.png", 50], ["frame1.png", 46]
    ]);
});

test("zero preserves centered crops and invert order does not reverse focus direction", async () => {
    const baseline = createApp();
    await baseline.generate();
    assert.deepEqual(cropXs(baseline).map(([, x]) => x), [10, 10, 10, 50, 50, 50]);

    const positive = createApp({ focus: "0.2" });
    await positive.generate();
    assert.deepEqual(cropXs(positive).map(([, x]) => x), [6, 10, 14, 46, 50, 54]);

    const inverted = createApp({ focus: "-0.2" });
    inverted.element("invertOrder").checked = true;
    await inverted.generate();
    assert.deepEqual(cropXs(inverted), [
        ["frame1.png", 6], ["frame2.png", 10], ["frame3.png", 14],
        ["frame1.png", 46], ["frame2.png", 50], ["frame3.png", 54]
    ]);
});

test("focus works with wide letterboxing, auto zoom-out, and a single view", async () => {
    const wide = createApp({ sections: "1", singleWideZoom: "0.5", focus: "-0.2" });
    await wide.generate();
    assert.deepEqual(cropXs(wide).map(([, x]) => x), [22, 15, 8]);

    const auto = createApp({ sections: "1", deviceW: "3", focus: "-0.2" });
    await auto.generate();
    assert.deepEqual(cropXs(auto).map(([, x]) => x), [10.9, 1, -8.9]);

    const single = createApp({ cols: "1", sections: "1", focus: "-0.2" });
    await single.generate();
    assert.deepEqual(cropXs(single), [["frame1.png", 30]]);
});

test("invalid focus is reported instead of generating", async () => {
    const app = createApp({ focus: "" });
    await app.generate();
    assert.deepEqual(app.alerts, ["Enter a valid focus adjustment."]);
    assert.equal(app.draws.length, 0);
});

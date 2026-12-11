"use strict";

const result = document.getElementById("result");
const iframe = document.querySelector("iframe");
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
function check(condition, message) {
    if (!condition) throw new Error(message);
}
function pixels(canvas) {
    return canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
}
function equalPixels(actual, expected, message) {
    const a = pixels(actual);
    const b = pixels(expected);
    check(a.length === b.length, `${message}: dimensions differ`);
    for (let i = 0; i < a.length; i++) {
        if (a[i] !== b[i]) throw new Error(`${message}: byte ${i}: ${a[i]} != ${b[i]}`);
    }
}
function makeSource(normalized) {
    const canvas = document.createElement("canvas");
    canvas.width = 240;
    canvas.height = 64;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#222";
    ctx.fillRect(0, 0, 240, 64);
    for (const [color, x, y, disparity] of [
        ["#f00", 116, 4, 8], ["#0f0", 116, 24, 4], ["#00f", 116, 44, 0]
    ]) {
        ctx.fillStyle = color;
        ctx.fillRect(x - normalized * disparity, y, 8, 8);
    }
    return canvas;
}
function sourceFile(canvas, index) {
    const bytes = atob(canvas.toDataURL("image/png").split(",")[1]);
    const data = Uint8Array.from(bytes, c => c.charCodeAt(0));
    return new File([data], `frame${String(index).padStart(3, "0")}.png`, { type: "image/png" });
}
function expectedQuilt(sources, cols, rows, sections, sec, focus, geometry = {}) {
    const { width = 64, height = 64, cropY = 0, cropX = (240 - sections * width) / 2,
        outputHeight = height, scale = 1, pad = false } = geometry;
    const tileWidth = Math.round(width * scale);
    const tileHeight = Math.round(outputHeight * scale);
    const canvas = document.createElement("canvas");
    canvas.width = cols * tileWidth;
    canvas.height = rows * tileHeight;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (let index = 0; index < sources.length; index++) {
        const n = sources.length === 1 ? 0 : (index - (sources.length - 1) / 2) / ((sources.length - 1) / 2);
        const crop = document.createElement("canvas");
        crop.width = width;
        crop.height = outputHeight;
        const cropContext = crop.getContext("2d");
        if (pad) {
            cropContext.fillStyle = "#000";
            cropContext.fillRect(0, 0, width, outputHeight);
        }
        cropContext.drawImage(sources[index], cropX + sec * width - n * focus * width, cropY,
            width, height, 0, pad ? Math.round((outputHeight - height) / 2) : 0, width, height);
        ctx.drawImage(crop, 0, 0, width, outputHeight, (index % cols) * tileWidth,
            (rows - 1 - Math.floor(index / cols)) * tileHeight, tileWidth, tileHeight);
    }
    return canvas;
}
function tile(canvas, index, cols, rows) {
    const copy = document.createElement("canvas");
    copy.width = canvas.width / cols;
    copy.height = canvas.height / rows;
    copy.getContext("2d").drawImage(canvas, index % cols * copy.width,
        (rows - 1 - Math.floor(index / cols)) * copy.height,
        copy.width, copy.height, 0, 0, copy.width, copy.height);
    return copy;
}
function markerX(canvas, y, channel) {
    const data = pixels(canvas);
    let sum = 0, count = 0;
    for (let x = 0; x < canvas.width; x++) {
        const p = (y * canvas.width + x) * 4;
        if (data[p + channel] > 200 && data[p + (channel + 1) % 3] < 60) {
            sum += x;
            count++;
        }
    }
    check(count > 0, "marker not found");
    return sum / count;
}

iframe.addEventListener("load", async () => {
    try {
        const win = iframe.contentWindow;
        const doc = iframe.contentDocument;
        let downloaded;
        const createURL = win.URL.createObjectURL.bind(win.URL);
        const blobs = new Map();
        win.URL.createObjectURL = blob => {
            const url = createURL(blob);
            blobs.set(url, blob);
            return url;
        };
        win.HTMLAnchorElement.prototype.click = function () {
            downloaded = { name: this.download, blob: blobs.get(this.href) };
        };
        const set = (id, value) => { doc.getElementById(id).value = String(value); };
        let cases = 0;

        async function run(cols, rows, sections, focus, inverted, options = {}) {
            const count = cols * rows;
            const sources = Array.from({ length: count }, (_, i) =>
                makeSource(count === 1 ? 0 : (i - (count - 1) / 2) / ((count - 1) / 2)));
            const transfer = new DataTransfer();
            for (let i = 0; i < count; i++) {
                transfer.items.add(sourceFile(sources[inverted ? i : count - 1 - i], i));
            }
            set("cols", cols); set("rows", rows); set("sections", sections);
            set("scale", options.scale ?? 1); set("deviceW", options.deviceW ?? 1);
            set("deviceH", 1); set("focus", focus);
            set("singleWideZoom", options.wideZoom ?? 0); set("zoomAnchor", options.anchor ?? 0.5);
            doc.getElementById("invertOrder").checked = inverted;
            const input = doc.getElementById("fileInput");
            input.files = transfer.files;
            input.dispatchEvent(new Event("change"));
            doc.getElementById("generateBtn").click();
            for (let i = 0; i < 1000 && doc.getElementById("output").hidden; i++) await wait(10);
            check(!doc.getElementById("output").hidden, "generation timed out");
            const outputs = [...doc.querySelectorAll(".output-section")];
            check(outputs.length === sections, "wrong number of sections");
            for (let sec = 0; sec < sections; sec++) {
                const quilt = outputs[sec].querySelector(".quilt-preview");
                const expected = expectedQuilt(sources, cols, rows, sections, sec, focus, options.geometry);
                equalPixels(quilt, expected, `quilt ${cols}x${rows} sec ${sec} focus ${focus} invert ${inverted}`);
                const comparison = outputs[sec].querySelector(".focus-preview");
                const slider = comparison.querySelector("input");
                const previews = comparison.querySelectorAll("figure canvas");
                for (const index of [0, Math.floor((count - 1) / 2), count - 1]) {
                    slider.value = index;
                    slider.dispatchEvent(new Event("input"));
                    equalPixels(previews[0], tile(expectedQuilt(sources, cols, rows, sections, sec, 0, options.geometry), index, cols, rows), "baseline preview");
                    equalPixels(previews[1], tile(expected, index, cols, rows), "adjusted preview");
                }
                downloaded = null;
                outputs[sec].querySelector(".download-btn").click();
                for (let i = 0; i < 1000 && !downloaded; i++) await wait(10);
                check(downloaded && downloaded.blob, "PNG download missing");
                const suffix = sections > 1 ? `_s${sec + 1}of${sections}` : "";
                check(downloaded.name === `frame000${suffix}_qs${cols}x${rows}a${options.aspect ?? "1.0000"}.png`, `bad filename ${downloaded.name}`);
                const bitmap = await createImageBitmap(downloaded.blob);
                const png = document.createElement("canvas");
                png.width = bitmap.width; png.height = bitmap.height;
                png.getContext("2d").drawImage(bitmap, 0, 0);
                equalPixels(png, expected, "exported PNG");
                bitmap.close();
            }
            cases++;
            return outputs[0].querySelector(".quilt-preview");
        }

        const zero = await run(5, 1, 1, 0, false);
        const zeroTiles = [0, 1, 2, 3, 4].map(i => tile(zero, i, 5, 1));
        const positive = await run(5, 1, 1, 0.125, false);
        const positiveTiles = [0, 1, 2, 3, 4].map(i => tile(positive, i, 5, 1));
        const negative = await run(5, 1, 1, -0.125, false);
        const negativeTiles = [0, 1, 2, 3, 4].map(i => tile(negative, i, 5, 1));
        equalPixels(zeroTiles[2], positiveTiles[2], "center positive");
        equalPixels(zeroTiles[2], negativeTiles[2], "center negative");
        for (let i = 0; i < 5; i++) {
            const shift = (i - 2) * 4;
            for (const [y, channel] of [[7, 0], [27, 1], [47, 2]]) {
                const original = markerX(zeroTiles[i], y, channel);
                check(markerX(positiveTiles[i], y, channel) - original === shift, "positive offsets must be linear");
                check(markerX(negativeTiles[i], y, channel) - original === -shift, "negative offsets must be linear");
            }
        }
        check(markerX(positiveTiles[0], 7, 0) === markerX(positiveTiles[4], 7, 0), "positive focus should converge foreground");
        check(markerX(negativeTiles[0], 7, 0) - markerX(negativeTiles[4], 7, 0) === 32, "negative focus should increase foreground disparity");
        check(markerX(zeroTiles[0], 7, 0) - markerX(zeroTiles[4], 7, 0) === 16, "zero foreground disparity");
        for (const sections of [1, 2, 3]) {
            for (const inverted of [false, true]) await run(8, 6, sections, 0.125, inverted);
        }
        await run(11, 6, 3, -0.125, false);
        await run(11, 6, 2, 0.125, true);
        await run(1, 1, 1, 0.5, false);
        await run(5, 1, 3, 0.125, true, {
            deviceW: 2, anchor: 0.75, aspect: "2.0000",
            geometry: { width: 80, height: 40, cropX: 0, cropY: 18 }
        });
        await run(5, 1, 1, -0.125, false, {
            wideZoom: 0.5, scale: 0.5,
            geometry: { width: 152, height: 64, cropX: 44, outputHeight: 152, scale: 0.5, pad: true }
        });

        const comparison = doc.querySelector(".focus-preview");
        const viewpoint = comparison.querySelector("input");
        const play = comparison.querySelector("button");
        viewpoint.value = "0";
        viewpoint.dispatchEvent(new Event("input"));
        play.click();
        await wait(250);
        play.click();
        check(Number(viewpoint.value) > 0 && play.textContent === "Play sweep", "preview sweep and pause");

        const range = doc.getElementById("focusRange");
        const number = doc.getElementById("focus");
        range.value = "-0.123"; range.dispatchEvent(new Event("input"));
        check(number.value === "-0.123", "slider sync");
        number.value = "0.234"; number.dispatchEvent(new Event("input"));
        check(range.value === "0.234", "number sync");
        doc.getElementById("resetFocus").click();
        check(number.value === "0" && Number(range.value) === 0, "reset focus");
        result.textContent = `PASS: ${cases} synthetic quilt scenarios; PNGs and previews match pixel-for-pixel`;
    } catch (error) {
        result.textContent = `FAIL: ${error.stack || error.message}`;
    }
});

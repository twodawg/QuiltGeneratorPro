(function () {
    "use strict";

    const dropzone = document.getElementById("dropzone");
    const fileInput = document.getElementById("fileInput");
    const fileInfo = document.getElementById("fileInfo");
    const fileCount = document.getElementById("fileCount");
    const selectedCount = document.getElementById("selectedCount");
    const generateBtn = document.getElementById("generateBtn");
    const progress = document.getElementById("progress");
    const progressFill = document.getElementById("progressFill");
    const progressText = document.getElementById("progressText");
    const output = document.getElementById("output");
    const outputSections = document.getElementById("outputSections");
    const singleWideZoom = document.getElementById("singleWideZoom");
    const singleWideZoomLabel = document.getElementById("singleWideZoomLabel");
    const zoomAnchor = document.getElementById("zoomAnchor");
    const zoomAnchorLabel = document.getElementById("zoomAnchorLabel");
    const zoomAnchorIndicator = document.getElementById("zoomAnchorIndicator");
    const zoomAnchorImage = document.getElementById("zoomAnchorImage");
    const focusInput = document.getElementById("focus");
    const focusRange = document.getElementById("focusRange");

    let loadedFiles = []; // sorted File objects
    let folderName = ""; // folder name from selected folder
    let previewObjectUrl = "";
    let previewTimers = [];

    // --- Help toggle ---
    const helpToggle = document.querySelector(".help-toggle");
    const helpPanel = document.getElementById("sectionsHelp");
    helpToggle.addEventListener("click", () => {
        const expanded = helpToggle.getAttribute("aria-expanded") === "true";
        helpToggle.setAttribute("aria-expanded", !expanded);
        helpPanel.hidden = expanded;
    });

    // --- File handling ---

    dropzone.addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", () => handleFiles(fileInput.files));

    function handleFiles(fileList) {
        const files = Array.from(fileList).filter((f) => f.type.startsWith("image/"));
        if (files.length === 0) return;
        files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
        loadedFiles = files;
    
        // Extract folder name from webkitRelativePath
        if (files[0].webkitRelativePath) {
            const pathParts = files[0].webkitRelativePath.split("/");
            folderName = pathParts[0];
        }

        updateZoomAnchorPreviewImage(files[0]);
    
        updateFileInfo();
        generateBtn.disabled = false;
    }

    function updateZoomAnchorPreviewImage(file) {
        if (previewObjectUrl) {
            URL.revokeObjectURL(previewObjectUrl);
            previewObjectUrl = "";
        }
        previewObjectUrl = URL.createObjectURL(file);
        zoomAnchorImage.src = previewObjectUrl;
        zoomAnchorImage.classList.add("has-image");
    }

    function updateFileInfo() {
        const cols = getInt("cols");
        const rows = getInt("rows");
        const needed = cols * rows;
        fileCount.textContent = loadedFiles.length;
        selectedCount.textContent = `(${needed} will be used in the quilt)`;
        fileInfo.hidden = false;
    }

    // --- Settings helpers ---

    function getInt(id) { return parseInt(document.getElementById(id).value, 10); }
    function getFloat(id) { return parseFloat(document.getElementById(id).value); }

    function updateSingleWideZoomUI() {
        const value = Number(singleWideZoom.value);
        const label = value <= 0 ? "Off" : value < 0.5 ? "Light" : value < 1 ? "Strong" : "Max Width";
        singleWideZoomLabel.textContent = `${label} (${value.toFixed(2)})`;
    }

    function updateZoomAnchorUI() {
        const value = Number(zoomAnchor.value);
        const labels = ["Top", "Upper", "Center", "Lower", "Bottom"];
        const idx = Math.min(4, Math.max(0, Math.round(value * 4)));
        zoomAnchorLabel.textContent = `${labels[idx]} (${value.toFixed(2)})`;
        zoomAnchorIndicator.style.top = `${value * 100}%`;
    }

    document.getElementById("cols").addEventListener("input", updateFileInfo);
    document.getElementById("rows").addEventListener("input", updateFileInfo);
    singleWideZoom.addEventListener("input", updateSingleWideZoomUI);
    updateSingleWideZoomUI();
    zoomAnchor.addEventListener("input", updateZoomAnchorUI);
    updateZoomAnchorUI();
    focusRange.addEventListener("input", () => { focusInput.value = focusRange.value; });
    focusInput.addEventListener("input", () => {
        if (focusInput.value !== "" && Number.isFinite(Number(focusInput.value))) {
            focusRange.value = focusInput.value;
        }
    });
    document.getElementById("resetFocus").addEventListener("click", () => {
        focusInput.value = "0";
        focusRange.value = "0";
    });

    // --- Generate ---

    generateBtn.addEventListener("click", generate);

    async function generate() {
        const cols = getInt("cols");
        const rows = getInt("rows");
        const scale = getFloat("scale");
        const sections = getInt("sections");
        const deviceW = getFloat("deviceW");
        const deviceH = getFloat("deviceH");
        const focus = getFloat("focus");
        const wideZoomAmount = Number(singleWideZoom.value);
        const zoomAnchorY = Number(zoomAnchor.value);
        const invertOrder = document.getElementById("invertOrder").checked;
        const totalNeeded = cols * rows;

        if (sections < 1 || sections > 3) {
            alert("Sections must be 1, 2, or 3.");
            return;
        }
        if (!Number.isFinite(focus) || focus < -0.5 || focus > 0.5) {
            alert("Enter a focus adjustment between -0.5 and 0.5.");
            return;
        }
        if (loadedFiles.length < totalNeeded) {
            alert(`Need at least ${totalNeeded} images (cols×rows). You have ${loadedFiles.length}.`);
            return;
        }

        generateBtn.disabled = true;
        progress.hidden = false;
        output.hidden = true;
        previewTimers.forEach(clearInterval);
        previewTimers = [];
        outputSections.innerHTML = "";
        setProgress(0, "Loading images...");

        try {
            // Select evenly distributed frames
            const step = Math.floor(loadedFiles.length / totalNeeded);
            const selectedFiles = new Array(totalNeeded);
            for (let i = 0; i < totalNeeded; i++) {
                const idx = invertOrder ? i : totalNeeded - 1 - i;
                selectedFiles[idx] = {
                    file: loadedFiles[i * step]
                };
            }

            // Rearrange into quilt order (rows bottom-up for Looking Glass)
            const quiltFiles = new Array(totalNeeded);
            for (let r = 0; r < rows; r++) {
                for (let c = 0; c < cols; c++) {
                    const sourceIndex = r * cols + c;
                    const targetIndex = (rows - 1 - r) * cols + c;
                    quiltFiles[targetIndex] = selectedFiles[sourceIndex];
                }
            }

            // Load images
            const images = [];
            for (let i = 0; i < totalNeeded; i++) {
                setProgress((i / totalNeeded) * 50, `Loading image ${i + 1}/${totalNeeded}...`);
                images.push({
                    image: await loadImage(quiltFiles[i].file),
                    viewIndex: (rows - 1 - Math.floor(i / cols)) * cols + i % cols
                });
            }

            const imgW = images[0].image.width;
            const imgH = images[0].image.height;

            // Compute section crop geometry
            let secW = Math.round((deviceW / deviceH) * imgH);
            let totalCropW = sections * secW;
            let cropOffsetX = Math.round((imgW - totalCropW) / 2);
            let cropY = 0;
            let croppedImgH = imgH;
            let outputSectionH = croppedImgH;
            let useWideLetterbox = false;
            let warnings = [];

            if (cropOffsetX < 0) {
                const zoomFactor = imgW / totalCropW;
                croppedImgH = Math.round(imgH * zoomFactor);
                cropY = Math.round((imgH - croppedImgH) * zoomAnchorY);
                secW = Math.round((deviceW / deviceH) * croppedImgH);
                totalCropW = sections * secW;
                cropOffsetX = Math.round((imgW - totalCropW) / 2);
                warnings.push(`Source ${imgW}×${imgH} too narrow — auto zoom-out factor ${zoomFactor.toFixed(3)}, framing ${zoomAnchorY.toFixed(2)}, cropping to ${imgW}×${croppedImgH}`);
            }

            // Optional manual zoom-out for wide frames on a single display.
            if (sections === 1 && cropOffsetX > 0 && wideZoomAmount > 0) {
                const targetSecW = Math.round(secW + (imgW - secW) * wideZoomAmount);
                secW = targetSecW;
                cropOffsetX = Math.round((imgW - secW) / 2);
                cropY = 0;
                croppedImgH = imgH;
                outputSectionH = Math.round(secW * (deviceH / deviceW));
                useWideLetterbox = outputSectionH > imgH;
                warnings.push(`Single-display wide zoom-out ${wideZoomAmount.toFixed(2)} — preserving more horizontal content with top/bottom letterbox.`);
            }

            // Generate each section
            for (let sec = 0; sec < sections; sec++) {
                setProgress(50 + (sec / sections) * 50, `Rendering section ${sec + 1}/${sections}...`);

                function renderSection(image, viewIndex, focusAmount) {
                    const normalizedView = totalNeeded === 1 ? 0 :
                        (viewIndex - (totalNeeded - 1) / 2) / ((totalNeeded - 1) / 2);
                    const sectionX = cropOffsetX + sec * secW - normalizedView * focusAmount * secW;
                    return useWideLetterbox
                        ? cropImageWithVerticalPad(image, sectionX, secW, outputSectionH)
                        : cropImage(image, sectionX, cropY, secW, croppedImgH);
                }

                const sectionImages = images.map(({ image, viewIndex }) => renderSection(image, viewIndex, focus));

                const asp = secW / (useWideLetterbox ? outputSectionH : croppedImgH);
                const quiltCanvas = createQuiltImage(sectionImages, cols, rows, scale);

                // Build output filename
                const baseName = folderName || getBaseName(loadedFiles[0].name);
                const sectionSuffix = sections > 1 ? `_s${sec + 1}of${sections}` : "";
                const filename = `${baseName}${sectionSuffix}_qs${cols}x${rows}a${asp.toFixed(4)}.png`;

                const baselinePreviews = new Array(totalNeeded);
                const tileWidth = quiltCanvas.width / cols;
                const tileHeight = quiltCanvas.height / rows;
                const previewWidth = Math.min(240, tileWidth);
                const previewHeight = Math.max(1, Math.round(previewWidth * tileHeight / tileWidth));
                images.forEach(({ image, viewIndex }, index) => {
                    const baseline = focus === 0 ? sectionImages[index] : renderSection(image, viewIndex, 0);
                    const scaled = document.createElement("canvas");
                    scaled.width = tileWidth;
                    scaled.height = tileHeight;
                    const scaledContext = scaled.getContext("2d");
                    scaledContext.fillStyle = "#000";
                    scaledContext.fillRect(0, 0, tileWidth, tileHeight);
                    scaledContext.drawImage(baseline, 0, 0, tileWidth, tileHeight);
                    const thumbnail = document.createElement("canvas");
                    thumbnail.width = previewWidth;
                    thumbnail.height = previewHeight;
                    thumbnail.getContext("2d").drawImage(scaled, 0, 0, previewWidth, previewHeight);
                    baselinePreviews[viewIndex] = thumbnail;
                    scaled.width = 0;
                    if (focus !== 0) baseline.width = 0;
                });
                addOutputSection(quiltCanvas, filename, asp, sec + 1, sections, warnings,
                    baselinePreviews, cols, rows, focus);

                // Clean up section canvases
                sectionImages.forEach((c) => c.remove && c.remove());
            }

            setProgress(100, "Done!");
            output.hidden = false;
        } catch (err) {
            alert("Error: " + err.message);
            console.error(err);
        } finally {
            generateBtn.disabled = false;
            setTimeout(() => { progress.hidden = true; }, 2000);
        }
    }

    // --- Image utilities ---

    function getBaseName(filename) {
        return filename.replace(/\.[^.]+$/, '');
    }

    function loadImage(file) {
        return new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => {
                URL.revokeObjectURL(img.src);
                resolve(img);
            };
            img.onerror = () => reject(new Error(`Failed to load: ${file.name}`));
            img.src = URL.createObjectURL(file);
        });
    }

    function cropImage(img, x, y, w, h) {
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, x, y, w, h, 0, 0, w, h);
        return canvas;
    }

    function cropImageWithVerticalPad(img, x, w, outputH) {
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = outputH;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, w, outputH);

        const drawY = Math.round((outputH - img.height) / 2);
        ctx.drawImage(img, x, 0, w, img.height, 0, drawY, w, img.height);
        return canvas;
    }

    function createQuiltImage(images, columns, rows, scaleFactor) {
        const imageWidth = Math.round(images[0].width * scaleFactor);
        const imageHeight = Math.round(images[0].height * scaleFactor);
        const quiltWidth = columns * imageWidth;
        const quiltHeight = rows * imageHeight;

        const canvas = document.createElement("canvas");
        canvas.width = quiltWidth;
        canvas.height = quiltHeight;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, quiltWidth, quiltHeight);

        for (let i = 0; i < images.length; i++) {
            const x = (i % columns) * imageWidth;
            const y = Math.floor(i / columns) * imageHeight;
            ctx.drawImage(images[i], 0, 0, images[i].width, images[i].height, x, y, imageWidth, imageHeight);
        }

        return canvas;
    }

    // --- UI helpers ---

    function setProgress(pct, text) {
        progressFill.style.width = pct + "%";
        progressText.textContent = text;
    }

    function addOutputSection(canvas, filename, aspect, secNum, secTotal, warnings, baselines, cols, rows, focus) {
        const section = document.createElement("div");
        section.className = "output-section";

        let warningHtml = "";
        if (warnings.length > 0 && secNum === 1) {
            warningHtml = warnings.map((w) => `<div class="warning">${w}</div>`).join("");
        }

        section.innerHTML = `
            <h3>Section ${secNum}/${secTotal}</h3>
            ${warningHtml}
            <div class="meta">Aspect: ${aspect.toFixed(4)} | Size: ${canvas.width}×${canvas.height} | File: ${filename}</div>
        `;

        // Append preview canvas
        const preview = document.createElement("canvas");
        preview.className = "quilt-preview";
        preview.width = canvas.width;
        preview.height = canvas.height;
        preview.getContext("2d").drawImage(canvas, 0, 0);
        section.appendChild(preview);

        const comparison = document.createElement("div");
        comparison.className = "focus-preview";
        comparison.innerHTML = `
            <h3>Focus comparison</h3>
            <div class="focus-preview-grid">
                <figure><figcaption>Original (0)</figcaption></figure>
                <figure><figcaption>Exported (${focus})</figcaption></figure>
            </div>
            <div class="focus-preview-label"></div>
            <input type="range" min="0" max="${baselines.length - 1}" step="1" value="${Math.floor((baselines.length - 1) / 2)}" aria-label="Preview viewpoint">
            <button type="button">Play sweep</button>
        `;
        const figures = comparison.querySelectorAll("figure");
        const original = document.createElement("canvas");
        const adjusted = document.createElement("canvas");
        original.width = adjusted.width = baselines[0].width;
        original.height = adjusted.height = baselines[0].height;
        figures[0].appendChild(original);
        figures[1].appendChild(adjusted);
        const slider = comparison.querySelector("input");
        const label = comparison.querySelector(".focus-preview-label");
        const play = comparison.querySelector("button");
        let timer = null;
        function drawView() {
            const index = Number(slider.value);
            const tileWidth = canvas.width / cols;
            const tileHeight = canvas.height / rows;
            original.getContext("2d").drawImage(baselines[index], 0, 0);
            adjusted.getContext("2d").drawImage(canvas,
                (index % cols) * tileWidth, (rows - 1 - Math.floor(index / cols)) * tileHeight,
                tileWidth, tileHeight, 0, 0, adjusted.width, adjusted.height);
            label.textContent = `View ${index + 1} of ${baselines.length} (quilt order)`;
        }
        slider.addEventListener("input", drawView);
        play.addEventListener("click", () => {
            if (timer !== null) {
                clearInterval(timer);
                timer = null;
                play.textContent = "Play sweep";
            } else {
                timer = setInterval(() => {
                    slider.value = (Number(slider.value) + 1) % baselines.length;
                    drawView();
                }, 100);
                previewTimers.push(timer);
                play.textContent = "Pause sweep";
            }
        });
        drawView();
        section.appendChild(comparison);

        // Download button
        const btn = document.createElement("button");
        btn.className = "download-btn";
        btn.textContent = "Download PNG";
        btn.addEventListener("click", () => {
            canvas.toBlob((blob) => {
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = filename;
                a.click();
                URL.revokeObjectURL(url);
            }, "image/png");
        });
        section.appendChild(btn);

        outputSections.appendChild(section);
    }
})();

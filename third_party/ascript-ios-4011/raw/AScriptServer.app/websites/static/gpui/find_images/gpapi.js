var api;
var gp;
var task = { params: "" };

// Image list: [{name, dataUrl, saved, serverPath}]
var imageList = [];
var currentRect = null; // [l, t, r, b] from parent on_rect
var editingIndex = -1;
var eraserMode = false;
var eraserSize = 10;
var isErasing = false;
var editorZoom = 1;
var edOffX = 0, edOffY = 0; // pan offset
var edMode = null; // null, 'panning', 'drawing', 'erasing', 'resizing', 'moving'
var edActiveHandle = null; // 'nw','n','ne','e','se','s','sw','w'
var edStartX = 0, edStartY = 0;
var edSelBox = { x: 0, y: 0, w: 0, h: 0 }; // selection in canvas pixels
var undoStack = [];
var redoStack = [];
var MAX_UNDO = 30;
var pendingNewImage = null; // temp image waiting for editor confirm

function on_load(p_gp, gp_api) {
    gp = p_gp;
    api = gp_api;
    bindEvents();
    loadModules();
    genCode();
    on_rect(api.image.get_rect());
}

// --- Events ---

function bindEvents() {
    // Selection preview is updated via on_rect callback from parent

    // Add selection as template — open editor first, only add to list on confirm
    // 编辑并添加：打开编辑器处理后再加入模板
    $("#btn_edit_selection").click(function () {
        var crop = cropSelection();
        if (!crop) return;
        var name = "img_" + Date.now() + ".png";
        pendingNewImage = { name: name, dataUrl: crop.dataUrl, saved: false, serverPath: "", width: crop.w, height: crop.h };
        openEditorForNew(pendingNewImage);
        // 清空主预览图选区
        try { window.parent.clearSelection(); } catch(e) {}
    });

    // 直接添加：裁剪选区直接作为模板
    $("#btn_add_selection").click(function () {
        var crop = cropSelection();
        if (!crop) return;
        var name = "img_" + Date.now() + ".png";
        imageList.push({ name: name, dataUrl: crop.dataUrl, saved: false, serverPath: "", width: crop.w, height: crop.h });
        renderImageList();
        // 清空搜索范围
        on_rect(null);
        genCode();
        // 清空主预览图选区
        try { window.parent.clearSelection(); } catch(e) {}
    });

    // Import from PC (file input)
    $("#btn_import_pc").click(function () {
        $("#file_input").trigger("click");
    });

    $("#file_input").on("change", function (e) {
        var file = e.target.files[0];
        if (!file) return;
        if (isDuplicate(file.name)) { alert("同名图片 " + file.name + " 已存在"); $(this).val(""); return; }
        var reader = new FileReader();
        reader.onload = function (ev) {
            var img = new Image();
            img.onload = function () {
                imageList.push({ name: file.name, dataUrl: ev.target.result, saved: false, serverPath: "", width: img.width, height: img.height });
                renderImageList();
                genCode();
            };
            img.src = ev.target.result;
        };
        reader.readAsDataURL(file);
        $(this).val("");
    });

    // Import from phone (browse device directory)
    $("#btn_import_phone").click(function () {
        var imgDir = "~/data/";
        try {
            var modIdx = parseInt($("#cfg_module").val()) || 0;
            if (api.module && api.module.all && api.module.all[modIdx]) {
                imgDir = api.module.all[modIdx].path + "/res/img/";
            }
        } catch (e) { }

        browsePhoneDir(imgDir);
    });

    $("#btn_clear_imgs").click(function () {
        imageList = [];
        renderImageList();
        genCode();
    });

    // Config changes
    $("#cfg_rect, #cfg_confidence, #cfg_rgb, #cfg_ori, #cfg_maxcnt, #cfg_method, #cfg_scale_min, #cfg_scale_max, #cfg_fast").on("change input", genCode);

    // 跨分辨率模式切换
    $("#cfg_method").on("change", function () {
        var v = $(this).val();
        $("#btn_cross_test").toggle(v === "scale");
        if (v === "scale") {
            $("#cfg_scale_min, #cfg_scale_max, #cfg_scale_sep").show();
        } else {
            $("#cfg_scale_min, #cfg_scale_max, #cfg_scale_sep").hide();
        }
        genCode();
    });

    // Test
    $("#btn_test").click(runTest);
    $("#btn_cross_test").click(runCrossResTest);

    // Submit to GP
    $("#btn_submit").click(function () {
        genCode();
        api.strack.add(task);
    });

    // Save target toggle — show/hide the right input + update code
    $("#cfg_save_target").on("change", function () {
        var v = $(this).val();
        $("[data-target]").hide();
        $("[data-target='" + v + "']").show();
        if (v === "phone") {
            var path = "~/data/";
            try {
                var modIdx = parseInt($("#cfg_module").val()) || 0;
                if (api.module && api.module.all && api.module.all[modIdx]) {
                    path = api.module.all[modIdx].path + "/res/img/";
                }
            } catch (e) { }
            if (!$("#cfg_phone_path").val()) $("#cfg_phone_path").val(path);
        }
        genCode();
    });

    // Module / phone path change → update code
    $("#cfg_module").on("change", genCode);
    $("#cfg_phone_path").on("change input", genCode);

    // Save
    $("#btn_save").click(function () {
        var target = $("#cfg_save_target").val();
        if (target === "pc") saveToPC();
        else if (target === "phone") saveToPhone();
        else saveToModule();
    });

    // Clear results
    $("#btn_clear_res").click(function () {
        $("#res_list").html('<div class="empty-hint">已清空</div>');
        $("#res_count").text("0");
        try { window.parent.gpapi.marks.rect.clear(); } catch (e) { }
    });

    // Copy code
    $("#btn_copy").click(function () {
        var unsaved = imageList.filter(function(img) { return !img.saved; });
        if (unsaved.length > 0) {
            alert("请先保存图片到工程或手机，否则代码中的图片路径无效。");
            return;
        }
        var code = $("#code_display").text();
        copyText(code);
        var btn = $(this);
        btn.html('<i class="bi bi-check" style="margin-right:3px; color:#5cc9a7;"></i>Copied');
        setTimeout(function () { btn.html('<i class="bi bi-clipboard" style="margin-right:3px;"></i>COPY'); }, 1500);
    });

    // Editor buttons
    $("#btn_bg_remove").click(function () { saveUndo(); smartRemoveBg(); });
    $("#btn_auto_trim").click(function () { autoTrimTransparent(); });
    $("#btn_eraser").click(function () {
        eraserMode = !eraserMode;
        $(this).toggleClass("active", eraserMode);
        syncEraserUI();
        if (!eraserMode) $("#ed_eraser_cursor").hide();
    });

    $("#eraser_size_slider").on("input", function () {
        eraserSize = parseInt($(this).val());
        syncEraserUI();
        var cur = document.getElementById("ed_eraser_cursor");
        if (cur && cur.style.display !== "none") {
            cur.style.width = eraserSize + "px";
            cur.style.height = eraserSize + "px";
        }
    });
    $("#btn_crop_tool").click(function () {
        if (edSelBox.w < 3 || edSelBox.h < 3) return;
        applyCrop(edSelBox.x, edSelBox.y, edSelBox.w, edSelBox.h);
    });
    $("#btn_undo").click(editorUndo);
    $("#btn_redo").click(editorRedo);
    $("#btn_reset_img").click(editorReset);
    $("#btn_editor_cancel").click(closeEditor);
    $("#btn_editor_save").click(confirmEditor);

    // Editor canvas events — copied from img_view.js pattern exactly
    var edWrap = document.getElementById("editor_canvas_wrap");

    // --- Zoom: wheel ---
    edWrap.addEventListener("wheel", function (e) {
        if (!$("#editor_overlay").hasClass("active")) return;
        e.preventDefault();

        if (eraserMode && !e.ctrlKey) {
            eraserSize = Math.max(1, Math.min(80, eraserSize + (e.deltaY > 0 ? -2 : 2)));
            syncEraserUI();
            var cur = document.getElementById("ed_eraser_cursor");
            if (cur && cur.style.display !== "none") {
                cur.style.width = eraserSize + "px";
                cur.style.height = eraserSize + "px";
            }
            return;
        }

        var zoomSpeed = 0.1;
        var delta = e.deltaY > 0 ? 1 - zoomSpeed : 1 + zoomSpeed;
        var newZoom = editorZoom * delta;
        if (newZoom < 0.5 || newZoom > 30) return;

        var rect = edWrap.getBoundingClientRect();
        var c = edGetCoords(e); // canvas pixel coords before zoom
        editorZoom = newZoom;
        edOffX = (e.clientX - rect.left) - c.x * editorZoom;
        edOffY = (e.clientY - rect.top) - c.y * editorZoom;
        applyEditorTransform();
    });

    // --- Mouse down ---
    edWrap.addEventListener("mousedown", function (e) {
        e.preventDefault();
        var c = edGetCoords(e);

        // Right/middle click = pan
        if (e.button === 2 || e.button === 1) {
            edMode = 'panning';
            edStartX = e.clientX;
            edStartY = e.clientY;
            edWrap.classList.add('grabbing');
            return;
        }

        if (e.button !== 0) return;

        if (eraserMode) {
            edMode = 'erasing';
            saveUndo();
            eraseAtCoord(c.x, c.y);
        } else if (e.target && e.target.classList && e.target.classList.contains('ed-handle')) {
            // Clicked a resize handle
            edMode = 'resizing';
            edActiveHandle = e.target.id.replace('ed_h_', '');
            edStartX = c.x;
            edStartY = c.y;
        } else if (e.target && e.target.id === 'ed_selection') {
            // Clicked inside selection = move
            edMode = 'moving';
            edStartX = c.x;
            edStartY = c.y;
            edWrap.classList.add('grabbing');
        } else {
            // Draw new selection
            edMode = 'drawing';
            edSelBox = { x: c.x, y: c.y, w: 0, h: 0 };
            edStartX = c.x;
            edStartY = c.y;
            updateEdSelection();
        }
    });

    // --- Mouse move ---
    window.addEventListener("mousemove", function (e) {
        // Always update eraser cursor when in eraser mode (even without dragging)
        if (eraserMode && $("#editor_overlay").hasClass("active")) {
            var cc = edGetCoords(e);
            updateEraserCursor(cc.x, cc.y);
        }

        if (!edMode) return;

        if (edMode === 'panning') {
            edOffX += e.clientX - edStartX;
            edOffY += e.clientY - edStartY;
            edStartX = e.clientX;
            edStartY = e.clientY;
            applyEditorTransform();
            return;
        }

        var c = edGetCoords(e);
        var canvas = document.getElementById("editor_canvas");
        var W = canvas.width, H = canvas.height;

        if (edMode === 'erasing') {
            eraseAtCoord(c.x, c.y);
        } else if (edMode === 'drawing') {
            var endX = Math.max(0, Math.min(c.x, W));
            var endY = Math.max(0, Math.min(c.y, H));
            edSelBox.w = endX - edSelBox.x;
            edSelBox.h = endY - edSelBox.y;
        } else if (edMode === 'moving') {
            var dx = c.x - edStartX, dy = c.y - edStartY;
            var newX = edSelBox.x + dx;
            var newY = edSelBox.y + dy;
            if (newX < 0) newX = 0;
            else if (newX + edSelBox.w > W) newX = W - edSelBox.w;
            if (newY < 0) newY = 0;
            else if (newY + edSelBox.h > H) newY = H - edSelBox.h;
            edSelBox.x = newX;
            edSelBox.y = newY;
            edStartX = c.x;
            edStartY = c.y;
        } else if (edMode === 'resizing') {
            var h = edActiveHandle;
            if (h.includes('e')) edSelBox.w = Math.max(0, Math.min(c.x, W) - edSelBox.x);
            if (h.includes('w')) {
                var oldRight = edSelBox.x + edSelBox.w;
                edSelBox.x = Math.max(0, Math.min(c.x, oldRight));
                edSelBox.w = oldRight - edSelBox.x;
            }
            if (h.includes('s')) edSelBox.h = Math.max(0, Math.min(c.y, H) - edSelBox.y);
            if (h.includes('n')) {
                var oldBottom = edSelBox.y + edSelBox.h;
                edSelBox.y = Math.max(0, Math.min(c.y, oldBottom));
                edSelBox.h = oldBottom - edSelBox.y;
            }
            edStartX = c.x;
            edStartY = c.y;
        }
        updateEdSelection();
    });

    // --- Mouse up ---
    window.addEventListener("mouseup", function () {
        edWrap.classList.remove('grabbing');
        if (edMode && edMode !== 'panning') {
            if (edSelBox.w < 0) { edSelBox.x += edSelBox.w; edSelBox.w = Math.abs(edSelBox.w); }
            if (edSelBox.h < 0) { edSelBox.y += edSelBox.h; edSelBox.h = Math.abs(edSelBox.h); }
            updateEdSelection();
            updateCropButton();
        }
        edMode = null;
    });

    edWrap.addEventListener("contextmenu", function (e) { e.preventDefault(); });

    // Keyboard shortcuts
    $(document).on("keydown", function (e) {
        if (!$("#editor_overlay").hasClass("active")) return;
        if (e.ctrlKey && e.key === 'z') { e.preventDefault(); editorUndo(); }
        if (e.ctrlKey && e.key === 'y') { e.preventDefault(); editorRedo(); }
    });

    $.contextMenu({
        selector: "#code_display",
        trigger: 'right',
        items: { copy_all: { name: "复制代码", callback: function () {
            var unsaved = imageList.filter(function(img) { return !img.saved; });
            if (unsaved.length > 0) { alert("请先保存图片到工程或手机，否则代码中的图片路径无效。"); return; }
            copyText($("#code_display").text());
        } } }
    });
}

// --- Image list ---

function renderImageList() {
    var container = $("#img_list");
    container.empty();
    if (imageList.length === 0) {
        container.html('<div class="empty-hint">裁剪选区或导入图片</div>');
        genCode();
        return;
    }
    for (var i = 0; i < imageList.length; i++) {
        (function (idx) {
            var img = imageList[idx];
            var item = $('<div class="img-item">' +
                '<img class="img-thumb" src="' + img.dataUrl + '">' +
                '<span class="img-name" title="点击重命名">' + img.name + '</span>' +
                '<span class="img-size">' + img.width + 'x' + img.height + '</span>' +
                '<i class="bi bi-pencil img-edit" title="编辑(去背景/橡皮擦)"></i>' +
                '<i class="bi bi-x img-del" title="删除"></i>' +
                '</div>');

            item.find(".img-name").click(function (e) {
                e.stopPropagation();
                var newName = prompt("重命名", img.name);
                if (newName && newName.trim()) {
                    if (!newName.endsWith(".png")) newName += ".png";
                    imageList[idx].name = newName;
                    renderImageList();
                    genCode();
                }
            });

            item.find(".img-edit").click(function (e) {
                e.stopPropagation();
                openEditor(idx);
            });

            item.find(".img-del").click(function (e) {
                e.stopPropagation();
                imageList.splice(idx, 1);
                renderImageList();
                genCode();
            });

            container.append(item);
        })(i);
    }
    genCode();
}

// --- Editor ---

function openEditor(idx) {
    editingIndex = idx;
    $("#editor_filename").val(imageList[idx].name);
    _openEditorCommon(imageList[idx].dataUrl);
}

function _openEditorCommon(dataUrl) {
    eraserMode = false;
    edMode = null;
    edSelBox = { x: 0, y: 0, w: 0, h: 0 };
    undoStack = [];
    redoStack = [];
    originalImgData = null;
    $("#btn_eraser").removeClass("active");
    $("#eraser_size_label").text("");
    $("#ed_eraser_cursor").hide();
    $("#editor_overlay").addClass("active");
    updateCropButton();
    updateEdSelection();

    var canvas = document.getElementById("editor_canvas");
    var edCtx = canvas.getContext("2d");
    var img = new Image();
    img.onload = function () {
        canvas.width = img.width;
        canvas.height = img.height;
        edCtx.clearRect(0, 0, canvas.width, canvas.height);
        edCtx.drawImage(img, 0, 0);
        // Save original pixel data for bg removal (always from the initial image)
        originalImgData = edCtx.getImageData(0, 0, canvas.width, canvas.height);
        updateEditorSizeLabel();
        requestAnimationFrame(function () {
            requestAnimationFrame(editorFitCenter);
        });
    };
    img.src = dataUrl;
}

function editorFitCenter() {
    var canvas = document.getElementById("editor_canvas");
    var wrap = document.getElementById("editor_canvas_wrap");
    if (!canvas || !wrap) return;

    var ww = wrap.clientWidth;
    var wh = wrap.clientHeight;
    var cw = canvas.width;
    var ch = canvas.height;

    // If wrap isn't laid out yet, retry
    if (ww === 0 || wh === 0) {
        setTimeout(editorFitCenter, 100);
        return;
    }

    var fitScale = Math.min(ww * 0.85 / cw, wh * 0.85 / ch);
    editorZoom = Math.max(1, fitScale);
    edOffX = (ww - cw * editorZoom) / 2;
    edOffY = (wh - ch * editorZoom) / 2;
    applyEditorTransform();
}

function applyEditorTransform() {
    var t = document.getElementById("ed_transform");
    t.style.transform = "translate(" + edOffX + "px," + edOffY + "px) scale(" + editorZoom + ")";
    $("#editor_zoom_label").text(Math.round(editorZoom * 100) + "%");
}

// Exact same logic as img_view.js getImgCoords
function edGetCoords(e) {
    var rect = document.getElementById("editor_canvas_wrap").getBoundingClientRect();
    var canvas = document.getElementById("editor_canvas");
    var x = (e.clientX - rect.left - edOffX) / editorZoom;
    var y = (e.clientY - rect.top - edOffY) / editorZoom;
    return {
        x: Math.max(0, Math.min(Math.round(x), canvas.width)),
        y: Math.max(0, Math.min(Math.round(y), canvas.height))
    };
}

function updateEdSelection() {
    var sel = document.getElementById("ed_selection");
    var ux = edSelBox.w < 0 ? edSelBox.x + edSelBox.w : edSelBox.x;
    var uy = edSelBox.h < 0 ? edSelBox.y + edSelBox.h : edSelBox.y;
    var uw = Math.abs(edSelBox.w);
    var uh = Math.abs(edSelBox.h);

    var visible = uw >= 3 && uh >= 3;

    // Selection rect
    sel.style.display = visible ? "block" : "none";
    sel.style.left = ux + "px";
    sel.style.top = uy + "px";
    sel.style.width = uw + "px";
    sel.style.height = uh + "px";

    // 8 handles
    var hPos = {
        nw: [ux, uy], n: [ux + uw / 2, uy], ne: [ux + uw, uy],
        e: [ux + uw, uy + uh / 2], se: [ux + uw, uy + uh],
        s: [ux + uw / 2, uy + uh], sw: [ux, uy + uh], w: [ux, uy + uh / 2]
    };
    for (var id in hPos) {
        var h = document.getElementById('ed_h_' + id);
        if (h) {
            h.style.display = visible ? "block" : "none";
            h.style.left = hPos[id][0] + "px";
            h.style.top = hPos[id][1] + "px";
            // Scale handle size inversely with zoom so they stay visually consistent
            var invScale = 1 / editorZoom;
            var size = Math.max(6, 8 * invScale);
            h.style.width = size + "px";
            h.style.height = size + "px";
            h.style.borderWidth = Math.max(1, 1.5 * invScale) + "px";
        }
    }
}

function updateCropButton() {
    var btn = document.getElementById("btn_crop_tool");
    var hasSelection = edSelBox.w >= 3 && edSelBox.h >= 3;
    btn.disabled = !hasSelection;
    btn.style.opacity = hasSelection ? "1" : "0.3";
}

function openEditorForNew(imgObj) {
    editingIndex = -1;
    $("#editor_filename").val(imgObj.name);
    _openEditorCommon(imgObj.dataUrl);
}

function closeEditor() {
    editingIndex = -1;
    pendingNewImage = null; // discard pending if cancelled
    undoStack = [];
    redoStack = [];
    $("#editor_overlay").removeClass("active");
}

function confirmEditor() {
    var canvas = document.getElementById("editor_canvas");
    var dataUrl = canvas.toDataURL("image/png");
    var fileName = $("#editor_filename").val().trim() || "untitled.png";
    if (!fileName.endsWith(".png")) fileName += ".png";

    if (pendingNewImage) {
        pendingNewImage.name = fileName;
        pendingNewImage.dataUrl = dataUrl;
        pendingNewImage.width = canvas.width;
        pendingNewImage.height = canvas.height;
        imageList.push(pendingNewImage);
        pendingNewImage = null;
        editingIndex = -1;

        currentRect = null;
        $("#cfg_rect").val("");
        try { window.parent.clearSelection(); } catch (e) {}
        updateSelectionPreview();
    } else if (editingIndex >= 0) {
        imageList[editingIndex].name = fileName;
        imageList[editingIndex].dataUrl = dataUrl;
        imageList[editingIndex].width = canvas.width;
        imageList[editingIndex].height = canvas.height;
        imageList[editingIndex].saved = false;
    }

    undoStack = [];
    redoStack = [];
    $("#editor_overlay").removeClass("active");
    renderImageList();
    genCode();
}

// --- Undo / Redo ---

function saveUndo() {
    var canvas = document.getElementById("editor_canvas");
    var edCtx = canvas.getContext("2d");
    undoStack.push({
        data: edCtx.getImageData(0, 0, canvas.width, canvas.height),
        w: canvas.width,
        h: canvas.height
    });
    if (undoStack.length > MAX_UNDO) undoStack.shift();
    redoStack = [];
}

function editorUndo() {
    if (undoStack.length === 0) return;
    var canvas = document.getElementById("editor_canvas");
    var edCtx = canvas.getContext("2d");
    redoStack.push({
        data: edCtx.getImageData(0, 0, canvas.width, canvas.height),
        w: canvas.width,
        h: canvas.height
    });
    var snapshot = undoStack.pop();
    canvas.width = snapshot.w;
    canvas.height = snapshot.h;
    edCtx.putImageData(snapshot.data, 0, 0);
    updateEditorSizeLabel();
}

function editorRedo() {
    if (redoStack.length === 0) return;
    var canvas = document.getElementById("editor_canvas");
    var edCtx = canvas.getContext("2d");
    undoStack.push({
        data: edCtx.getImageData(0, 0, canvas.width, canvas.height),
        w: canvas.width,
        h: canvas.height
    });
    var snapshot = redoStack.pop();
    canvas.width = snapshot.w;
    canvas.height = snapshot.h;
    edCtx.putImageData(snapshot.data, 0, 0);
    updateEditorSizeLabel();
}

function editorReset() {
    // Reload the original image, discard all edits
    var dataUrl = null;
    if (pendingNewImage) {
        dataUrl = pendingNewImage.dataUrl;
    } else if (editingIndex >= 0) {
        dataUrl = imageList[editingIndex].dataUrl;
    }
    if (!dataUrl) return;

    var canvas = document.getElementById("editor_canvas");
    var edCtx = canvas.getContext("2d");
    saveUndo(); // save current state so user can undo the reset

    var img = new Image();
    img.onload = function () {
        canvas.width = img.width;
        canvas.height = img.height;
        edCtx.clearRect(0, 0, canvas.width, canvas.height);
        edCtx.drawImage(img, 0, 0);
        originalImgData = edCtx.getImageData(0, 0, canvas.width, canvas.height);
        edSelBox = { x: 0, y: 0, w: 0, h: 0 };
        updateEdSelection();
        updateCropButton();
        updateEditorSizeLabel();
    };
    img.src = dataUrl;
}

function updateEditorSizeLabel() {
    var canvas = document.getElementById("editor_canvas");
    if (canvas) {
        $("#editor_img_size").text(canvas.width + " x " + canvas.height);
    }
}

// --- Smart background removal ---

// Store original image data for repeated bg removal
var originalImgData = null;

function smartRemoveBg() {
    var canvas = document.getElementById("editor_canvas");
    var edCtx = canvas.getContext("2d");
    var w = canvas.width, h = canvas.height;

    var tolerance = parseInt($("#cfg_bg_tolerance").val()) || 30;

    // originalImgData is set when editor opens, always has the initial pixel data
    var origData = originalImgData.data;

    // Get 4 corner colors from original
    var corners = [
        [origData[0], origData[1], origData[2]],
        [origData[((w - 1)) * 4], origData[((w - 1)) * 4 + 1], origData[((w - 1)) * 4 + 2]],
        [origData[((h - 1) * w) * 4], origData[((h - 1) * w) * 4 + 1], origData[((h - 1) * w) * 4 + 2]],
        [origData[((h - 1) * w + w - 1) * 4], origData[((h - 1) * w + w - 1) * 4 + 1], origData[((h - 1) * w + w - 1) * 4 + 2]]
    ];
    var bgColor = corners[0];

    // Apply to current canvas (which may already have some transparency)
    var imgData = edCtx.getImageData(0, 0, w, h);
    var data = imgData.data;

    for (var i = 0; i < data.length; i += 4) {
        if (data[i + 3] === 0) continue;
        // Compare against original pixel color
        var oi = i; // same index in original
        if (Math.abs(origData[oi] - bgColor[0]) <= tolerance &&
            Math.abs(origData[oi + 1] - bgColor[1]) <= tolerance &&
            Math.abs(origData[oi + 2] - bgColor[2]) <= tolerance) {
            data[i + 3] = 0;
        }
    }

    edCtx.putImageData(imgData, 0, 0);
}

function autoTrimTransparent() {
    var canvas = document.getElementById("editor_canvas");
    var edCtx = canvas.getContext("2d");
    var w = canvas.width, h = canvas.height;
    var imgData = edCtx.getImageData(0, 0, w, h);
    var data = imgData.data;

    // Find bounding box of non-transparent pixels
    var minX = w, minY = h, maxX = -1, maxY = -1;
    for (var y = 0; y < h; y++) {
        for (var x = 0; x < w; x++) {
            if (data[(y * w + x) * 4 + 3] > 0) {
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
            }
        }
    }

    if (maxX < 0 || maxY < 0) { alert("图片全是透明的"); return; }

    var trimW = maxX - minX + 1;
    var trimH = maxY - minY + 1;

    if (trimW === w && trimH === h) { alert("没有可裁剪的透明边距"); return; }

    saveUndo();
    applyCrop(minX, minY, trimW, trimH);
}

function getPixel(data, w, x, y) {
    var idx = (y * w + x) * 4;
    return [data[idx], data[idx + 1], data[idx + 2], data[idx + 3]];
}

// --- Crop ---

function applyCrop(x, y, w, h) {
    var canvas = document.getElementById("editor_canvas");
    var edCtx = canvas.getContext("2d");
    saveUndo();

    var cropped = edCtx.getImageData(x, y, w, h);
    canvas.width = w;
    canvas.height = h;
    edCtx.putImageData(cropped, 0, 0);

    if (editingIndex >= 0) {
        imageList[editingIndex].width = w;
        imageList[editingIndex].height = h;
    }

    // Reset selection, update size, recenter
    edSelBox = { x: 0, y: 0, w: 0, h: 0 };
    originalImgData = edCtx.getImageData(0, 0, w, h);
    updateEdSelection();
    updateCropButton();
    updateEditorSizeLabel();

    var wrap = document.getElementById("editor_canvas_wrap");
    edOffX = (wrap.clientWidth - w * editorZoom) / 2;
    edOffY = (wrap.clientHeight - h * editorZoom) / 2;
    applyEditorTransform();
}

function syncEraserUI() {
    $("#eraser_size_label").text(eraserSize + "px");
    $("#eraser_size_slider").val(eraserSize);
}

// --- Eraser ---

function eraseAtCoord(cx, cy) {
    var canvas = document.getElementById("editor_canvas");
    var edCtx = canvas.getContext("2d");
    var r = Math.max(1, Math.round(eraserSize / 2));
    edCtx.clearRect(cx - r, cy - r, eraserSize, eraserSize);
}

function updateEraserCursor(cx, cy) {
    var cur = document.getElementById("ed_eraser_cursor");
    if (!cur) return;
    if (!eraserMode) { cur.style.display = "none"; return; }
    cur.style.display = "block";
    cur.style.left = cx + "px";
    cur.style.top = cy + "px";
    cur.style.width = eraserSize + "px";
    cur.style.height = eraserSize + "px";
    cur.style.transform = "translate(-50%, -50%)";
}

// --- Modules ---

function loadModules() {
    try {
        api.module.get_all(function (data) {
            var sel = $("#cfg_module");
            sel.empty();
            if (data && data.data) {
                if (!api.module) api.module = {};
                api.module.all = data.data;
                // 按最后修改时间排序，最新的排前面
                var sorted = data.data.slice().sort(function (a, b) {
                    return (b.lastModified || 0) - (a.lastModified || 0);
                });
                sorted.forEach(function (m) {
                    var idx = data.data.indexOf(m);
                    sel.append('<option value="' + idx + '">' + m.name + '</option>');
                });
                // 默认选中最新编辑的工程
                if (sorted.length > 0) {
                    var latestIdx = data.data.indexOf(sorted[0]);
                    sel.val(latestIdx);
                    api.module.current = sorted[0];
                }
            }
        });
    } catch (e) { }
}

// --- Save functions ---

function saveToModule() {
    if (imageList.length === 0) { alert("没有图片可保存"); return; }

    var baseUrl = window.parent.baseUrl || '';
    var moduleIdx = parseInt($("#cfg_module").val()) || 0;
    var modulePath = "";
    try {
        if (api.module && api.module.all) {
            modulePath = api.module.all[moduleIdx].path;
        }
    } catch (e) { }

    if (!modulePath) { alert("请选择工程"); return; }

    uploadImages(modulePath + "/res/img/", baseUrl);
}

function saveToPhone() {
    if (imageList.length === 0) { alert("没有图片可保存"); return; }

    var targetDir = $("#cfg_phone_path").val().trim();
    if (!targetDir) { alert("请输入手机保存路径"); return; }
    if (!targetDir.endsWith('/')) targetDir += '/';

    var baseUrl = window.parent.baseUrl || '';
    uploadImages(targetDir, baseUrl);
}

async function saveToPC() {
    if (imageList.length === 0) { alert("没有图片可保存"); return; }

    // Try modern directory picker API
    if (window.showDirectoryPicker) {
        try {
            var dirHandle = await window.showDirectoryPicker();
            for (var i = 0; i < imageList.length; i++) {
                var img = imageList[i];
                var fileHandle = await dirHandle.getFileHandle(img.name, { create: true });
                var writable = await fileHandle.createWritable();
                await writable.write(dataUrlToBlob(img.dataUrl));
                await writable.close();
            }
            alert("已保存 " + imageList.length + " 张图片");
            return;
        } catch (e) {
            if (e.name === 'AbortError') return; // user cancelled
        }
    }

    // Fallback: trigger browser downloads
    imageList.forEach(function (img) {
        var a = document.createElement('a');
        a.href = img.dataUrl;
        a.download = img.name;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
    });
}

function uploadImages(targetDir, baseUrl) {
    // First check which files already exist
    api.file.dir(targetDir, function (res) {
        var existingNames = {};
        if (res && res.data && res.data.childs) {
            res.data.childs.forEach(function (f) {
                var n = f.name || '';
                var isFile = f.file === true || f.file === "true" || f.isFile === true || /\.\w{2,4}$/.test(n);
                if (isFile) existingNames[n] = true;
            });
        }

        // Split into safe and conflicting
        var safeList = [];
        var conflictList = [];
        imageList.forEach(function (img, idx) {
            if (existingNames[img.name]) {
                conflictList.push(idx);
            } else {
                safeList.push(idx);
            }
        });

        _saveStats = { saved: 0, skipped: 0, failed: 0 };
        var doneCount = 0;

        function onAllDone() { renderImageList(); genCode(); }

        function doUpload(idx, callback) {
            var img = imageList[idx];
            var targetPath = targetDir + img.name;
            var blob = dataUrlToBlob(img.dataUrl);
            var formData = new FormData();
            formData.append("data", blob, img.name);
            $.ajax({
                url: baseUrl + '/api/file/upload?path=' + encodeURIComponent(targetPath),
                type: 'POST', data: formData, processData: false, contentType: false,
                success: function () {
                    imageList[idx].saved = true;
                    imageList[idx].serverPath = targetPath;
                    _saveStats.saved++;
                    if (callback) callback();
                },
                error: function () { _saveStats.failed++; if (callback) callback(); }
            });
        }

        if (safeList.length > 0) {
            safeList.forEach(function (idx) {
                doUpload(idx, function () {
                    doneCount++;
                    if (doneCount >= safeList.length) {
                        if (conflictList.length > 0) {
                            handleConflicts(conflictList, 0, targetDir, baseUrl, onAllDone);
                        } else {
                            showSaveResult(targetDir);
                            onAllDone();
                        }
                    }
                });
            });
        } else if (conflictList.length > 0) {
            handleConflicts(conflictList, 0, targetDir, baseUrl, onAllDone);
        } else {
            alert("没有需要保存的图片");
        }
    });
}

var _saveStats = { saved: 0, skipped: 0, failed: 0 };

function handleConflicts(conflictList, i, targetDir, baseUrl, onAllDone) {
    if (i >= conflictList.length) {
        showSaveResult(targetDir);
        onAllDone();
        return;
    }

    var idx = conflictList[i];
    var img = imageList[idx];
    var action = confirm(img.name + " 已存在，是否覆盖？\n\n确定 = 覆盖\n取消 = 跳过");

    if (action) {
        var targetPath = targetDir + img.name;
        var blob = dataUrlToBlob(img.dataUrl);
        var formData = new FormData();
        formData.append("data", blob, img.name);
        $.ajax({
            url: baseUrl + '/api/file/upload?path=' + encodeURIComponent(targetPath),
            type: 'POST', data: formData, processData: false, contentType: false,
            success: function () {
                imageList[idx].saved = true;
                imageList[idx].serverPath = targetPath;
                _saveStats.saved++;
                handleConflicts(conflictList, i + 1, targetDir, baseUrl, onAllDone);
            },
            error: function () {
                _saveStats.failed++;
                handleConflicts(conflictList, i + 1, targetDir, baseUrl, onAllDone);
            }
        });
    } else {
        _saveStats.skipped++;
        handleConflicts(conflictList, i + 1, targetDir, baseUrl, onAllDone);
    }
}

function showSaveResult(targetDir) {
    var parts = [];
    if (_saveStats.saved > 0) parts.push("保存 " + _saveStats.saved + " 张");
    if (_saveStats.skipped > 0) parts.push("跳过 " + _saveStats.skipped + " 张");
    if (_saveStats.failed > 0) parts.push("失败 " + _saveStats.failed + " 张");
    if (parts.length > 0) {
        alert(parts.join("，") + "\n→ " + targetDir);
    }
}

function dataUrlToBlob(dataUrl) {
    var parts = dataUrl.split(',');
    var mime = parts[0].match(/:(.*?);/)[1];
    var raw = atob(parts[1]);
    var arr = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
    return new Blob([arr], { type: mime });
}

// --- Callbacks ---

function on_color(key, color) { }
function on_reload(p_gp) { gp = p_gp; }

function on_rect(rect) {
    if (rect && rect.length >= 4) {
        currentRect = rect;
        $("#cfg_rect").val(rect.join(","));
    } else {
        currentRect = null;
        $("#cfg_rect").val("");
    }
    updateSelectionPreview();
    genCode();
}

function on_data(data) { }

// --- Code generation ---

function genCode() {
    if (imageList.length === 0) {
        $("#code_display").text("# 请先裁剪或导入小图...");
        task.params = "";
        return;
    }

    var confidence = parseFloat($("#cfg_confidence").val()) || 0.9;
    var rgb = parseInt($("#cfg_rgb").val()) === 1;
    var ori = parseInt($("#cfg_ori").val()) || 2;
    var maxcnt = parseInt($("#cfg_maxcnt").val());
    var rect = $("#cfg_rect").val().trim();

    var saveTarget = $("#cfg_save_target").val();
    var method = maxcnt === 1 ? "FindImages.find" : "FindImages.find_all";
    var importLine = 'from ascript.ios.screen import FindImages\nfrom ascript.ios.system import R\n';

    // Always use R.img() — extract relative path from /res/img/ or /res/
    var names = imageList.map(function (img) {
        var path = img.serverPath || '';
        // If saving to phone path, construct the full path for extraction
        if (!path && saveTarget === "phone") {
            var phoneDir = $("#cfg_phone_path").val().trim() || '';
            if (phoneDir && !phoneDir.endsWith('/')) phoneDir += '/';
            path = phoneDir + img.name;
        }
        // Extract relative path after /res/img/
        var imgMarker = '/res/img/';
        var imgIdx = path.indexOf(imgMarker);
        if (imgIdx >= 0) return '"' + path.substring(imgIdx + imgMarker.length) + '"';
        // Extract relative path after /res/
        var resMarker = '/res/';
        var resIdx = path.indexOf(resMarker);
        if (resIdx >= 0) return '"' + path.substring(resIdx + resMarker.length) + '"';
        // Fallback: just use filename
        return '"' + img.name + '"';
    });
    var imgParam = 'R.img(' + names.join(',') + ')';

    var crossMode = $("#cfg_method").val() || "off";
    var isScale = crossMode === "scale";
    var scaleMin = parseFloat($("#cfg_scale_min").val()) || 0.5;
    var scaleMax = parseFloat($("#cfg_scale_max").val()) || 2.0;
    var fast = $("#cfg_fast").is(":checked");

    var params = imgParam;
    if (rect) params += ', rect=[' + rect + ']';
    if (confidence !== 0.9) params += ', confidence=' + confidence;
    if (rgb) params += ', rgb=True';
    if (ori !== 2) params += ', ori=' + ori;
    if (isScale) params += ', scale_range=[' + scaleMin + ',' + scaleMax + ']';
    if (!fast) params += ', fast=False';

    task.params = params;

    var enhLines = [];
    try { enhLines = api.enhance.getCodeLines(); } catch(e) {}
    var hasEnh = enhLines.length > 0;

    var code = '';
    if (hasEnh) {
        code = enhLines.join('\n') + '\n' + importLine + '\n';
        params += ',image=img';
    } else {
        code = importLine + '\n';
    }
    if (maxcnt === 1) {
        code += 'res = ' + method + '(' + params + ')\n';
        code += 'if res:\n';
        code += '    print(res["center_x"], res["center_y"], res["confidence"])';
    } else {
        code += 'res = ' + method + '(' + params + ')\n';
        code += 'for r in res:\n';
        code += '    print(r["center_x"], r["center_y"], r["confidence"])';
    }

    $("#code_display").text(code);
}

// --- Test ---

var TEMP_IMG_DIR = "~/data/cache/gp_temp_img/";

function runTest() {
    if (imageList.length === 0) { alert("请先添加小图"); return; }

    $("#btn_test_content").html('<span class="spinner-border spinner-border-sm" style="width:14px;height:14px;border-width:2px;margin-right:4px;"></span>测试中...');
    $("#btn_test").prop('disabled', true);
    $("#res_list").html('<div class="empty-hint">正在准备小图...</div>');

    // Auto-save unsaved images to temp directory, then run test
    var baseUrl = window.parent.baseUrl || '';
    var pending = 0;
    var allReady = true;

    for (var i = 0; i < imageList.length; i++) {
        if (imageList[i].saved && imageList[i].serverPath) continue;
        pending++;
    }

    if (pending === 0) {
        doTest();
        return;
    }

    // Upload unsaved images to temp dir
    for (var i = 0; i < imageList.length; i++) {
        (function (idx) {
            var img = imageList[idx];
            if (img.saved && img.serverPath) return;

            var tempPath = TEMP_IMG_DIR + img.name;
            var blob = dataUrlToBlob(img.dataUrl);
            var formData = new FormData();
            formData.append("data", blob, img.name);

            $.ajax({
                url: baseUrl + '/api/file/upload?path=' + encodeURIComponent(tempPath),
                type: 'POST',
                data: formData,
                processData: false,
                contentType: false,
                success: function () {
                    imageList[idx].serverPath = tempPath;
                    pending--;
                    if (pending <= 0) doTest();
                },
                error: function () {
                    allReady = false;
                    pending--;
                    if (pending <= 0) {
                        resetTestBtn();
                        $("#res_list").html('<div class="empty-hint" style="color:#f25767;">小图上传失败</div>');
                    }
                }
            });
        })(i);
    }
}

function doTest() {
    var confidence = parseFloat($("#cfg_confidence").val()) || 0.9;
    var rgb = parseInt($("#cfg_rgb").val()) === 1;
    var ori = parseInt($("#cfg_ori").val()) || 2;
    var maxcnt = parseInt($("#cfg_maxcnt").val());
    var rect = $("#cfg_rect").val().trim();
    var imagePath = window.parent.source_path || '';
    var baseUrl = window.parent.baseUrl || '';

    var imgPaths = imageList.map(function (img) { return '"' + img.serverPath + '"'; });
    var imgParam = imageList.length === 1 ? imgPaths[0] : '[' + imgPaths.join(',') + ']';

    var pyCode = 'from ascript.ios.screen import FindImages\nimport json, cv2\n';
    pyCode += '_bmp_cv = cv2.imread(r"' + imagePath + '")\n';

    // When rect is set, crop the source image first (same as GPTask.run()),
    // then pass rect as offset so results have absolute coordinates
    if (rect) {
        pyCode += '_rect = [' + rect + ']\n';
        pyCode += '_bmp_cv = _bmp_cv[_rect[1]:_rect[3], _rect[0]:_rect[2]]\n';
    }

    var crossMode = $("#cfg_method").val() || "off";
    var isScale = crossMode === "scale";
    var scaleMin = parseFloat($("#cfg_scale_min").val()) || 0.5;
    var scaleMax = parseFloat($("#cfg_scale_max").val()) || 2.0;

    var extraParams = '';
    extraParams += ',confidence=' + confidence;
    if (rgb) extraParams += ',rgb=True';
    if (ori !== 2) extraParams += ',ori=' + ori;
    if (isScale) extraParams += ',scale_range=[' + scaleMin + ',' + scaleMax + ']';

    // 偏移量（裁剪区域的左上角）
    if (rect) {
        var rp = rect.split(',');
        pyCode += '_ox,_oy = ' + rp[0] + ',' + rp[1] + '\n';
    } else {
        pyCode += '_ox,_oy = 0,0\n';
    }

    if (maxcnt === 1) {
        pyCode += '_res = FindImages.find_template(' + imgParam + extraParams + ',source_img=_bmp_cv)\n';
        pyCode += 'if _res:\n';
        pyCode += '    _res["center_x"]+=_ox\n';
        pyCode += '    _res["center_y"]+=_oy\n';
        pyCode += '    _res["rect"]=(_res["rect"][0]+_ox,_res["rect"][1]+_oy,_res["rect"][2]+_ox,_res["rect"][3]+_oy)\n';
        pyCode += '_result = json.dumps({"cx":_res["center_x"],"cy":_res["center_y"],"conf":round(_res["confidence"],3),"rect":list(_res["rect"])}) if _res else "null"';
    } else {
        pyCode += '_res = FindImages.find_all_template(' + imgParam + extraParams + ',maxcnt=50,source_img=_bmp_cv)\n';
        pyCode += 'if _res and len(_res)>0:\n';
        pyCode += '    for r in _res:\n';
        pyCode += '        r["center_x"]+=_ox\n';
        pyCode += '        r["center_y"]+=_oy\n';
        pyCode += '        r["rect"]=(r["rect"][0]+_ox,r["rect"][1]+_oy,r["rect"][2]+_ox,r["rect"][3]+_oy)\n';
        pyCode += '    _result = json.dumps([{"cx":r["center_x"],"cy":r["center_y"],"conf":round(r["confidence"],3),"rect":list(r["rect"])} for r in _res])\n';
        pyCode += 'else:\n';
        pyCode += '    _result = "[]"';
    }

    $("#res_list").html('<div class="empty-hint">正在匹配...</div>');

    $.ajax({
        url: baseUrl + '/api/gp/eval',
        type: 'post',
        timeout: 30000,
        data: { code: pyCode, image: imagePath },
        success: function (res) {
            resetTestBtn();
            if (res.code == 1) {
                showResults(res.data, maxcnt);
            } else {
                $("#res_list").html('<div class="empty-hint" style="color:#f25767;">' + (res.msg || '执行出错') + '</div>');
            }
        },
        error: function (xhr, status) {
            resetTestBtn();
            $("#res_list").html('<div class="empty-hint" style="color:#f25767;">' + (status === 'timeout' ? '超时' : '请求失败') + '</div>');
        }
    });
}

function resetTestBtn() {
    $("#btn_test_content").html('<i class="bi bi-play-fill" style="margin-right:4px;"></i>测试');
    $("#btn_test").prop('disabled', false);
}

function showResults(data, maxcnt) {
    var resList = $("#res_list");
    resList.empty();

    // Clear old marks
    try { window.parent.gpapi.marks.rect.clear(); } catch (e) {}
    try { window.parent.gpapi.marks.point.clear(); } catch (e) {}

    var parsed;
    try { parsed = JSON.parse(data); } catch (e) { parsed = null; }

    if (!parsed || parsed === "null" || (Array.isArray(parsed) && parsed.length === 0)) {
        $("#res_count").text("0");
        resList.html('<div class="empty-hint">未找到匹配</div>');
        return;
    }

    if (!Array.isArray(parsed)) parsed = [parsed];

    $("#res_count").text(parsed.length);

    for (var i = 0; i < Math.min(parsed.length, 100); i++) {
        var r = parsed[i];
        var label = '#' + i;
        var rectArr = r.rect; // [l, t, r, b]

        // Draw rect mark on main image
        if (rectArr && rectArr.length === 4) {
            try { window.parent.gpapi.marks.rect.add(label, rectArr); } catch (e) {}
        }

        // Display in result list
        var l = rectArr ? rectArr[0] : '?', t = rectArr ? rectArr[1] : '?';
        var w = rectArr ? (rectArr[2] - rectArr[0]) : '?', h = rectArr ? (rectArr[3] - rectArr[1]) : '?';

        resList.append(
            '<div class="res-item">' +
            '<span class="label-tag">' + label + '</span>' +
            '<div style="flex:1;">' +
            '<span>中心 (' + r.cx + ', ' + r.cy + ')</span>' +
            '<span style="margin-left:8px; opacity:0.5;">范围 [' + l + ',' + t + ',' + w + 'x' + h + ']</span>' +
            '</div>' +
            '<span style="color:#5cc9a7; font-size:11px;">' + r.conf + '</span>' +
            '</div>'
        );
    }
}

// --- Selection preview ---

function updateSelectionPreview() {
    var crop = cropSelection();
    var selHas = document.getElementById("sel_has");
    var selEmpty = document.getElementById("sel_empty");
    if (!selHas || !selEmpty) return;

    if (crop) {
        selHas.style.display = "flex";
        selEmpty.style.display = "none";
        document.getElementById("sel_thumb").src = crop.dataUrl;
        document.getElementById("sel_info").textContent = crop.w + " x " + crop.h + " px";
    } else {
        selHas.style.display = "none";
        selEmpty.style.display = "flex";
    }
}

function cropSelection() {
    if (!currentRect || currentRect.length < 4) return null;

    try {
        var parentCtx = window.parent.ctx;
        if (!parentCtx) return null;

        var l = currentRect[0], t = currentRect[1], r = currentRect[2], b = currentRect[3];
        var w = r - l, h = b - t;
        if (w < 3 || h < 3) return null;

        var c = document.createElement("canvas");
        c.width = w; c.height = h;
        c.getContext("2d").putImageData(parentCtx.getImageData(l, t, w, h), 0, 0);
        return { dataUrl: c.toDataURL("image/png"), w: w, h: h };
    } catch (e) { return null; }
}

function isDuplicate(name) {
    return imageList.some(function (img) { return img.name === name; });
}

// --- Phone file browser ---
// API returns MFile: {name, path, file (boolean), childs:[MFile,...], ...}

function browsePhoneDir(dirPath) {
    $(".phone-picker-overlay").remove();

    var html = '<div class="phone-picker-overlay" style="position:absolute;top:0;left:0;right:0;bottom:0;background:var(--background-color);z-index:200;display:flex;flex-direction:column;">';
    html += '<div class="editor-toolbar">';
    html += '<span style="font-size:11px; opacity:0.6;">路径:</span>';
    html += '<input type="text" id="phone_path_input" class="form-control-vs" value="' + dirPath + '" style="flex:1; margin:0 6px;">';
    html += '<button class="tool-btn" id="phone_path_go">打开</button>';
    html += '<div style="flex:0 0 10px;"></div>';
    html += '<button class="tool-btn" onclick="$(\'.phone-picker-overlay\').remove();" style="color:#f25767;">关闭</button>';
    html += '</div>';
    html += '<div id="phone_file_list" style="flex:1;overflow-y:auto;padding:4px;"></div>';
    html += '</div>';

    var $picker = $(html);
    $(".interaction-panel").append($picker);

    $picker.find("#phone_path_go").click(function () {
        loadPhonePath($picker.find("#phone_path_input").val().trim(), $picker);
    });
    $picker.find("#phone_path_input").on("keydown", function (e) {
        if (e.key === "Enter") loadPhonePath($(this).val().trim(), $picker);
    });

    loadPhonePath(dirPath, $picker);
}

function loadPhonePath(dirPath, $picker) {
    var $list = $picker.find("#phone_file_list");
    var baseUrl = window.parent.baseUrl || '';
    $list.html('<div class="empty-hint">加载中...</div>');
    $picker.find("#phone_path_input").val(dirPath);

    api.file.dir(dirPath, function (res) {
        $list.empty();

        // MFile response: res is the root MFile object {name, path, file, childs:[...]}
        // Or res could be wrapped in {code, data: MFile}
        var mfile = null;
        if (res && res.data && res.data.childs) {
            mfile = res.data;
        } else if (res && res.childs) {
            mfile = res;
        } else if (res && res.data && !res.data.file) {
            mfile = res.data;
        }

        if (!mfile || !mfile.childs || mfile.childs.length === 0) {
            $list.html('<div class="empty-hint">目录为空<br><span style="font-size:11px;">可在上方修改路径</span></div>');
            return;
        }

        // Parent dir navigation
        var currentPath = mfile.path || dirPath;
        var parentPath = currentPath.replace(/\/?[^\/]+\/?$/, '');
        if (parentPath && parentPath !== currentPath) {
            var $up = $('<div class="img-item" style="opacity:0.7;"></div>');
            $up.append('<i class="bi bi-arrow-up" style="font-size:16px; width:32px; text-align:center; flex-shrink:0;"></i>');
            $up.append('<span class="img-name">..</span>');
            $up.click(function () { loadPhonePath(parentPath, $picker); });
            $list.append($up);
        }

        // Sort: directories first, then files
        // MFile.file could be boolean, string, or field might be named isFile
        var dirs = [], files = [];
        mfile.childs.forEach(function (child) {
            var isFile = child.file === true || child.file === "true" || child.isFile === true || child.isFile === "true";
            // Fallback: if name has a file extension with 2-4 chars, treat as file
            if (!isFile && child.name && /\.\w{2,4}$/.test(child.name)) {
                isFile = true;
            }
            if (isFile) files.push(child);
            else dirs.push(child);
        });

        // Render directories
        dirs.forEach(function (child) {
            var $item = $('<div class="img-item"></div>');
            $item.append('<i class="bi bi-folder-fill" style="font-size:18px; color:#e7b043; flex-shrink:0; width:32px; text-align:center;"></i>');
            $item.append('<span class="img-name">' + child.name + '</span>');
            $item.append('<i class="bi bi-chevron-right" style="opacity:0.3;"></i>');
            $item.click(function () {
                loadPhonePath(child.path, $picker);
            });
            $list.append($item);
        });

        // Render image files
        files.forEach(function (child) {
            var n = child.name.toLowerCase();
            if (!n.endsWith('.png') && !n.endsWith('.jpg') && !n.endsWith('.jpeg') && !n.endsWith('.bmp')) return;

            var dup = isDuplicate(child.name);
            var $item = $('<div class="img-item" style="' + (dup ? 'opacity:0.4;' : '') + '"></div>');
            var thumbUrl = baseUrl + '/api/file/getpicture?path=' + encodeURIComponent(child.path) + '&maxheight=60';
            $item.append('<img class="img-thumb" src="' + thumbUrl + '" loading="lazy">');
            $item.append('<span class="img-name">' + child.name +
                (child.length_format ? '<span style="font-size:10px;opacity:0.4;margin-left:4px;">' + child.length_format + '</span>' : '') +
                (dup ? '<span style="font-size:10px;color:#f25767;margin-left:4px;">已添加</span>' : '') +
                '</span>');

            if (!dup) {
                $item.append('<i class="bi bi-plus-circle" style="color:#007acc; font-size:16px; cursor:pointer; flex-shrink:0;"></i>');
                $item.click(function () {
                    importPhoneImage(child.name, child.path, baseUrl, $picker);
                });
            }
            $list.append($item);
        });
    });
}

function importPhoneImage(name, filePath, baseUrl, $picker) {
    var imgUrl = baseUrl + '/api/file/getpicture?path=' + encodeURIComponent(filePath);
    var img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = function () {
        var c = document.createElement("canvas");
        c.width = img.naturalWidth; c.height = img.naturalHeight;
        c.getContext("2d").drawImage(img, 0, 0);
        imageList.push({
            name: name,
            dataUrl: c.toDataURL("image/png"),
            saved: true,
            serverPath: filePath,
            width: img.naturalWidth,
            height: img.naturalHeight
        });
        renderImageList();
        genCode();
        if ($picker) $picker.remove();
    };
    img.onerror = function () { alert("加载失败: " + filePath); };
    img.src = imgUrl;
}

// --- Copy ---

function copyText(msg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(msg);
    } else {
        var ta = document.createElement("textarea");
        ta.value = msg;
        ta.style.cssText = "position:fixed;left:-9999px;";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("Copy");
        ta.remove();
    }
}

// --- 跨分辨率自测 ---

function runCrossResTest() {
    if (imageList.length === 0) { alert("请先添加小图"); return; }
    var method = $("#cfg_method").val();
    if (method !== "scale") return;

    var imagePath = window.parent.source_path || '';
    var baseUrl = window.parent.baseUrl || '';
    var confidence = parseFloat($("#cfg_confidence").val()) || 0.9;
    var scaleMin = parseFloat($("#cfg_scale_min").val()) || 0.5;
    var scaleMax = parseFloat($("#cfg_scale_max").val()) || 2.0;

    var btn = $("#btn_cross_test");
    btn.prop('disabled', true).html('<span class="spinner-border spinner-border-sm" style="width:12px;height:12px;border-width:2px;margin-right:4px;"></span>自测中...');
    $("#res_list").html('<div class="empty-hint">正在进行跨分辨率自测，可能需要几秒钟...</div>');

    var img = imageList[0];
    var tplTempPath = TEMP_IMG_DIR + img.name;

    function doCrossTest(tplPath) {
        var widthSet = {};
        while (Object.keys(widthSet).length < 5) {
            var w = Math.round((Math.random() * (1920 - 480) + 480) / 10) * 10;
            widthSet[w] = true;
        }
        var testWidths = Object.keys(widthSet).map(Number).sort(function(a,b){return a-b;});

        var pyCode = 'import cv2, json, os, shutil\n';
        pyCode += 'from ascript.ios.screen import ascv\n';
        pyCode += 'from ascript.ios.system import R\n';
        pyCode += '\n_dir = os.path.join(R.home(), "data", "cache", "cross_test") + "/"\n';
        pyCode += 'if os.path.exists(_dir): shutil.rmtree(_dir)\n';
        pyCode += 'os.makedirs(_dir, exist_ok=True)\n\n';
        pyCode += '_src = cv2.imread(r"' + imagePath + '")\n';
        pyCode += '_h, _w = _src.shape[:2]\n';
        pyCode += '_tpl_path = r"' + tplPath + '"\n';
        pyCode += '_tpl_img = cv2.imread(_tpl_path, cv2.IMREAD_UNCHANGED)\n';
        pyCode += 'if _tpl_img is None:\n';
        pyCode += '    from ascript.ios.developer.api import utils as _utils\n';
        pyCode += '    _tpl_img = cv2.imread(_utils.path_home_filter(_tpl_path), cv2.IMREAD_UNCHANGED)\n';
        pyCode += '_widths = ' + JSON.stringify(testWidths) + '\n';
        pyCode += '_results = []\n';
        pyCode += '_scale_range = [' + scaleMin + ', ' + scaleMax + ']\n';
        pyCode += 'for _tw in _widths:\n';
        pyCode += '    _scale = _tw / _w\n';
        pyCode += '    _th = int(_h * _scale)\n';
        pyCode += '    if _th < 100: continue\n';
        pyCode += '    _resized = cv2.resize(_src, (_tw, _th))\n';
        pyCode += '    try:\n';
        pyCode += '        _ret = ascv.find_all_template_cvimg(_resized, _tpl_img, threshold=' + confidence + ', maxcnt=1, scale_range=_scale_range)\n';
        pyCode += '    except Exception as _e:\n';
        pyCode += '        print("cross_test error:", _e)\n';
        pyCode += '        _ret = None\n';
        pyCode += '    if _ret and len(_ret) > 0:\n';
        pyCode += '        _m = _ret[0]\n';
        pyCode += '        _x1, _y1, _x2, _y2 = int(_m["rect"][0]), int(_m["rect"][1]), int(_m["rect"][2]), int(_m["rect"][3])\n';
        pyCode += '        _sc = round(float(_m["confidence"]), 4)\n';
        pyCode += '        _cx, _cy = int(_m["center_x"]), int(_m["center_y"])\n';
        pyCode += '        cv2.rectangle(_resized, (_x1,_y1), (_x2,_y2), (0,255,0), 2)\n';
        pyCode += '        cv2.putText(_resized, str(_sc), (_x1,_y1-5), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0,255,0), 2)\n';
        pyCode += '        _out = _dir + "result_" + str(_tw) + ".jpg"\n';
        pyCode += '        cv2.imwrite(_out, _resized, [cv2.IMWRITE_JPEG_QUALITY, 80])\n';
        pyCode += '        _results.append({"width":_tw,"height":_th,"found":True,"score":_sc,"x":_cx,"y":_cy,"img":_out})\n';
        pyCode += '    else:\n';
        pyCode += '        _out = _dir + "result_" + str(_tw) + ".jpg"\n';
        pyCode += '        cv2.imwrite(_out, _resized, [cv2.IMWRITE_JPEG_QUALITY, 80])\n';
        pyCode += '        _results.append({"width":_tw,"height":_th,"found":False,"score":0,"img":_out})\n';
        pyCode += '_result = json.dumps(_results)\n';

        $.ajax({
            url: baseUrl + '/api/gp/eval',
            type: 'post',
            timeout: 60000,
            data: { code: pyCode, image: imagePath },
            success: function (res) {
                btn.prop('disabled', false).html('<i class="bi bi-phone" style="margin-right:2px;"></i>跨分辨率自测');
                if (res.code == 1) {
                    showCrossTestResult(res.data, baseUrl);
                } else {
                    $("#res_list").html('<div class="empty-hint" style="color:#f25767;">' + (res.msg || '测试失败') + '</div>');
                }
            },
            error: function (xhr, status) {
                btn.prop('disabled', false).html('<i class="bi bi-phone" style="margin-right:2px;"></i>跨分辨率自测');
                $("#res_list").html('<div class="empty-hint" style="color:#f25767;">' + (status === 'timeout' ? '测试超时' : '请求失败') + '</div>');
            }
        });
    }

    if (img.saved && img.serverPath) {
        doCrossTest(img.serverPath);
    } else {
        var blob = dataUrlToBlob(img.dataUrl);
        var formData = new FormData();
        formData.append("data", blob, img.name);
        $.ajax({
            url: baseUrl + '/api/file/upload?path=' + encodeURIComponent(tplTempPath),
            type: 'POST', data: formData, processData: false, contentType: false,
            success: function () { doCrossTest(tplTempPath); },
            error: function () {
                btn.prop('disabled', false).html('<i class="bi bi-phone" style="margin-right:2px;"></i>跨分辨率自测');
                alert("模板图上传失败");
            }
        });
    }
}

function showCrossTestResult(data, baseUrl) {
    var parsed;
    try { parsed = JSON.parse(data); } catch (e) { alert("结果解析失败"); return; }

    var passed = 0, total = parsed.length, minScore = 1, maxScore = 0;
    var html = '<div style="font-size:12px; margin-bottom:8px;"><b>跨分辨率自测结果</b> <span style="opacity:0.4; font-size:10px;">分辨率随机生成 · 多尺度匹配</span></div>';

    for (var i = 0; i < parsed.length; i++) {
        var r = parsed[i];
        var ok = r.found;
        if (ok) { passed++; minScore = Math.min(minScore, r.score); maxScore = Math.max(maxScore, r.score); }

        var imgUrl = r.img ? (baseUrl + '/api/file/getpicture?path=' + encodeURIComponent(r.img) + '&t=' + Date.now()) : '';

        html += '<div class="res-item" style="cursor:' + (imgUrl ? 'pointer' : 'default') + ';" ' +
            (imgUrl ? 'onclick="showCrossImg(\'' + imgUrl + '\',' + r.width + ',' + r.height + ')"' : '') + '>';
        html += '<span style="font-size:10px; opacity:0.4; width:80px; flex-shrink:0;">' + r.width + 'x' + r.height + '</span>';
        html += '<span style="color:' + (ok ? '#5cc9a7' : '#f25767') + '; width:60px; flex-shrink:0;">' + (ok ? '✓ ' + r.score : '✗ 未找到') + '</span>';
        html += '<span style="font-size:10px; opacity:0.5;">' + (ok ? r.x + ',' + r.y : '') + '</span>';
        if (imgUrl) html += '<i class="bi bi-image" style="margin-left:auto; opacity:0.3; font-size:12px;"></i>';
        html += '</div>';
    }

    var allPass = passed === total;
    html += '<div style="margin-top:8px; padding:6px 8px; border-radius:4px; font-size:11px; background:' +
        (allPass ? 'rgba(92,201,167,0.1)' : 'rgba(242,87,103,0.1)') + ';">';
    html += '<b>' + passed + '/' + total + ' 通过</b>';
    if (passed > 0) html += '　最低 ' + minScore + '　最高 ' + maxScore;
    html += '<br><span style="opacity:0.6;">' +
        (allPass ? '多尺度匹配适用于该模板，可放心跨设备使用' : '部分分辨率未通过，建议调整缩放范围或降低相似度') + '</span>';
    html += '</div>';

    $("#res_list").html(html);
    $("#res_count").text(passed + "/" + total);
}

function showCrossImg(url, w, h) {
    var overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.7);z-index:9999;display:flex;align-items:center;justify-content:center;cursor:pointer;flex-direction:column;';
    overlay.onclick = function() { overlay.remove(); };
    var label = document.createElement('div');
    label.style.cssText = 'color:#fff;font-size:14px;margin-bottom:12px;opacity:0.7;';
    label.textContent = '模拟分辨率: ' + w + ' x ' + h;
    var img = document.createElement('img');
    img.src = url;
    var maxH = window.innerHeight * 0.75;
    var displayH = Math.min(maxH, h * 0.4);
    var displayW = displayH * (w / h);
    img.style.cssText = 'width:' + displayW + 'px;height:' + displayH + 'px;border-radius:4px;box-shadow:0 4px 20px rgba(0,0,0,0.5);object-fit:contain;background:#111;';
    overlay.appendChild(label);
    overlay.appendChild(img);
    document.body.appendChild(overlay);
}

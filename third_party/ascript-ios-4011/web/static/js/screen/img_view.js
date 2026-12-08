// img_view.js - Android version (ported from Windows img_view.js)
// Transform-based image viewer with SVG marks and selection

// --- State (var so iframes can access via window.parent) ---
var scale = 1, offsetX = 0, offsetY = 0;
var mode = null, activeHandle = null;
var startX, startY, box = { x: 0, y: 0, w: 0, h: 0 };
var mouseImgX = 0, mouseImgY = 0;
var is_image_mouseover = false;
var didRightDrag = false;

var container = document.getElementById('container_img');
var transBox = document.getElementById('transform_container');
var img = document.getElementById('img_preview');
var svg = document.getElementById('svg_layer');
var canvas = document.getElementById('color_picker_canvas');
var ctx = canvas.getContext('2d', { willReadFrequently: true });

// --- Exposed to gpapi / screen_api.js ---
var mouse_move_xyc = {};
// 右键快照：右键按下瞬间的坐标和颜色，供右键菜单复制使用
var right_click_xyc = {};
// 右键菜单打开期间禁止 HUD 显示
var contextMenuOpen = false;

// --- SVG Helper ---
function createSVGElement(tag, attrs) {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (let k in attrs) el.setAttribute(k, attrs[k]);
    return el;
}

// --- Public Mark API ---
window.addPointMark = function (label, x, y) {
    var g = createSVGElement('g', {
        transform: 'translate(' + x + ', ' + y + ')',
        class: 'mark-group'
    });
    var circle = createSVGElement('circle', {
        cx: 0, cy: 0,
        class: 'mark-point dynamic-circle'
    });
    var text = createSVGElement('text', {
        x: 0, y: 0,
        'data-base-y': '0',
        class: 'mark-text dynamic-text',
        'text-anchor': 'middle',
        'dominant-baseline': 'auto'
    });
    text.textContent = label;
    g.appendChild(circle);
    g.appendChild(text);
    var layer = document.getElementById('mark_points_layer');
    if (layer) { layer.appendChild(g); updateStyleLock(); }
};

window.addRectMark = function (label, l, t, r, b) {
    var layer = document.getElementById('mark_rects_layer');
    if (!layer) return;
    var left = Number(l), top = Number(t), right = Number(r), bottom = Number(b);
    var width = right - left, height = bottom - top;
    var g = createSVGElement('g', {
        transform: 'translate(' + left + ', ' + top + ')',
        class: 'mark-group'
    });
    var rect = createSVGElement('rect', {
        x: 0, y: 0, width: width, height: height,
        class: 'mark-rect dynamic-rect'
    });
    var text = createSVGElement('text', {
        x: 0, y: 0,
        'data-base-y': '0',
        class: 'mark-text dynamic-text',
        'text-anchor': 'start',
        'dominant-baseline': 'auto'
    });
    text.textContent = label;
    g.appendChild(rect);
    g.appendChild(text);
    layer.appendChild(g);
    updateStyleLock();
};

window.clearAllMarks = function () {
    var pl = document.getElementById('mark_points_layer');
    var rl = document.getElementById('mark_rects_layer');
    if (pl) pl.innerHTML = '';
    if (rl) rl.innerHTML = '';
};

window.clearSelection = function () {
    box = { x: 0, y: 0, w: 0, h: 0 };
    updateSelectionUI();
};

// --- Transform & Style ---
function updateStyleLock() {
    // Image: CSS transform (pixelated rendering handles zoom fine)
    transBox.style.transform = 'translate(' + offsetX + 'px, ' + offsetY + 'px) scale(' + scale + ')';

    // SVG: update viewBox so image coordinates map to screen — SVG renders at screen resolution, always crisp
    var containerRect = container.getBoundingClientRect();
    var cw = containerRect.width;
    var ch = containerRect.height;
    if (cw > 0 && ch > 0 && scale > 0) {
        var vx = -offsetX / scale;
        var vy = -offsetY / scale;
        var vw = cw / scale;
        var vh = ch / scale;
        svg.setAttribute('viewBox', vx + ' ' + vy + ' ' + vw + ' ' + vh);
    }

    // Scale-independent sizes for marks (in image-coordinate units)
    var invScale = 1 / scale;

    document.querySelectorAll('.dynamic-text').forEach(function (el) {
        el.setAttribute('font-size', 14 * invScale);
        el.setAttribute('stroke-width', 3 * invScale);
        el.style.paintOrder = "stroke";
        var baseY = parseFloat(el.getAttribute('data-base-y') || '0');
        el.setAttribute('y', baseY - 16 * invScale);
    });
    document.querySelectorAll('.dynamic-circle').forEach(function (el) {
        el.setAttribute('r', 6 * invScale);
        el.setAttribute('stroke-width', 2 * invScale);
    });
    document.querySelectorAll('.dynamic-rect').forEach(function (el) {
        el.setAttribute('stroke-width', Math.max(1, 2.5 * invScale));
    });
    document.querySelectorAll('.handle').forEach(function (h) {
        h.setAttribute('r', 5 * invScale);
        h.setAttribute('stroke-width', 1.5 * invScale);
    });
    var selRect = document.getElementById('selection_rect');
    if (selRect) {
        selRect.setAttribute('stroke-width', Math.max(0.5, 2 * invScale));
    }
}

function getImgCoords(e) {
    var rect = container.getBoundingClientRect();
    var x = (e.clientX - rect.left - offsetX) / scale;
    var y = (e.clientY - rect.top - offsetY) / scale;
    return {
        x: Math.max(0, Math.min(x, img.naturalWidth)),
        y: Math.max(0, Math.min(y, img.naturalHeight))
    };
}

// --- Image Load ---
img.onload = function () {
    img.style.willChange = "transform";
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    ctx.drawImage(img, 0, 0);
    window.resetViewToFit(10);
    $('#header_pixels').text(img.naturalWidth + ' x ' + img.naturalHeight);
    var selPanel = document.getElementById('info_selection_box');
    if (selPanel) selPanel.style.display = 'none';
    // 有图片：隐藏引导，显示帮助按钮
    var guide = document.getElementById('empty_guide');
    var helpBtn = document.getElementById('help_btn');
    if (guide) guide.style.display = 'none';
    if (helpBtn) helpBtn.style.display = '';
};

img.onerror = function () {
    if (!img.getAttribute('src')) return;
    setCaptureLoading(false);
    $('#header_pixels').text('');
};

// ============================================
// Tab Management
// ============================================
var openTabs = []; // [{path, name}]
var activeTabPath = null;

function getTabBar() {
    return document.getElementById('vsc_tab_bar');
}

function extractFileName(path) {
    if (!path) return 'untitled';
    // Remove query params like &t=xxx
    var clean = path.split('?')[0];
    return clean.split('/').pop() || 'untitled';
}

function findTab(path) {
    var cleanPath = path.split('&t=')[0];
    for (var i = 0; i < openTabs.length; i++) {
        if (openTabs[i].path === cleanPath) return i;
    }
    return -1;
}

function renderTabs() {
    var bar = getTabBar();
    bar.innerHTML = '';
    for (var i = 0; i < openTabs.length; i++) {
        (function(tab, idx) {
            var div = document.createElement('div');
            div.className = 'vsc-tab' + (tab.path === activeTabPath ? ' active' : '');
            div.setAttribute('data-path', tab.path);

            var icon = document.createElement('i');
            icon.className = 'bi bi-file-earmark-image';
            icon.style.cssText = 'font-size:13px; margin-right:5px; flex-shrink:0;';

            var nameSpan = document.createElement('span');
            nameSpan.className = 'vsc-tab-name';
            nameSpan.textContent = tab.name;
            nameSpan.title = tab.path;

            var closeBtn = document.createElement('span');
            closeBtn.className = 'vsc-tab-close';
            closeBtn.innerHTML = '&times;';
            closeBtn.addEventListener('click', function(e) {
                e.stopPropagation();
                closeTab(idx);
            });

            div.appendChild(icon);
            div.appendChild(nameSpan);
            div.appendChild(closeBtn);

            div.addEventListener('click', function() {
                switchTab(tab.path);
            });

            bar.appendChild(div);
        })(openTabs[i], i);
    }
}

function addOrActivateTab(path) {
    var cleanPath = path.split('&t=')[0];
    var name = extractFileName(cleanPath);
    var idx = findTab(cleanPath);
    if (idx === -1) {
        // New tab at the beginning (latest first)
        openTabs.unshift({ path: cleanPath, name: name });
    }
    activeTabPath = cleanPath;
    renderTabs();
    // Scroll active tab into view
    var bar = getTabBar();
    var activeEl = bar.querySelector('.vsc-tab.active');
    if (activeEl) activeEl.scrollIntoView({ inline: 'nearest', block: 'nearest' });
}

function switchTab(path) {
    if (path === activeTabPath) return;
    activeTabPath = path;
    renderTabs();
    // Load the image without creating a new tab
    _loadImage(path);
}

function closeTab(idx) {
    var removed = openTabs.splice(idx, 1)[0];
    if (openTabs.length === 0) {
        activeTabPath = null;
        renderTabs();
        // Clear image
        img.src = '';
        $('#header_pixels').text('');
        return;
    }
    // If closed the active tab, switch to nearest
    if (removed.path === activeTabPath) {
        var newIdx = Math.min(idx, openTabs.length - 1);
        activeTabPath = openTabs[newIdx].path;
        renderTabs();
        _loadImage(activeTabPath);
    } else {
        renderTabs();
    }
}

function closeAllTabs() {
    openTabs = [];
    activeTabPath = null;
    renderTabs();
    img.src = '';
    $('#header_pixels').text('');
    source_path = null;
    // 无图片：显示引导，隐藏帮助按钮
    var guide = document.getElementById('empty_guide');
    var helpBtn = document.getElementById('help_btn');
    if (guide) guide.style.display = 'flex';
    if (helpBtn) helpBtn.style.display = 'none';
}

// Internal image load (no tab creation)
function _loadImage(url) {
    $("#selection_group").css("visibility", "hidden");
    $("#mark_points_layer").empty();
    $("#mark_rects_layer").empty();
    box = { x: 0, y: 0, w: 0, h: 0 };
    lastBoxState = { x: 0, y: 0, w: 0, h: 0 };

    // Strip &t=xxx cache buster — keep clean path for backend, use full url for browser cache busting
    var cleanPath = api_clean_image_path(url);

    setCaptureLoading(true);
    var imgEl = document.getElementById('img_preview');
    imgEl.src = "";
    imgEl.src = api_file_picture_url(url);
    $(imgEl).attr("path", cleanPath);
    gp_path = cleanPath;
    source_path = cleanPath;
    // 切换图片后重新应用增强（排除增强临时图本身，避免死循环）
    if (typeof hasEnhance === 'function' && hasEnhance() && !cleanPath.endsWith('.enhance.png')) {
        _enhance_original_path = cleanPath;
        _enhance_temp_path = null;
        setTimeout(applyEnhance, 100);
    } else if (!cleanPath.endsWith('.enhance.png')) {
        _enhance_original_path = cleanPath;
    }
}

// --- Wheel Zoom ---
container.onwheel = function (e) {
    e.preventDefault();
    var zoomSpeed = 0.1;
    var delta = e.deltaY > 0 ? 1 - zoomSpeed : 1 + zoomSpeed;
    var newScale = scale * delta;
    if (newScale < 0.05 || newScale > 100) return;

    var rect = container.getBoundingClientRect();
    var c = getImgCoords(e);
    scale = newScale;
    offsetX = (e.clientX - rect.left) - c.x * scale;
    offsetY = (e.clientY - rect.top) - c.y * scale;
    updateStyleLock();
};

// --- Mouse Down ---
container.onmousedown = function (e) {
    var c = getImgCoords(e);
    e.preventDefault();

    // Right(2) / Middle(1) / Ctrl+Left(0) = pan
    if (e.button === 2 || e.button === 1 || (e.button === 0 && e.ctrlKey)) {
        mode = 'panning';
        startX = e.clientX;
        startY = e.clientY;
        didRightDrag = false;
        container.classList.add('grabbing');
    }
    else if (e.button === 0) {
        if (e.target.classList.contains('handle')) {
            mode = 'resizing';
            activeHandle = e.target.id.replace('h_', '');
        } else if (e.target.id === 'selection_rect') {
            mode = 'moving';
            container.classList.add('grabbing');
        } else {
            mode = 'drawing';
            box = { x: c.x, y: c.y, w: 0, h: 0 };
            updateSelectionUI();
            document.getElementById('selection_group').style.visibility = 'visible';
        }
        startX = c.x;
        startY = c.y;
    }
};

// --- Color Helpers ---
var rgbToHex = function (r, g, b) {
    var toHex = function (c) { return c.toString(16).padStart(2, '0').toUpperCase(); };
    return "#" + toHex(r) + toHex(g) + toHex(b);
};

// --- Mouse Move ---
window.addEventListener('mousemove', function (e) {
    var hud = document.getElementById('mouse_hud');
    var containerRect = container.getBoundingClientRect();

    var isInsideView = (
        e.clientX >= containerRect.left &&
        e.clientX <= containerRect.right &&
        e.clientY >= containerRect.top &&
        e.clientY <= containerRect.bottom
    );

    var c = getImgCoords(e);
    mouseImgX = c.x;
    mouseImgY = c.y;

    var posX = Math.floor(c.x);
    var posY = Math.floor(c.y);
    var W = img.naturalWidth;
    var H = img.naturalHeight;

    if (isInsideView && posX >= 0 && posX < W && posY >= 0 && posY < H) {
        is_image_mouseover = true;
        if (!contextMenuOpen && hud.style.display !== 'flex') hud.style.display = 'flex';
        if (contextMenuOpen) hud.style.display = 'none';
        hud.style.left = (e.clientX + 15) + 'px';
        hud.style.top = (e.clientY + 15) + 'px';

        try {
            var p = ctx.getImageData(posX, posY, 1, 1).data;
            var hexStr = rgbToHex(p[0], p[1], p[2]);
            document.getElementById('hud_coords').textContent = posX + ', ' + posY;
            document.getElementById('hud_hex').textContent = hexStr;
            document.getElementById('hud_color_swatch').style.backgroundColor = hexStr;
            // Update legacy mouse_move_xyc for gpapi compatibility
            mouse_move_xyc = { x: posX, y: posY, c: hexStr.substring(1) };
        } catch (err) {}
    } else {
        is_image_mouseover = false;
        if (hud.style.display !== 'none') hud.style.display = 'none';
    }

    if (mode === 'panning') {
        var dx = e.clientX - startX;
        var dy = e.clientY - startY;
        if (Math.abs(dx) > 2 || Math.abs(dy) > 2) didRightDrag = true;
        offsetX += dx;
        offsetY += dy;
        startX = e.clientX;
        startY = e.clientY;
        updateStyleLock();
        return;
    }

    if (!mode) return;

    var dx = c.x - startX, dy = c.y - startY;

    if (mode === 'drawing') {
        var endX = Math.max(0, Math.min(c.x, W));
        var endY = Math.max(0, Math.min(c.y, H));
        box.w = endX - box.x;
        box.h = endY - box.y;
    }
    else if (mode === 'moving') {
        var newX = box.x + dx;
        var newY = box.y + dy;
        if (newX < 0) newX = 0;
        else if (newX + box.w > W) newX = W - box.w;
        if (newY < 0) newY = 0;
        else if (newY + box.h > H) newY = H - box.h;
        box.x = newX;
        box.y = newY;
        startX = c.x; startY = c.y;
    }
    else if (mode === 'resizing') {
        if (activeHandle.includes('e')) box.w = Math.max(0, Math.min(c.x, W) - box.x);
        if (activeHandle.includes('w')) {
            var oldRight = box.x + box.w;
            box.x = Math.max(0, Math.min(c.x, oldRight));
            box.w = oldRight - box.x;
        }
        if (activeHandle.includes('s')) box.h = Math.max(0, Math.min(c.y, H) - box.y);
        if (activeHandle.includes('n')) {
            var oldBottom = box.y + box.h;
            box.y = Math.max(0, Math.min(c.y, oldBottom));
            box.h = oldBottom - box.y;
        }
        startX = c.x; startY = c.y;
    }
    updateSelectionUI();
});

// --- Mouse Up ---
var lastBoxState = { x: 0, y: 0, w: 0, h: 0 };

window.addEventListener('mouseup', function () {
    container.classList.remove('grabbing');

    if (mode && mode !== 'panning') {
        if (box.w < 0) { box.x += box.w; box.w = Math.abs(box.w); }
        if (box.h < 0) { box.y += box.h; box.h = Math.abs(box.h); }

        var isChanged = box.x !== lastBoxState.x ||
            box.y !== lastBoxState.y ||
            box.w !== lastBoxState.w ||
            box.h !== lastBoxState.h;

        if (isChanged) {
            var wasDrawing = (mode === 'drawing');
            if (box.w < 2 || box.h < 2) {
                box = { x: 0, y: 0, w: 0, h: 0 };
                updateSelectionUI();
            } else {
                var l = Math.floor(box.x);
                var t = Math.floor(box.y);
                var r = Math.floor(box.x + box.w);
                var b2 = Math.floor(box.y + box.h);
                api_sys_copy(l + ',' + t + ',' + r + ',' + b2);

                // 新建选区完成后自动放大到选区
                if (wasDrawing) {
                    setTimeout(function () { animateZoomToSelection(); }, 50);
                }
            }
            // Notify iframe of selection change
            if (typeof gp_rect_change === 'function') gp_rect_change();
            lastBoxState = { x: box.x, y: box.y, w: box.w, h: box.h };
        }
    }
    mode = null;
});

// --- Selection UI ---
function updateSelectionUI() {
    var ux = box.w < 0 ? box.x + box.w : box.x;
    var uy = box.h < 0 ? box.y + box.h : box.y;
    var uw = Math.abs(box.w);
    var uh = Math.abs(box.h);

    var sRect = document.getElementById('selection_rect');
    sRect.setAttribute('x', ux);
    sRect.setAttribute('y', uy);
    sRect.setAttribute('width', uw);
    sRect.setAttribute('height', uh);

    var hPos = {
        nw: [ux, uy], n: [ux + uw / 2, uy], ne: [ux + uw, uy],
        e: [ux + uw, uy + uh / 2], se: [ux + uw, uy + uh],
        s: [ux + uw / 2, uy + uh], sw: [ux, uy + uh], w: [ux, uy + uh / 2]
    };
    for (var id in hPos) {
        var h = document.getElementById('h_' + id);
        if (h) { h.setAttribute('cx', hPos[id][0]); h.setAttribute('cy', hPos[id][1]); }
    }

    var selGroup = document.getElementById('selection_group');
    var infoPanel = document.getElementById('info_selection_box');
    var rangeDisplay = document.getElementById('sel_range_text');
    var dimGroup = document.getElementById('selection_dim_group');
    var svg = document.getElementById('svg_layer');

    if (uw >= 3 && uh >= 3) {
        selGroup.style.visibility = 'visible';
        if (infoPanel) infoPanel.style.display = 'block';

        // 暗化遮罩：选区外的四个矩形
        if (dimGroup && svg) {
            var vb = svg.getAttribute('viewBox');
            if (vb) {
                var vp = vb.split(/\s+/).map(Number);
                var vx = vp[0], vy = vp[1], vw = vp[2], vh = vp[3];
                var vr = vx + vw, vb2 = vy + vh;

                var dt = document.getElementById('dim_top');
                var db = document.getElementById('dim_bottom');
                var dl = document.getElementById('dim_left');
                var dr = document.getElementById('dim_right');

                dt.setAttribute('x', vx); dt.setAttribute('y', vy);
                dt.setAttribute('width', vw); dt.setAttribute('height', Math.max(0, uy - vy));

                db.setAttribute('x', vx); db.setAttribute('y', uy + uh);
                db.setAttribute('width', vw); db.setAttribute('height', Math.max(0, vb2 - uy - uh));

                dl.setAttribute('x', vx); dl.setAttribute('y', uy);
                dl.setAttribute('width', Math.max(0, ux - vx)); dl.setAttribute('height', uh);

                dr.setAttribute('x', ux + uw); dr.setAttribute('y', uy);
                dr.setAttribute('width', Math.max(0, vr - ux - uw)); dr.setAttribute('height', uh);

                dimGroup.style.display = '';
            }
        }

        var l = Math.floor(ux);
        var t = Math.floor(uy);
        var r = Math.floor(ux + uw);
        var b = Math.floor(uy + uh);

        if (rangeDisplay) {
            var sw = r - l, sh = b - t;
            rangeDisplay.textContent = '[' + l + ', ' + t + ', ' + r + ', ' + b + '] - ' + sw + 'x' + sh;
        }
    } else {
        selGroup.style.visibility = 'hidden';
        if (dimGroup) dimGroup.style.display = 'none';
        if (infoPanel) infoPanel.style.display = 'none';
    }
}

// --- Context Menu ---
// 始终阻止原生 contextmenu（Safari 上 contextmenu 在 mousedown 就触发，
// 无法在此判断是否拖拽），改为在 mouseup 时手动触发。
var rightBtnDown = false;
document.addEventListener('contextmenu', function (e) {
    e.preventDefault();
    e.stopImmediatePropagation();
}, true);

container.addEventListener('mousedown', function (e) {
    if (e.button === 2 || (e.button === 0 && e.ctrlKey)) {
        rightBtnDown = true;
    }
});

window.addEventListener('mouseup', function (e) {
    if (rightBtnDown && (e.button === 2 || (e.button === 0 && e.ctrlKey))) {
        rightBtnDown = false;
        if (!didRightDrag) {
            right_click_xyc = { x: mouse_move_xyc.x, y: mouse_move_xyc.y, c: mouse_move_xyc.c };
            var target = document.getElementById('img_preview');
            if (target) {
                $(target).contextMenu({ x: e.clientX, y: e.clientY });
            }
        }
        didRightDrag = false;
    }
});

// --- Keyboard ---
window.addEventListener('keydown', function (e) {
    if (e.key === 'Control') {
        container.style.cursor = 'grab';
    }
    if (e.key >= '0' && e.key <= '9') {
        var x = Math.floor(mouseImgX);
        var y = Math.floor(mouseImgY);
        try {
            var p = ctx.getImageData(x, y, 1, 1).data;
            var hexColor = rgbToHex(p[0], p[1], p[2]);
            mouse_move_xyc = { x: x, y: y, c: hexColor.substring(1) };
            // Notify iframe
            var gpframe = document.getElementById("gpiframe");
            if (gpframe && gpframe.contentWindow && gpframe.contentWindow.on_color) {
                gpframe.contentWindow.on_color(parseInt(e.key), mouse_move_xyc);
            }
            $("#header_color_current").text(x + ',' + y + ',' + hexColor);
            api_sys_copy(x + ',' + y + ',' + hexColor);
        } catch (err) {}
    }
});

window.addEventListener('keyup', function (e) {
    if (e.key === 'Control') {
        container.style.cursor = '';
    }
});

// --- Reset View ---
window.resetViewToFit = function (padding) {
    padding = padding || 10;
    var containerRect = container.getBoundingClientRect();
    if (!img.naturalWidth || !img.naturalHeight || containerRect.width === 0) return;

    var availableW = containerRect.width - padding * 2;
    var availableH = containerRect.height - padding * 2;

    var scaleW = availableW / img.naturalWidth;
    var scaleH = availableH / img.naturalHeight;
    scale = Math.min(scaleW, scaleH, 1);

    offsetX = (containerRect.width - img.naturalWidth * scale) / 2;
    offsetY = padding;

    updateStyleLock();
};

// --- Zoom helpers ---
function zoomToSelection() {
    var containerRect = container.getBoundingClientRect();
    var uw = Math.abs(box.w);
    var uh = Math.abs(box.h);
    if (uw < 5 || uh < 5) return null;
    var ux = box.w < 0 ? box.x + box.w : box.x;
    var uy = box.h < 0 ? box.y + box.h : box.y;
    var centerX = ux + uw / 2;
    var centerY = uy + uh / 2;
    var padding = 40;
    var targetScale = Math.min((containerRect.width - padding) / uw, (containerRect.height - padding) / uh, 20);
    var targetOffsetX = containerRect.width / 2 - centerX * targetScale;
    var targetOffsetY = containerRect.height / 2 - centerY * targetScale;
    return { scale: targetScale, offsetX: targetOffsetX, offsetY: targetOffsetY };
}

function animateZoomTo(target) {
    if (!target) return;
    transBox.style.transition = "all 0.4s cubic-bezier(0.25, 1, 0.5, 1)";
    scale = target.scale;
    offsetX = target.offsetX;
    offsetY = target.offsetY;
    updateStyleLock();
    setTimeout(function () { transBox.style.transition = "none"; }, 400);
}

function animateZoomToSelection() {
    var target = zoomToSelection();
    if (target) animateZoomTo(target);
}

// --- Double Click ---
container.ondblclick = function (e) {
    if (e.target.id === 'container_img' || e.target.classList.contains('screen-img-shower')) {
        window.resetViewToFit(10);
    }
};

var selRect = document.getElementById('selection_rect');
if (selRect) {
    selRect.ondblclick = function (e) {
        e.stopPropagation();
        var target = zoomToSelection();
        if (!target) return;
        var isAlreadyAligned =
            Math.abs(scale - target.scale) < 0.01 &&
            Math.abs(offsetX - target.offsetX) < 2 &&
            Math.abs(offsetY - target.offsetY) < 2;
        if (!isAlreadyAligned) {
            animateZoomTo(target);
        } else {
            transBox.style.transition = "all 0.4s cubic-bezier(0.25, 1, 0.5, 1)";
            window.resetViewToFit(10);
            setTimeout(function () { transBox.style.transition = "none"; }, 400);
        }
    };
}

// --- Show Image (Android version) ---
// noTab=true: just replace current image without creating/switching tabs (e.g. GP result)
function showImg(url, noTab) {
    var cleanPath = api_clean_image_path(url);
    if (!noTab) {
        addOrActivateTab(cleanPath);
    }
    _loadImage(url);
}

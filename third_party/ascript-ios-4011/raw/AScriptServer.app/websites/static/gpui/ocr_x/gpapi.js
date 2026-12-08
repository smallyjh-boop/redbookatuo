var api;
var gp;
var task = { params: "" };

// Current analysis results: [{char, font_code, w}]
var segResults = [];
// Font library content: [{char, font_code, count}]
var libChars = {};
// Duplicate resolution state
var dupQueue = [];
var dupAction = null;
var dupApplyAll = false;
// 字库搜索关键词
var libSearchKeyword = "";

function on_load(p_gp, gp_api) {
    gp = p_gp;
    api = gp_api;
    bindEvents();
    genCode();
    loadModules();
}

function bindEvents() {
    $("#cfg_rect, #cfg_fontlib, #cfg_color, #cfg_tolerance").on("change input", genCode);
    $("#cfg_with_coord").on("change", genCode);

    // 字库搜索
    $("#lib_search").on("input", function () {
        libSearchKeyword = $(this).val() || "";
        $("#btn_clear_search").toggle(libSearchKeyword.length > 0);
        showLibGrid();
    });
    $("#btn_clear_search").click(function () {
        $("#lib_search").val("").trigger("input").focus();
    });

    $("#btn_analyze").click(runAnalyze);
    $("#btn_save_all").click(saveAll);
    $("#btn_test").click(runTest);

    // Fill text into segment inputs
    $("#btn_fill_text").click(function () {
        var text = $("#cfg_text").val().trim();
        if (!text) return;
        for (var i = 0; i < text.length && i < segResults.length; i++) {
            $("#seg_input_" + i).val(text[i]);
            segResults[i].char = text[i];
        }
    });

    $("#btn_clear_seg").click(function () {
        $("#seg_panel").hide();
        segResults = [];
        $("#btn_save").prop("disabled", true);
    });

    $("#btn_clear_lib").click(function () {
        if (confirm("确定清空字库？")) {
            clearFontLib();
        }
    });

    $("#btn_copy").click(function () {
        var code = $("#code_display").text();
        copyText(code);
        var btn = $(this);
        btn.html('<i class="bi bi-check" style="margin-right:3px; color:#5cc9a7;"></i>Copied');
        setTimeout(function () { btn.html('<i class="bi bi-clipboard" style="margin-right:3px;"></i>COPY'); }, 1500);
    });

    $.contextMenu({
        selector: "#code_display",
        trigger: 'right',
        items: { copy_all: { name: "复制代码", callback: function () { copyText($("#code_display").text()); } } }
    });

    // New font lib button
    $("#btn_new_fontlib").click(function () {
        var name = prompt("输入新字库文件名:", "myfont.t");
        if (!name) return;
        name = name.trim();
        if (!name.endsWith(".t") && !name.endsWith(".font") && !name.endsWith(".lib")) {
            name += ".t";
        }
        if ($("#cfg_fontlib option[value='" + name + "']").length === 0) {
            $("#cfg_fontlib").append('<option value="' + name + '">' + name + '</option>');
        }
        $("#cfg_fontlib").val(name);
        loadFontLib();
        genCode();
    });

    // Duplicate dialog buttons
    $("#dup_append").click(function () { resolveDup("append"); });
    $("#dup_replace").click(function () { resolveDup("replace"); });
    $("#dup_skip").click(function () { resolveDup("skip"); });

    // Forward number keys for color picking
    $(document).on('keydown', function (e) {
        if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
        if (e.key >= '0' && e.key <= '9') {
            if (window.parent && typeof window.parent.dispatchEvent === 'function') {
                window.parent.dispatchEvent(new KeyboardEvent('keydown', {
                    key: e.key, code: e.code, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, altKey: e.altKey, bubbles: true
                }));
            }
        }
    });
}

function on_color(key, color) {
    if (key === '1' || key === 1) {
        $("#cfg_color").val("#" + color.c);
        $("#color_swatch").css("background-color", "#" + color.c);
        genCode();
    }
}

function on_reload(p_gp) { gp = p_gp; }

function on_rect(rect) {
    if (rect && rect.length >= 4) {
        $("#cfg_rect").val(rect.join(","));
    } else {
        $("#cfg_rect").val("");
    }
    genCode();
}

function applyRectInput(el) {
    var val = (el.value || '').trim();
    if (!val) { $("#cfg_rect").val(''); genCode(); return; }
    var parts = val.split(/[,，\s]+/).map(Number);
    if (parts.length >= 4 && parts.every(function(n){ return !isNaN(n); })) {
        try { window.parent.gpapi.image.set_rect(parts, true); } catch(e) {}
    }
    genCode();
}

function on_data(data) { }

function loadModules() {
    try {
        api.module.get_all(function (data) {
            var sel = $("#cfg_module");
            sel.empty();
            if (data && data.data) {
                if (!api.module) api.module = {};
                api.module.all = data.data;
                var sorted = data.data.slice().sort(function (a, b) {
                    return (b.lastModified || 0) - (a.lastModified || 0);
                });
                sorted.forEach(function (m) {
                    var idx = data.data.indexOf(m);
                    sel.append('<option value="' + idx + '">' + m.name + '</option>');
                });
                if (sorted.length > 0) {
                    sel.val(data.data.indexOf(sorted[0]));
                }
            }
            listFontFiles();
        });
    } catch (e) { }
}

function getModulePath() {
    var idx = parseInt($("#cfg_module").val()) || 0;
    try {
        if (api.module && api.module.all && api.module.all[idx]) {
            return api.module.all[idx].path;
        }
    } catch (e) { }
    return "";
}

function listFontFiles() {
    var modulePath = getModulePath();
    if (!modulePath) return;
    var baseUrl = window.parent.baseUrl || '';

    var pyCode = 'import os, json\n';
    pyCode += '_dir = r"' + modulePath + '/res"\n';
    pyCode += '_files = []\n';
    pyCode += 'if os.path.exists(_dir):\n';
    pyCode += '    for f in os.listdir(_dir):\n';
    pyCode += '        if f.endswith(".t") or f.endswith(".font") or f.endswith(".lib"):\n';
    pyCode += '            _files.append(f)\n';
    pyCode += '_result = json.dumps(_files)\n';

    $.ajax({
        url: baseUrl + '/api/gp/eval',
        type: 'post',
        timeout: 10000,
        data: { code: pyCode },
        success: function (res) {
            if (res.code == 1) {
                try {
                    var files = JSON.parse(res.data);
                    var sel = $("#cfg_fontlib");
                    var curVal = sel.val();
                    sel.empty();
                    sel.append('<option value="font.t">font.t (新建)</option>');
                    for (var i = 0; i < files.length; i++) {
                        if (files[i] !== "font.t") {
                            sel.append('<option value="' + files[i] + '">' + files[i] + '</option>');
                        }
                    }
                    // 已有 font.t 则标记
                    if (files.indexOf("font.t") >= 0) {
                        sel.find('option[value="font.t"]').text("font.t");
                    }
                    if (curVal) sel.val(curVal);
                    loadFontLib();
                } catch (e) { }
            }
        }
    });
}

// --- Code generation ---

function genCode() {
    var fontlib = $("#cfg_fontlib").val() || "font.t";
    var rect = $("#cfg_rect").val().trim();

    var enhLines = [];
    try { enhLines = api.enhance.getCodeLines(); } catch(e) {}
    var hasEnh = enhLines.length > 0;

    var code = 'from ascript.ios.screen.gp_tasks import OcrX\nfrom ascript.ios.system import R\n';
    if (hasEnh) {
        code += enhLines.join('\n') + '\n\n';
    } else {
        code += '\n';
    }

    var withCoord = $("#cfg_with_coord").is(":checked");
    var params = 'R.res("' + fontlib + '")';
    if (rect) params += ', rect=[' + rect + ']';
    if (hasEnh) params += ', image=img';

    if (withCoord) {
        code += 'res = OcrX.matrix_detail(' + params + ')\n';
        code += '# res = {"result": "文字", "chars": [{"text":"A","x":0,"y":0,"w":8,"h":12}, ...]}\n';
        code += 'if res:\n';
        code += '    print(res["result"])';
    } else {
        code += 'res = OcrX.matrix(' + params + ')\n';
        code += '# 仅返回识别文本 (快), 如需字符坐标勾选 "返回坐标" 切换到 matrix_detail\n';
        code += 'if res:\n';
        code += '    print(res)';
    }

    task.params = params;
    $("#code_display").text(code);
}

// --- Analyze (batch segment) ---

function runAnalyze() {
    var color = $("#cfg_color").val().trim();
    var tolerance = parseInt($("#cfg_tolerance").val()) || 30;
    var rect = $("#cfg_rect").val().trim();

    if (!color) { alert("请先取色（键盘1取前景色）"); return; }
    if (!rect) { alert("请先圈选文字区域"); return; }

    $("#btn_analyze_content").html('<span class="spinner-border spinner-border-sm" style="width:14px;height:14px;border-width:2px;margin-right:4px;"></span>分析中...');
    $("#btn_analyze").prop('disabled', true);

    var imagePath = window.parent.source_path || '';
    var baseUrl = window.parent.baseUrl || '';

    // Build tolerance hex string
    var tolHex = tolerance.toString(16).padStart(2, '0');
    var colorWithTol = color + '-#' + tolHex + tolHex + tolHex;

    var rectArr = rect.split(',');

    // Python code: binarize with PIL/numpy, segment by columns, generate font code
    var pyCode = 'import json, numpy as np\n';
    pyCode += 'from PIL import Image\n';
    pyCode += '_bmp = Image.open(r"' + imagePath + '").convert("RGB")\n';
    pyCode += '_x,_y,_r,_b = ' + rectArr[0] + ',' + rectArr[1] + ',' + rectArr[2] + ',' + rectArr[3] + '\n';
    pyCode += '_crop = _bmp.crop((_x, _y, _r, _b))\n';
    pyCode += '_w, _h = _crop.size\n';
    pyCode += '\n';
    pyCode += '# Parse target color and tolerance\n';
    pyCode += '_tc = "' + color + '"\n';
    pyCode += '_tol = ' + tolerance + '\n';
    pyCode += '_tr = int(_tc[1:3], 16)\n';
    pyCode += '_tg = int(_tc[3:5], 16)\n';
    pyCode += '_tb = int(_tc[5:7], 16)\n';
    pyCode += '\n';
    pyCode += '# Binarize: pixels close to target color -> 1, else -> 0\n';
    pyCode += '_arr = np.array(_crop)\n';
    pyCode += '_dr = np.abs(_arr[:,:,0].astype(int) - _tr) <= _tol\n';
    pyCode += '_dg = np.abs(_arr[:,:,1].astype(int) - _tg) <= _tol\n';
    pyCode += '_db = np.abs(_arr[:,:,2].astype(int) - _tb) <= _tol\n';
    pyCode += '_bin = (_dr * _dg * _db).astype(np.uint8)\n';
    pyCode += '\n';
    pyCode += '# Scan columns for foreground\n';
    pyCode += '_col_fg = [bool(_bin[:, c].any()) for c in range(_w)]\n';
    pyCode += '\n';
    pyCode += '# Find segments\n';
    pyCode += '_segs = []\n';
    pyCode += '_in_char = False\n';
    pyCode += '_s = 0\n';
    pyCode += 'for c in range(_w):\n';
    pyCode += '    if _col_fg[c] and not _in_char:\n';
    pyCode += '        _s = c\n';
    pyCode += '        _in_char = True\n';
    pyCode += '    elif not _col_fg[c] and _in_char:\n';
    pyCode += '        _segs.append((_s, c))\n';
    pyCode += '        _in_char = False\n';
    pyCode += 'if _in_char:\n';
    pyCode += '    _segs.append((_s, _w))\n';
    pyCode += '\n';
    pyCode += '# Generate binary preview for each segment\n';
    pyCode += '_chars = []\n';
    pyCode += 'for i, (s, e) in enumerate(_segs):\n';
    pyCode += '    _seg = _bin[:, s:e]\n';
    pyCode += '    _ch, _cw = _seg.shape\n';
    pyCode += '    _rows = []\n';
    pyCode += '    for _ry in range(_ch):\n';
    pyCode += '        _row = "".join("1" if _seg[_ry, _rx] else "0" for _rx in range(_cw))\n';
    pyCode += '        _rows.append(_row)\n';
    pyCode += '    _chars.append({"char": "", "font_code": "", "x": s, "w": _cw, "h": _ch, "bits": _rows, "seg_start": s, "seg_end": e})\n';
    pyCode += '_result = json.dumps({"chars": _chars})\n';

    $.ajax({
        url: baseUrl + '/api/gp/eval',
        type: 'post',
        timeout: 30000,
        data: { code: pyCode, image: imagePath },
        success: function (res) {
            resetAnalyzeBtn();
            if (res.code == 1) {
                handleAnalyzeResult(res.data);
            } else {
                alert(res.msg || '分析出错');
            }
        },
        error: function (xhr, status) {
            resetAnalyzeBtn();
            alert(status === 'timeout' ? '分析超时' : '请求失败');
        }
    });
}

function resetAnalyzeBtn() {
    $("#btn_analyze_content").html('<i class="bi bi-grid-3x3-gap" style="margin-right:4px;"></i>分析分割');
    $("#btn_analyze").prop('disabled', false);
}

function handleAnalyzeResult(data) {
    var parsed;
    try { parsed = JSON.parse(data); } catch (e) { alert("解析结果失败"); return; }

    if (parsed.error) {
        alert(parsed.error);
        return;
    }

    segResults = parsed.chars || [];
    // Mark none as deleted
    for (var i = 0; i < segResults.length; i++) {
        segResults[i]._deleted = false;
    }
    showSegPreview();
    $("#row_text").show(); // Show quick-fill option
}

function showSegPreview() {
    var list = $("#seg_list");
    list.empty();
    var active = segResults.filter(function (r) { return !r._deleted; });
    $("#seg_count").text(active.length);
    $("#seg_panel").css("display", "flex");

    for (var i = 0; i < segResults.length; i++) {
        var r = segResults[i];
        if (r._deleted) continue;

        var isSaved = r._saved;
        var cls = 'seg-item' + (isSaved ? ' saved' : '');
        var curChar = r.char || '';

        var html = '<div class="' + cls + '" data-idx="' + i + '" style="flex-direction:column; gap:3px; padding:6px 4px; min-width:44px;">';
        html += '<canvas id="seg_cv_' + i + '" style="border:1px solid var(--divider-color);"></canvas>';
        if (isSaved) {
            html += '<span style="font-size:12px; font-weight:bold; color:#5cc9a7;">' + curChar + ' <i class="bi bi-check-circle-fill" style="font-size:10px;"></i></span>';
            html += '<span class="seg-btn seg-btn-del seg-btn-unsave" data-idx="' + i + '" title="从字库删除"><i class="bi bi-trash"></i></span>';
        } else {
            html += '<input class="seg-input" id="seg_input_' + i + '" data-idx="' + i + '" value="' + curChar + '" placeholder="?">';
            html += '<div class="seg-actions">';
            html += '<span class="seg-btn seg-btn-save" data-idx="' + i + '" title="单独保存"><i class="bi bi-check-lg"></i></span>';
            html += '<span class="seg-btn seg-btn-del" data-idx="' + i + '" title="删除"><i class="bi bi-x-lg"></i></span>';
            html += '</div>';
        }
        html += '</div>';

        // Merge button between non-deleted segments
        var nextActive = -1;
        for (var j = i + 1; j < segResults.length; j++) {
            if (!segResults[j]._deleted) { nextActive = j; break; }
        }
        if (nextActive > 0) {
            html += '<span class="seg-merge-btn" data-merge="' + i + '" data-merge-next="' + nextActive + '" title="合并"><i class="bi bi-link-45deg"></i></span>';
        }

        list.append(html);

        if (r.bits && r.bits.length > 0) {
            renderBits('seg_cv_' + i, r.bits, r.w);
        }
    }

    // Click canvas to open pixel editor
    $(".seg-item canvas").off("click").on("click", function () {
        var idx = parseInt($(this).closest(".seg-item").data("idx"));
        if (segResults[idx] && !segResults[idx]._saved) {
            openPixelEditor(idx);
        }
    });

    // Bind input change
    $(".seg-input").off("input").on("input", function () {
        var idx = parseInt($(this).data("idx"));
        segResults[idx].char = $(this).val();
    });

    // Enter key on input → save
    $(".seg-input").off("keydown").on("keydown", function (e) {
        if (e.key === "Enter") {
            var idx = parseInt($(this).data("idx"));
            saveSingleSeg(idx);
        }
    });

    // Bind single save
    $(".seg-btn-save").off("click").on("click", function () {
        var idx = parseInt($(this).data("idx"));
        saveSingleSeg(idx);
    });

    // Bind delete (unsaved)
    $(".seg-btn-del:not(.seg-btn-unsave)").off("click").on("click", function () {
        var idx = parseInt($(this).data("idx"));
        segResults[idx]._deleted = true;
        showSegPreview();
    });

    // Bind unsave (delete saved item from lib)
    $(".seg-btn-unsave").off("click").on("click", function () {
        var idx = parseInt($(this).data("idx"));
        var r = segResults[idx];
        if (!r || !r._saved || !r.char) return;
        unsaveSeg(idx);
    });

    // Bind merge buttons
    $(".seg-merge-btn").off("click").on("click", function () {
        var idx = parseInt($(this).attr("data-merge"));
        var nextIdx = parseInt($(this).attr("data-merge-next"));
        mergeSegmentsAt(idx, nextIdx);
    });
}

function mergeSegmentsAt(idxA, idxB) {
    if (idxA < 0 || idxB < 0) return;
    var a = segResults[idxA];
    var b = segResults[idxB];
    if (!a || !b) return;

    var merged = mergeBitsHorizontal(a, b);
    merged.char = a.char || b.char || '';
    merged.needsRegen = true;
    merged._deleted = false;

    // Replace A with merged, mark B as deleted
    segResults[idxA] = merged;
    segResults[idxB]._deleted = true;

    showSegPreview();
}

function mergeBitsHorizontal(a, b) {
    var aBits = a.bits || [];
    var bBits = b.bits || [];
    var aW = aBits.length > 0 ? aBits[0].length : 0;
    var bW = bBits.length > 0 ? bBits[0].length : 0;
    var h = Math.max(aBits.length, bBits.length);

    // Gap between the two segments (from their original x positions)
    var gap = 0;
    if (a.seg_end !== undefined && b.seg_start !== undefined) {
        gap = b.seg_start - a.seg_end;
    } else if (b.x !== undefined && a.x !== undefined && a.w !== undefined) {
        gap = b.x - (a.x + a.w);
    }
    if (gap < 0) gap = 0;

    var mergedW = aW + gap + bW;
    var bits = [];
    for (var y = 0; y < h; y++) {
        var row = '';
        row += (y < aBits.length) ? aBits[y] : '0'.repeat(aW);
        row += '0'.repeat(gap);
        row += (y < bBits.length) ? bBits[y] : '0'.repeat(bW);
        bits.push(row);
    }

    return {
        char: '?',
        font_code: '',
        x: a.x !== undefined ? a.x : 0,
        w: mergedW,
        h: h,
        bits: bits,
        seg_start: a.seg_start !== undefined ? a.seg_start : a.x,
        seg_end: b.seg_end !== undefined ? b.seg_end : (b.x + b.w)
    };
}

function renderBitsLarge(canvasId, bits, charW) {
    var h = bits.length;
    var w = bits[0].length;
    var scale = Math.max(3, Math.min(6, Math.floor(80 / Math.max(w, h))));
    var canvas = document.getElementById(canvasId);
    if (!canvas) return;
    canvas.width = w * scale;
    canvas.height = h * scale;
    canvas.style.width = (w * scale) + 'px';
    canvas.style.height = (h * scale) + 'px';
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#1e1e1e';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#4fc1ff';
    for (var y = 0; y < h; y++) {
        var row = bits[y];
        for (var x = 0; x < row.length; x++) {
            if (row[x] === '1') {
                ctx.fillRect(x * scale, y * scale, scale - 1, scale - 1);
            }
        }
    }
}

function renderBits(canvasId, bits, charW) {
    var h = bits.length;
    var w = bits[0].length;
    // Scale: each pixel = 2x2 or 3x3 depending on size
    var scale = w <= 10 ? 3 : (w <= 20 ? 2 : 1);
    var canvas = document.getElementById(canvasId);
    if (!canvas) return;
    canvas.width = w * scale;
    canvas.height = h * scale;
    canvas.style.width = (w * scale) + 'px';
    canvas.style.height = (h * scale) + 'px';
    var ctx = canvas.getContext('2d');

    // Background
    ctx.fillStyle = '#1e1e1e';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Foreground pixels
    ctx.fillStyle = '#4fc1ff';
    for (var y = 0; y < h; y++) {
        var row = bits[y];
        for (var x = 0; x < row.length; x++) {
            if (row[x] === '1') {
                ctx.fillRect(x * scale, y * scale, scale, scale);
            }
        }
    }
}

// --- Pixel Editor ---

var peIdx = -1;
var peBits = [];
var peOrigBits = [];
var peBaseCellSize = 12;  // initial cell size (computed from available space)
var peZoom = 1;
var peOffX = 0, peOffY = 0;  // pan offset in canvas pixels
var peDrawing = false;
var peDrawVal = '0';
var peRightDrag = false;
var peRightStartX = 0, peRightStartY = 0;
var peOffStartX = 0, peOffStartY = 0;

function openPixelEditor(idx) {
    var r = segResults[idx];
    if (!r || !r.bits || r.bits.length === 0) return;
    peIdx = idx;
    peOrigBits = r.bits.map(function (row) { return row; });
    peBits = r.bits.map(function (row) { return row; });
    peZoom = 1;
    peOffX = 0;
    peOffY = 0;
    $("#pe_info").text(r.w + " x " + r.bits.length + " px");
    $("#pixel_editor").css("display", "flex");
    requestAnimationFrame(function () { renderPixelEditor(); });
}

function renderPixelEditor() {
    var wrap = $("#pe_canvas_wrap");
    wrap.empty();
    var h = peBits.length;
    var w = peBits[0].length;

    // Compute base cell size to fit in view
    var wrapW = wrap.width();
    var wrapH = wrap.height();
    var csW = Math.floor(wrapW / w);
    var csH = Math.floor(wrapH / h);
    peBaseCellSize = Math.max(6, Math.min(csW, csH, 40));

    // Canvas fills the entire wrap area
    var canvas = document.createElement("canvas");
    canvas.id = "pe_cv";
    canvas.width = wrapW;
    canvas.height = wrapH;
    canvas.style.width = wrapW + "px";
    canvas.style.height = wrapH + "px";
    wrap.append(canvas);

    // Center the grid initially
    var gridW = w * peBaseCellSize;
    var gridH = h * peBaseCellSize;
    peOffX = Math.floor((wrapW - gridW) / 2);
    peOffY = Math.floor((wrapH - gridH) / 2);

    peRedraw();

    // Left click: draw/erase pixels
    $(canvas).on("mousedown", function (e) {
        if (e.button !== 0) return;
        peDrawing = true;
        var pos = peMouseToCell(e);
        if (pos) {
            peDrawVal = peBits[pos.y][pos.x] === '1' ? '0' : '1';
            peSetPixel(pos.x, pos.y, peDrawVal);
            peRedraw();
        }
    });
    $(canvas).on("mousemove", function (e) {
        if (peDrawing) {
            var pos = peMouseToCell(e);
            if (pos) {
                peSetPixel(pos.x, pos.y, peDrawVal);
                peRedraw();
            }
        }
    });
    $(document).off("mouseup.pe").on("mouseup.pe", function () {
        peDrawing = false;
        peRightDrag = false;
    });

    // Right click: pan
    $(canvas).on("mousedown", function (e) {
        if (e.button === 2) {
            e.preventDefault();
            peRightDrag = true;
            peRightStartX = e.clientX;
            peRightStartY = e.clientY;
            peOffStartX = peOffX;
            peOffStartY = peOffY;
        }
    });
    $(canvas).on("mousemove", function (e) {
        if (peRightDrag) {
            peOffX = peOffStartX + (e.clientX - peRightStartX);
            peOffY = peOffStartY + (e.clientY - peRightStartY);
            peRedraw();
        }
    });
    wrap.off("contextmenu.pe").on("contextmenu.pe", function (e) { e.preventDefault(); });

    // Scroll wheel: zoom centered on mouse
    wrap.off("wheel.pe").on("wheel.pe", function (e) {
        e.preventDefault();
        var factor = e.originalEvent.deltaY > 0 ? 0.85 : 1.18;
        var newZoom = Math.max(0.3, Math.min(15, peZoom * factor));

        // Mouse position on canvas
        var rect = canvas.getBoundingClientRect();
        var mx = e.clientX - rect.left;
        var my = e.clientY - rect.top;

        // Adjust offset so the point under mouse stays fixed
        peOffX = mx - (mx - peOffX) * (newZoom / peZoom);
        peOffY = my - (my - peOffY) * (newZoom / peZoom);
        peZoom = newZoom;

        peRedraw();
    });
}

function peRedraw() {
    var canvas = document.getElementById("pe_cv");
    if (!canvas) return;
    var ctx = canvas.getContext("2d");
    var h = peBits.length;
    var w = peBits[0].length;
    var cs = peBaseCellSize * peZoom;

    ctx.fillStyle = "#1e1e1e";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    for (var y = 0; y < h; y++) {
        for (var x = 0; x < w; x++) {
            var px = peOffX + x * cs;
            var py = peOffY + y * cs;
            // Skip if off screen
            if (px + cs < 0 || py + cs < 0 || px > canvas.width || py > canvas.height) continue;
            var gap = Math.max(1, Math.floor(cs * 0.06));
            if (peBits[y][x] === '1') {
                ctx.fillStyle = "#4fc1ff";
            } else {
                ctx.fillStyle = "#2a2a2a";
            }
            ctx.fillRect(px, py, cs - gap, cs - gap);
        }
    }
}

function peMouseToCell(e) {
    var canvas = document.getElementById("pe_cv");
    if (!canvas) return null;
    var rect = canvas.getBoundingClientRect();
    var mx = e.clientX - rect.left;
    var my = e.clientY - rect.top;
    var cs = peBaseCellSize * peZoom;
    var x = Math.floor((mx - peOffX) / cs);
    var y = Math.floor((my - peOffY) / cs);
    if (x < 0 || y < 0 || y >= peBits.length || x >= peBits[0].length) return null;
    return { x: x, y: y };
}

function peSetPixel(x, y, val) {
    var row = peBits[y];
    peBits[y] = row.substring(0, x) + val + row.substring(x + 1);
}

function drawPixelGrid(canvas) {
    var ctx = canvas.getContext("2d");
    var h = peBits.length;
    var w = peBits[0].length;
    var cs = peCellSize;

    ctx.fillStyle = "#1e1e1e";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    for (var y = 0; y < h; y++) {
        for (var x = 0; x < w; x++) {
            if (peBits[y][x] === '1') {
                ctx.fillStyle = "#4fc1ff";
                ctx.fillRect(x * cs, y * cs, cs - 1, cs - 1);
            } else {
                // Draw subtle grid
                ctx.fillStyle = "#2a2a2a";
                ctx.fillRect(x * cs, y * cs, cs - 1, cs - 1);
            }
        }
    }
}

function closePixelEditor() {
    $("#pixel_editor").css("display", "none");
    $(document).off("mouseup.pe");
    peIdx = -1;
    peLibMode = false;
}

// Bind editor buttons
$(document).ready(function () {
    $("#pe_cancel, #pe_close").click(function () { closePixelEditor(); });
    $("#pe_reset").click(function () {
        peBits = peOrigBits.map(function (row) { return row; });
        var canvas = document.getElementById("pe_cv");
        if (canvas) drawPixelGrid(canvas);
    });
    $("#pe_confirm").click(function () {
        if (peLibMode) {
            // Editing a library variant
            saveLibVariantEdit();
            peLibMode = false;
            closePixelEditor();
        } else if (peIdx >= 0 && segResults[peIdx]) {
            // Editing a segment
            segResults[peIdx].bits = peBits.map(function (r) { return r; });
            var w = peBits[0].length;
            var h = peBits.length;
            var encodedRows = [];
            for (var y = 0; y < peBits.length; y++) {
                encodedRows.push(encodeBinaryToRadix(peBits[y]));
            }
            var color = $("#cfg_color").val().trim();
            var tolerance = parseInt($("#cfg_tolerance").val()) || 30;
            var tolHex = tolerance.toString(16).padStart(2, '0');
            var colorWithTol = color + '-#' + tolHex + tolHex + tolHex;
            segResults[peIdx].font_code = colorWithTol + "|" + h + "|" + w + "|" + encodedRows.join("&");
            segResults[peIdx].w = w;
            segResults[peIdx].h = peBits.length;
            segResults[peIdx].needsRegen = false;
            showSegPreview();
            closePixelEditor();
        }
    });
});

// --- Save to font library ---

function saveSingleSeg(idx) {
    var r = segResults[idx];
    if (!r || r._deleted || r._saved) return;
    var ch = r.char || $("#seg_input_" + idx).val();
    if (!ch) { alert("请先输入字符"); return; }
    r.char = ch;

    var doSave = function () {
        ensureFontCode(r);
        saveFontLines([{ char: r.char, font_code: r.font_code, action: "append" }], true);
        r._saved = true;
        showSegPreview();
    };

    if (r.needsRegen) {
        regenAndSaveSegments([idx], doSave);
    } else {
        doSave();
    }
}

function unsaveSeg(idx) {
    var r = segResults[idx];
    var ch = r.char;
    var fontCode = r.font_code;
    var modulePath = getModulePath();
    var fontLibName = $("#cfg_fontlib").val() || "font.t";
    if (!modulePath) return;
    var baseUrl = window.parent.baseUrl || '';
    var libPath = modulePath + '/res/' + fontLibName;

    // Delete the exact line (char + font_code) from font lib
    var lineToDelete = ch + '|' + fontCode;
    var escaped = lineToDelete.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

    var pyCode = 'import os\n';
    pyCode += '_lib = r"' + libPath + '"\n';
    pyCode += 'if os.path.exists(_lib):\n';
    pyCode += '    with open(_lib, "r") as f:\n';
    pyCode += '        lines = [l.strip() for l in f.readlines() if l.strip()]\n';
    pyCode += '    _target = \'' + escaped + '\'\n';
    pyCode += '    _found = False\n';
    pyCode += '    _new = []\n';
    pyCode += '    for l in lines:\n';
    pyCode += '        if not _found and l == _target:\n';
    pyCode += '            _found = True\n';
    pyCode += '            continue\n';
    pyCode += '        _new.append(l)\n';
    pyCode += '    with open(_lib, "w") as f:\n';
    pyCode += '        f.write("\\n".join(_new))\n';
    pyCode += '_result = "ok"\n';

    $.ajax({
        url: baseUrl + '/api/gp/eval',
        type: 'post',
        timeout: 10000,
        data: { code: pyCode },
        success: function (res) {
            if (res.code == 1) {
                r._saved = false;
                if (libChars[ch]) {
                    libChars[ch].count--;
                    if (libChars[ch].count <= 0) delete libChars[ch];
                }
                showLibGrid();
                showSegPreview();
            }
        }
    });
}

function saveAll() {
    // Collect non-deleted segments with chars filled
    var toSave = [];
    var missing = [];
    for (var i = 0; i < segResults.length; i++) {
        var r = segResults[i];
        if (r._deleted || r._saved) continue;
        var ch = r.char || $("#seg_input_" + i).val();
        if (!ch) {
            missing.push(i);
            continue;
        }
        r.char = ch;
        toSave.push(i);
    }

    if (missing.length > 0) {
        alert("还有 " + missing.length + " 个片段未填写字符，已跳过");
    }
    if (toSave.length === 0) {
        alert("没有可保存的字符");
        return;
    }

    // Check regen needs
    var needsRegen = toSave.some(function (idx) { return segResults[idx].needsRegen; });
    if (needsRegen) {
        regenAndSaveSegments(toSave, function () {
            var lines = toSave.map(function (idx) {
                ensureFontCode(segResults[idx]);
                return { char: segResults[idx].char, font_code: segResults[idx].font_code, action: "append" };
            });
            saveFontLines(lines);
        });
    } else {
        // Check duplicates
        dupQueue = [];
        dupAction = null;
        dupApplyAll = false;
        $("#dup_apply_all").prop("checked", false);
        _pendingSaveIdxs = toSave;

        for (var i = 0; i < toSave.length; i++) {
            var r = segResults[toSave[i]];
            if (libChars[r.char]) {
                dupQueue.push(toSave[i]);
            }
        }

        if (dupQueue.length > 0) {
            showNextDup();
        } else {
            doSaveAll("append");
        }
    }
}

var _pendingSaveIdxs = [];

function regenAndSaveSegments(idxs, callback) {
    var imagePath = window.parent.source_path || '';
    var baseUrl = window.parent.baseUrl || '';
    var color = $("#cfg_color").val().trim();
    var tolerance = parseInt($("#cfg_tolerance").val()) || 30;
    var rect = $("#cfg_rect").val().trim();
    var tolHex = tolerance.toString(16).padStart(2, '0');
    var colorWithTol = color + '-#' + tolHex + tolHex + tolHex;
    var rp = rect.split(',');

    var pyCode = 'import json, numpy as np\n';
    pyCode += 'from PIL import Image\n';
    pyCode += '_bmp = Image.open(r"' + imagePath + '").convert("RGB")\n';
    pyCode += '_crop = _bmp.crop((' + rp[0] + ',' + rp[1] + ',' + rp[2] + ',' + rp[3] + '))\n';
    pyCode += '_arr = np.array(_crop)\n';
    pyCode += '_tc = "' + color + '"\n';
    pyCode += '_tol = ' + tolerance + '\n';
    pyCode += '_tr,_tg,_tb = int(_tc[1:3],16),int(_tc[3:5],16),int(_tc[5:7],16)\n';
    pyCode += '_dr = np.abs(_arr[:,:,0].astype(int)-_tr)<=_tol\n';
    pyCode += '_dg = np.abs(_arr[:,:,1].astype(int)-_tg)<=_tol\n';
    pyCode += '_db = np.abs(_arr[:,:,2].astype(int)-_tb)<=_tol\n';
    pyCode += '_bin = (_dr * _dg * _db).astype(np.uint8)\n';
    pyCode += '_h,_w = _bin.shape\n';
    pyCode += '_results = []\n';

    var hasRegen = false;
    for (var i = 0; i < idxs.length; i++) {
        var r = segResults[idxs[i]];
        if (r.needsRegen && r.seg_start !== undefined) {
            hasRegen = true;
            pyCode += '_seg = _bin[:, ' + r.seg_start + ':' + r.seg_end + ']\n';
            pyCode += '_ch,_cw = _seg.shape\n';
            pyCode += '_fc_parts = []\n';
            pyCode += 'for _ry in range(_ch):\n';
            pyCode += '    _fc_parts.append("".join("1" if _seg[_ry,_rx] else "0" for _rx in range(_cw)))\n';
            pyCode += '_fc = str(_cw)+"."+str(_ch)+"."+".".join(_fc_parts)\n';
            pyCode += '_results.append({"i":' + idxs[i] + ',"fc":_fc})\n';
        }
    }
    pyCode += '_result = json.dumps(_results)\n';

    if (!hasRegen) { callback(); return; }

    $.ajax({
        url: baseUrl + '/api/gp/eval',
        type: 'post',
        timeout: 15000,
        data: { code: pyCode, image: imagePath },
        success: function (res) {
            if (res.code == 1) {
                try {
                    var regens = JSON.parse(res.data);
                    for (var j = 0; j < regens.length; j++) {
                        segResults[regens[j].i].font_code = regens[j].fc;
                        segResults[regens[j].i].needsRegen = false;
                    }
                    callback();
                } catch (e) { alert("重新生成字码失败"); }
            } else {
                alert(res.msg || "重新生成字码失败");
            }
        },
        error: function () { alert("请求失败"); }
    });
}

function showNextDup() {
    if (dupQueue.length === 0) {
        doSaveAll(null);
        return;
    }

    if (dupApplyAll && dupAction) {
        doSaveAll(dupAction);
        return;
    }

    var idx = dupQueue[0];
    var r = segResults[idx];
    $("#dup_char").text(r.char);
    $("#dup_existing_count").text(libChars[r.char] ? libChars[r.char].count : 0);
    $("#dup_dialog").show();
}

function resolveDup(action) {
    dupAction = action;
    dupApplyAll = $("#dup_apply_all").is(":checked");
    $("#dup_dialog").hide();

    var idx = dupQueue.shift();
    segResults[idx]._action = action;

    if (dupApplyAll) {
        // Apply same action to remaining duplicates
        for (var i = 0; i < dupQueue.length; i++) {
            segResults[dupQueue[i]]._action = action;
        }
        dupQueue = [];
    }

    if (dupQueue.length > 0) {
        showNextDup();
    } else {
        doSaveAll(null);
    }
}

function doSaveAll(defaultAction) {
    var idxs = _pendingSaveIdxs.length > 0 ? _pendingSaveIdxs : [];
    if (idxs.length === 0) {
        // Fallback: all non-deleted with chars
        for (var i = 0; i < segResults.length; i++) {
            if (!segResults[i]._deleted && segResults[i].char) idxs.push(i);
        }
    }

    var lines = [];
    for (var i = 0; i < idxs.length; i++) {
        var r = segResults[idxs[i]];
        var action = r._action || defaultAction || "append";
        if (action === "skip") continue;
        ensureFontCode(r);
        lines.push({ char: r.char, font_code: r.font_code, action: action });
    }

    if (lines.length === 0) {
        alert("没有需要保存的字符");
        return;
    }

    saveFontLines(lines);
}

function saveFontLines(lines, keepPanel) {
    var modulePath = getModulePath();
    var fontLibName = $("#cfg_fontlib").val() || "font.t";
    if (!modulePath) { alert("请选择工程"); return; }
    var baseUrl = window.parent.baseUrl || '';
    var libPath = modulePath + '/res/' + fontLibName;

    var pyCode = 'import os\n';
    pyCode += '_lib = r"' + libPath + '"\n';
    pyCode += '_dir = os.path.dirname(_lib)\n';
    pyCode += 'if not os.path.exists(_dir): os.makedirs(_dir)\n';
    pyCode += '\n';

    // Read existing content
    pyCode += '_existing = []\n';
    pyCode += 'if os.path.exists(_lib):\n';
    pyCode += '    with open(_lib, "r") as f:\n';
    pyCode += '        _existing = [l.strip() for l in f.readlines() if l.strip()]\n';
    pyCode += '\n';

    // Process each line
    for (var i = 0; i < lines.length; i++) {
        var l = lines[i];
        var fontLine = l.char + '|' + l.font_code;
        var escaped = fontLine.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

        if (l.action === "replace") {
            // Remove existing entries for this char
            var charEsc = l.char.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
            pyCode += '_existing = [x for x in _existing if not x.startswith(\'' + charEsc + '|\')]\n';
        }
        pyCode += '_existing.append(\'' + escaped + '\')\n';
    }

    pyCode += '\n';
    pyCode += 'with open(_lib, "w") as f:\n';
    pyCode += '    f.write("\\n".join(_existing))\n';
    pyCode += '_result = "ok"\n';

    $.ajax({
        url: baseUrl + '/api/gp/eval',
        type: 'post',
        timeout: 15000,
        data: { code: pyCode },
        success: function (res) {
            if (res.code == 1) {
                // Update local lib state
                for (var i = 0; i < lines.length; i++) {
                    var ch = lines[i].char;
                    if (lines[i].action === "replace") {
                        libChars[ch] = { count: 1 };
                    } else {
                        if (!libChars[ch]) libChars[ch] = { count: 0 };
                        libChars[ch].count++;
                    }
                }
                showLibGrid();
                if (!keepPanel) {
                    $("#seg_panel").hide();
                    segResults = [];
                } else {
                    showSegPreview();
                }
            } else {
                alert(res.msg || '保存失败');
            }
        },
        error: function () { alert('保存请求失败'); }
    });
}

// --- Font library viewer ---

function loadFontLib() {
    var modulePath = getModulePath();
    var fontLibName = $("#cfg_fontlib").val() || "font.t";
    if (!modulePath) return;
    var baseUrl = window.parent.baseUrl || '';
    var libPath = modulePath + '/res/' + fontLibName;

    var pyCode = 'import os, json\n';
    pyCode += '_lib = r"' + libPath + '"\n';
    pyCode += 'if os.path.exists(_lib):\n';
    pyCode += '    with open(_lib, "r") as f:\n';
    pyCode += '        _lines = [l.strip() for l in f.readlines() if l.strip()]\n';
    pyCode += '    _chars = {}\n';
    pyCode += '    for l in _lines:\n';
    pyCode += '        ch = l.split("|")[0]\n';
    pyCode += '        _chars[ch] = _chars.get(ch, 0) + 1\n';
    pyCode += '    _result = json.dumps({"chars": _chars, "total": len(_lines)})\n';
    pyCode += 'else:\n';
    pyCode += '    _result = json.dumps({"chars": {}, "total": 0})\n';

    $.ajax({
        url: baseUrl + '/api/gp/eval',
        type: 'post',
        timeout: 10000,
        data: { code: pyCode },
        success: function (res) {
            if (res.code == 1) {
                try {
                    var parsed = JSON.parse(res.data);
                    libChars = {};
                    var chars = parsed.chars || {};
                    for (var ch in chars) {
                        libChars[ch] = { count: chars[ch] };
                    }
                    showLibGrid();
                } catch (e) { }
            }
        }
    });
}

function showLibGrid() {
    var grid = $("#lib_grid");
    grid.empty();
    var allKeys = Object.keys(libChars).sort(function (a, b) {
        return a.localeCompare(b, 'zh-CN', { numeric: true });
    });
    // 搜索过滤
    var keys = allKeys;
    if (libSearchKeyword) {
        var kw = libSearchKeyword.toLowerCase();
        keys = allKeys.filter(function (k) { return k.toLowerCase().indexOf(kw) >= 0; });
    }
    $("#lib_count").text(allKeys.length + (keys.length < allKeys.length ? ' / 匹配' + keys.length : ''));

    if (keys.length === 0) {
        grid.html('<div class="empty-hint">' + (libSearchKeyword ? '无匹配项' : '字库为空') + '</div>');
        return;
    }

    var html = '<div class="char-grid">';
    for (var i = 0; i < keys.length; i++) {
        var ch = keys[i];
        var chLen = ch.length;
        var spanCls = '';
        if (chLen >= 7) spanCls = ' span-4';
        else if (chLen >= 5) spanCls = ' span-3';
        else if (chLen >= 3) spanCls = ' span-2';
        var count = libChars[ch].count;
        var badge = count > 1 ? '<span class="char-badge">' + count + '</span>' : '';
        html += '<div class="char-cell' + spanCls + '" data-char="' + ch.replace(/"/g, '&quot;') + '" title="点击查看点阵">' +
                badge +
                '<span class="char-label">' + ch + '</span>' +
                '<span class="char-count">' + count + '个</span>' +
                '</div>';
    }
    html += '</div>';

    // Detail panel (shown when clicking a char)
    html += '<div id="lib_detail" style="display:none; padding:10px; border-top:1px solid var(--divider-color);">';
    html += '<div style="display:flex; align-items:center; gap:10px; margin-bottom:10px;">';
    html += '<span style="font-weight:bold; font-size:22px;" id="lib_detail_char"></span>';
    html += '<span style="opacity:0.4; font-size:13px;" id="lib_detail_info"></span>';
    html += '<span style="flex:1;"></span>';
    html += '<button class="btn-vsc-outline" style="font-size:12px; padding:4px 12px; color:#f25767; border-color:#f25767;" id="btn_del_char"><i class="bi bi-trash" style="margin-right:4px;"></i>全部删除</button>';
    html += '</div>';
    html += '<div id="lib_detail_canvases" style="display:flex; flex-wrap:wrap; gap:10px;"></div>';
    html += '</div>';

    grid.html(html);

    // Bind click on char cells
    $(".char-cell").off("click").on("click", function () {
        var ch = String($(this).attr("data-char"));
        showCharDetail(ch);
    });
}

// Base-76 charset used by MathUtils (must match Java side exactly)
var RADIX_CHARS = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ!@}{[])(*?><~`$^";

// Ensure font_code is generated from bits before saving
function ensureFontCode(r) {
    if (r.font_code && r.font_code.indexOf("|") >= 0) return; // already valid
    if (!r.bits || r.bits.length === 0) return;
    var w = r.w || r.bits[0].length;
    var color = $("#cfg_color").val().trim() || "#FFFFFF";
    var tolerance = parseInt($("#cfg_tolerance").val()) || 30;
    var tolHex = tolerance.toString(16).padStart(2, '0');
    var colorWithTol = color + '-#' + tolHex + tolHex + tolHex;
    var encodedRows = [];
    for (var y = 0; y < r.bits.length; y++) {
        encodedRows.push(encodeBinaryToRadix(r.bits[y]));
    }
    r.font_code = colorWithTol + "|" + r.bits.length + "|" + w + "|" + encodedRows.join("&");
}

function encodeBinaryToRadix(binaryStr) {
    // Convert binary string "01101" to base-76 encoded string
    var base = BigInt(RADIX_CHARS.length);
    var val = BigInt("0b" + binaryStr);
    if (val === BigInt(0)) return "0";
    var result = "";
    while (val > BigInt(0)) {
        var remainder = Number(val % base);
        result = RADIX_CHARS[remainder] + result;
        val = val / base;
    }
    return result || "0";
}

function decodeRadixToBinary(encoded, width) {
    // Convert from base-76 string to binary string, pad to width
    var base = RADIX_CHARS.length;
    var val = BigInt(0);
    for (var i = 0; i < encoded.length; i++) {
        var idx = RADIX_CHARS.indexOf(encoded[i]);
        if (idx < 0) idx = 0;
        val = val * BigInt(base) + BigInt(idx);
    }
    var bits = val.toString(2);
    while (bits.length < width) bits = '0' + bits;
    return bits;
}

function showCharDetail(ch) {
    var modulePath = getModulePath();
    var fontLibName = $("#cfg_fontlib").val() || "font.t";
    if (!modulePath) return;
    var baseUrl = window.parent.baseUrl || '';
    var libPath = modulePath + '/res/' + fontLibName;

    $("#lib_detail_char").text(ch);
    $("#lib_detail_info").text("加载中...");
    $("#lib_detail_canvases").empty();
    $("#lib_detail").show();

    // Read raw font lines via GPEval, decode in JS
    var chEsc = ch.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    var pyCode = 'import json, os\n';
    pyCode += '_lib = r"' + libPath + '"\n';
    pyCode += '_results = []\n';
    pyCode += 'if os.path.exists(_lib):\n';
    pyCode += '    with open(_lib, "r") as f:\n';
    pyCode += '        for line in f:\n';
    pyCode += '            line = line.strip()\n';
    pyCode += '            if not line: continue\n';
    pyCode += '            parts = line.split("|")\n';
    pyCode += '            if len(parts) == 5 and parts[0] == "' + chEsc + '":\n';
    pyCode += '                _results.append({"w": int(parts[3]), "encoded": parts[4], "colors": parts[1]})\n';
    pyCode += '_result = json.dumps(_results)\n';

    $.ajax({
        url: baseUrl + '/api/gp/eval',
        type: 'post',
        timeout: 10000,
        data: { code: pyCode },
        success: function (res) {
            if (res.code == 1) {
                try {
                    var rawData = res.data;
                    // GPEval may nest data
                    if (typeof rawData === 'object' && rawData.data) rawData = rawData.data;
                    var variants = typeof rawData === 'string' ? JSON.parse(rawData) : rawData;
                    var container = $("#lib_detail_canvases");
                    container.empty();

                    if (!variants || !Array.isArray(variants) || variants.length === 0) {
                        $("#lib_detail_info").text("无数据 (返回: " + JSON.stringify(res.data).substring(0, 80) + ")");
                        return;
                    }

                    // Decode dot matrix in JS
                    for (var i = 0; i < variants.length; i++) {
                        var v = variants[i];
                        var encodedRows = v.encoded.split("&");
                        var bits = [];
                        for (var j = 0; j < encodedRows.length; j++) {
                            bits.push(decodeRadixToBinary(encodedRows[j], v.w));
                        }
                        v.bits = bits;
                        v.h = bits.length;
                    }

                    $("#lib_detail_info").text(variants.length + " 个特征, " + variants[0].w + "x" + variants[0].h + "px");
                    // Store for single-variant deletion
                    window._detailChar = ch;
                    window._detailVariants = variants;

                    for (var i = 0; i < variants.length; i++) {
                        var v = variants[i];
                        container.append(
                            '<div style="display:flex;flex-direction:column;align-items:center;gap:4px; padding:6px; border:1px solid var(--divider-color); border-radius:4px; background:var(--background-color);">' +
                            '<canvas id="lib_cv_' + i + '" style="cursor:pointer;" title="点击编辑"></canvas>' +
                            '<div style="display:flex;align-items:center;gap:8px;">' +
                            '<span class="lib-edit-variant" data-vidx="' + i + '" title="编辑" style="cursor:pointer; font-size:14px; opacity:0.5; padding:2px 4px;"><i class="bi bi-pencil"></i></span>' +
                            '<span style="font-size:11px;opacity:0.4;">#' + (i+1) + ' ' + v.w + 'x' + v.h + '</span>' +
                            (variants.length > 1 ? '<span class="lib-del-variant" data-vidx="' + i + '" title="删除" style="cursor:pointer; font-size:14px; opacity:0.5; padding:2px 4px; color:#f25767;"><i class="bi bi-trash"></i></span>' : '') +
                            '</div></div>');
                        renderBitsLarge('lib_cv_' + i, v.bits, v.w);
                    }

                    // Bind canvas click to edit
                    container.find("canvas").off("click").on("click", function () {
                        var vidx = parseInt($(this).attr("id").replace("lib_cv_", ""));
                        openLibVariantEditor(vidx);
                    });

                    // Bind edit button
                    $(".lib-edit-variant").off("click").on("click", function () {
                        var vidx = parseInt($(this).data("vidx"));
                        openLibVariantEditor(vidx);
                    });

                    // Bind single variant delete
                    $(".lib-del-variant").off("click").on("click", function () {
                        var vidx = parseInt($(this).data("vidx"));
                        deleteVariantFromLib(window._detailChar, vidx);
                    });
                } catch (e) {
                    $("#lib_detail_info").text("解析失败: " + e.message);
                }
            } else {
                $("#lib_detail_info").text("读取失败: " + (res.msg || ''));
            }
        },
        error: function () { $("#lib_detail_info").text("请求失败"); }
    });

    // Bind delete button
    $("#btn_del_char").off("click").on("click", function () {
        if (!confirm('确定删除字符 "' + ch + '" 的所有特征？')) return;
        deleteCharFromLib(ch);
    });
}

function deleteCharFromLib(ch) {
    var moduleName = $("#cfg_module option:selected").text();
    var fontLibName = $("#cfg_fontlib").val() || "font.t";
    var modulePath = getModulePath();
    var baseUrl = window.parent.baseUrl || '';
    var libPath = modulePath ? (modulePath + '/res/' + fontLibName) : '';

    var chEsc = ch.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    var pyCode = 'import os\n';
    pyCode += 'from ascript.ios.system import R\n';
    pyCode += '_lib = ""\n';
    pyCode += 'try:\n';
    pyCode += '    _lib = R.home() + "/modules/' + moduleName + '/res/' + fontLibName + '"\n';
    pyCode += 'except:\n';
    pyCode += '    pass\n';
    if (libPath) {
        pyCode += 'if not _lib or not os.path.exists(_lib):\n';
        pyCode += '    _lib = r"' + libPath + '"\n';
    }
    pyCode += 'if _lib and os.path.exists(_lib):\n';
    pyCode += '    with open(_lib, "r") as f:\n';
    pyCode += '        lines = [l.strip() for l in f.readlines() if l.strip()]\n';
    pyCode += '    lines = [l for l in lines if not l.startswith("' + chEsc + '|")]\n';
    pyCode += '    with open(_lib, "w") as f:\n';
    pyCode += '        f.write("\\n".join(lines))\n';
    pyCode += '_result = "ok"\n';

    $.ajax({
        url: baseUrl + '/api/gp/eval',
        type: 'post',
        timeout: 10000,
        data: { code: pyCode },
        success: function (res) {
            if (res.code == 1) {
                delete libChars[ch];
                showLibGrid();
            }
        }
    });
}

// --- Edit library variant in pixel editor ---

var peLibMode = false;  // true = editing a lib variant (not a segment)
var peLibChar = '';
var peLibVidx = -1;

function openLibVariantEditor(vidx) {
    var v = window._detailVariants[vidx];
    if (!v || !v.bits) return;
    peLibMode = true;
    peLibChar = window._detailChar;
    peLibVidx = vidx;
    peIdx = -1; // not a segment
    peOrigBits = v.bits.map(function (r) { return r; });
    peBits = v.bits.map(function (r) { return r; });
    peZoom = 1;
    peOffX = 0;
    peOffY = 0;
    $("#pe_info").text(v.w + " x " + v.h + " px — 字库「" + peLibChar + "」#" + (vidx + 1));
    $("#pixel_editor").css("display", "flex");
    requestAnimationFrame(function () { renderPixelEditor(); });
}

function saveLibVariantEdit() {
    // Regenerate font_code from edited bits
    var w = peBits[0].length;
    var h = peBits.length;
    var encodedRows = [];
    for (var y = 0; y < peBits.length; y++) {
        encodedRows.push(encodeBinaryToRadix(peBits[y]));
    }
    var color = window._detailVariants[peLibVidx].colors || '';
    var newFontCode = color + "|" + h + "|" + w + "|" + encodedRows.join("&");
    var oldFontCode = window._detailVariants[peLibVidx].colors + "|" +
        // Reconstruct old font_code from encoded field
        window._detailVariants[peLibVidx].w + "|" + window._detailVariants[peLibVidx].encoded;

    // Replace in font file: find the vidx-th line matching this char, replace it
    var moduleName = $("#cfg_module option:selected").text();
    var fontLibName = $("#cfg_fontlib").val() || "font.t";
    var modulePath = getModulePath();
    var baseUrl = window.parent.baseUrl || '';
    var libPath = modulePath ? (modulePath + '/res/' + fontLibName) : '';

    var chEsc = peLibChar.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    var newLine = peLibChar + '|' + newFontCode;
    var newLineEsc = newLine.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

    var pyCode = 'import os\n';
    pyCode += 'from ascript.ios.system import R\n';
    pyCode += '_lib = ""\n';
    pyCode += 'try:\n';
    pyCode += '    _lib = R.home() + "/modules/' + moduleName + '/res/' + fontLibName + '"\n';
    pyCode += 'except:\n';
    pyCode += '    pass\n';
    if (libPath) {
        pyCode += 'if not _lib or not os.path.exists(_lib):\n';
        pyCode += '    _lib = r"' + libPath + '"\n';
    }
    pyCode += '_vidx = ' + peLibVidx + '\n';
    pyCode += '_ch = "' + chEsc + '"\n';
    pyCode += 'if _lib and os.path.exists(_lib):\n';
    pyCode += '    with open(_lib, "r") as f:\n';
    pyCode += '        lines = [l.strip() for l in f.readlines() if l.strip()]\n';
    pyCode += '    _count = 0\n';
    pyCode += '    for i, l in enumerate(lines):\n';
    pyCode += '        if l.split("|")[0] == _ch:\n';
    pyCode += '            if _count == _vidx:\n';
    pyCode += '                lines[i] = \'' + newLineEsc + '\'\n';
    pyCode += '                break\n';
    pyCode += '            _count += 1\n';
    pyCode += '    with open(_lib, "w") as f:\n';
    pyCode += '        f.write("\\n".join(lines))\n';
    pyCode += '_result = "ok"\n';

    $.ajax({
        url: baseUrl + '/api/gp/eval',
        type: 'post',
        timeout: 10000,
        data: { code: pyCode },
        success: function (res) {
            if (res.code == 1) {
                // Refresh detail view
                setTimeout(function () { showCharDetail(peLibChar); }, 200);
            }
        }
    });
}

function deleteVariantFromLib(ch, variantIdx) {
    var moduleName = $("#cfg_module option:selected").text();
    var fontLibName = $("#cfg_fontlib").val() || "font.t";
    var modulePath = getModulePath();
    var baseUrl = window.parent.baseUrl || '';
    var libPath = modulePath ? (modulePath + '/res/' + fontLibName) : '';

    var chEsc = ch.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    var pyCode = 'import os, json\n';
    pyCode += 'from ascript.ios.system import R\n';
    pyCode += '_lib = ""\n';
    pyCode += 'try:\n';
    pyCode += '    _lib = R.home() + "/modules/' + moduleName + '/res/' + fontLibName + '"\n';
    pyCode += 'except:\n';
    pyCode += '    pass\n';
    if (libPath) {
        pyCode += 'if not _lib or not os.path.exists(_lib):\n';
        pyCode += '    _lib = r"' + libPath + '"\n';
    }
    pyCode += '_idx = ' + variantIdx + '\n';
    pyCode += '_ch = "' + chEsc + '"\n';
    pyCode += 'if _lib and os.path.exists(_lib):\n';
    pyCode += '    with open(_lib, "r") as f:\n';
    pyCode += '        lines = [l.strip() for l in f.readlines() if l.strip()]\n';
    pyCode += '    _count = 0\n';
    pyCode += '    _new = []\n';
    pyCode += '    for l in lines:\n';
    pyCode += '        if l.split("|")[0] == _ch:\n';
    pyCode += '            if _count == _idx:\n';
    pyCode += '                _count += 1\n';
    pyCode += '                continue\n';
    pyCode += '            _count += 1\n';
    pyCode += '        _new.append(l)\n';
    pyCode += '    with open(_lib, "w") as f:\n';
    pyCode += '        f.write("\\n".join(_new))\n';
    pyCode += '_result = "ok"\n';

    $.ajax({
        url: baseUrl + '/api/gp/eval',
        type: 'post',
        timeout: 10000,
        data: { code: pyCode },
        success: function (res) {
            if (res.code == 1) {
                // Update local state
                if (libChars[ch]) {
                    libChars[ch].count--;
                    if (libChars[ch].count <= 0) delete libChars[ch];
                }
                showLibGrid();
                // Re-open detail if char still exists
                if (libChars[ch]) {
                    setTimeout(function () { showCharDetail(ch); }, 200);
                }
            }
        }
    });
}

function clearFontLib() {
    var modulePath = getModulePath();
    var fontLibName = $("#cfg_fontlib").val() || "font.t";
    if (!modulePath) return;
    var baseUrl = window.parent.baseUrl || '';
    var libPath = modulePath + '/res/' + fontLibName;

    var pyCode = 'import os\n';
    pyCode += '_lib = r"' + libPath + '"\n';
    pyCode += 'if os.path.exists(_lib): os.remove(_lib)\n';
    pyCode += '_result = "ok"\n';

    $.ajax({
        url: baseUrl + '/api/gp/eval',
        type: 'post',
        timeout: 10000,
        data: { code: pyCode },
        success: function () {
            libChars = {};
            showLibGrid();
        }
    });
}

// --- Test ---

function runTest() {
    var rect = $("#cfg_rect").val().trim();
    var imagePath = window.parent.source_path || '';
    var baseUrl = window.parent.baseUrl || '';
    var modulePath = getModulePath();
    var fontLibName = $("#cfg_fontlib").val() || "font.t";
    if (!modulePath) { alert("请选择工程"); return; }
    var libPath = modulePath + '/res/' + fontLibName;

    var pyCode = 'from PIL import Image\n';
    pyCode += 'from ascript.ios.screen.fontx import ocrx\n';
    pyCode += '_bmp = Image.open(r"' + imagePath + '").convert("RGB")\n';
    pyCode += '_lib = r"' + libPath + '"\n';

    if (rect) {
        var rp = rect.split(',');
        pyCode += '_bmp = _bmp.crop((' + rp[0] + ',' + rp[1] + ',' + rp[2] + ',' + rp[3] + '))\n';
    }

    pyCode += 'import json\n';
    pyCode += '_res = ocrx(_lib, _bmp, region=90)\n';
    pyCode += 'if _res and _res.get("text"):\n';
    pyCode += '    _result = json.dumps({"result": _res["text"], "chars": [{"text":f["text"],"x":f["x"],"y":f["y"],"w":f["w"],"h":f["h"]} for f in _res.get("fonts",[])]}, ensure_ascii=False)\n';
    pyCode += 'else:\n';
    pyCode += '    _result = json.dumps({"result": "", "chars": []}, ensure_ascii=False)\n';

    $.ajax({
        url: baseUrl + '/api/gp/eval',
        type: 'post',
        timeout: 15000,
        data: { code: pyCode, image: imagePath },
        success: function (res) {
            if (res.code == 1) {
                try {
                    var parsed = typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
                    var withCoord = $("#cfg_with_coord").is(":checked");
                    try { window.parent.gpapi.marks.rect.clear(); } catch(e) {}
                    if (withCoord && parsed.chars) {
                        parsed.chars.forEach(function(c) {
                            try { window.parent.gpapi.marks.rect.add(c.text, [c.x, c.y, c.x+c.w, c.y+c.h]); } catch(e) {}
                        });
                    }
                    if (!withCoord) parsed.chars = [];
                    showTestResult(parsed);
                } catch(e) {
                    showTestResult({ result: res.data || '(空)', chars: [] });
                }
            } else {
                showTestResult({ result: res.msg || '识别出错', chars: [], error: true });
            }
        },
        error: function () {
            showTestResult({ result: '请求失败', chars: [], error: true });
        }
    });
}

function showTestResult(data) {
    var text = data.result || '(空)';
    var color = data.error ? '#f25767' : '#5cc9a7';
    $("#test_result_text").text(text).css("color", color);

    var charsHtml = '';
    if (data.chars && data.chars.length > 0) {
        charsHtml += '<table style="width:100%; font-size:11px; border-collapse:collapse;">';
        charsHtml += '<tr style="opacity:0.4; border-bottom:1px solid var(--divider-color);">';
        charsHtml += '<th style="padding:4px 6px; text-align:left;">字符</th>';
        charsHtml += '<th style="padding:4px 6px; text-align:center;">位置</th>';
        charsHtml += '<th style="padding:4px 6px; text-align:center;">尺寸</th></tr>';
        data.chars.forEach(function(c, i) {
            charsHtml += '<tr style="border-bottom:1px solid var(--divider-color);">';
            charsHtml += '<td style="padding:4px 6px; font-weight:bold; font-size:13px;">' + _escHtml(c.text) + '</td>';
            charsHtml += '<td style="padding:4px 6px; text-align:center; font-family:Consolas,monospace; opacity:0.7;">(' + c.x + ', ' + c.y + ')</td>';
            charsHtml += '<td style="padding:4px 6px; text-align:center; font-family:Consolas,monospace; opacity:0.7;">' + c.w + '×' + c.h + '</td>';
            charsHtml += '</tr>';
        });
        charsHtml += '</table>';
        charsHtml += '<div style="font-size:10px; opacity:0.3; margin-top:6px; text-align:center;">' + data.chars.length + ' 个字符</div>';
    }
    $("#test_result_chars").html(charsHtml);
    $("#test_dialog").css("display", "flex");
}

function _escHtml(s) {
    if (s == null) return '';
    return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

$(document).ready(function () {
    $("#test_dialog_close").click(function () {
        $("#test_dialog").css("display", "none");
    });
    $("#test_dialog").click(function (e) {
        if (e.target === this) $(this).css("display", "none");
    });
});

// --- Module/fontlib change → reload library ---

$(document).on("change", "#cfg_module", function () {
    listFontFiles();
    genCode();
});

$(document).on("change", "#cfg_fontlib", function () {
    loadFontLib();
    genCode();
});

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

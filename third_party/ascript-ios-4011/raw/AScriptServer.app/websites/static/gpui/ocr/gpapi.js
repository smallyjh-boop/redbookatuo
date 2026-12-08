var api;
var gp;
var task = { params: "" };
var deviceIOSVersion = null;

function on_load(p_gp, gp_api) {
    gp = p_gp;
    api = gp_api;
    bindEvents();
    loadDeviceIOSVersion();
    genCode();
}

function parseMajorVersion(version) {
    var match = String(version || '').match(/^(\d+)/);
    return match ? parseInt(match[1], 10) : null;
}

function updateVisionCompatibility() {
    var option = $("#cfg_engine option[value='vision']");
    var notice = $("#vision_compat_notice");
    var noticeText = $("#vision_compat_text");
    var major = parseMajorVersion(deviceIOSVersion);

    if (major !== null && major < 16) {
        option.text("Apple Vision — 仅英文 · iOS原生");
        noticeText.text("当前设备为 iOS " + deviceIOSVersion + "，Apple Vision 不支持中文，请选择 PaddleOCR");
    } else if (major !== null) {
        option.text("Apple Vision — 中英日韩 · iOS原生");
        noticeText.text("");
    } else {
        option.text("Apple Vision — iOS 16+ 中英日韩 · iOS原生");
        noticeText.text("中文识别需要 iOS 16 或更高版本");
    }

    notice.toggle($("#cfg_engine").val() === "vision" && (major === null || major < 16));
}

function loadDeviceIOSVersion() {
    var baseUrl = window.parent.baseUrl || '';
    $.ajax({
        url: baseUrl + '/api/gp/eval',
        type: 'post',
        timeout: 5000,
        dataType: 'json',
        data: { code: 'from ascript.ios import system\n_result = system.get_ios_version()' },
        success: function (res) {
            if (res && res.code == 1 && res.data) {
                deviceIOSVersion = String(res.data).replace(/^\s*["']|["']\s*$/g, '');
            }
            updateVisionCompatibility();
        },
        error: updateVisionCompatibility
    });
}

function bindEvents() {
    $("#cfg_engine, #cfg_rect, #cfg_pattern, #cfg_confidence, #cfg_binary_enable, #cfg_binary_val, #cfg_language").on("change input", genCode);

    // Engine toggle: show/hide confidence & language (Paddle only)
    $("#cfg_engine").on("change", function () {
        var engine = $(this).val();
        if (engine === "vision") {
            $("#row_confidence").hide();
            $("#row_language").hide();
        } else {
            $("#row_confidence").show();
            $("#row_language").show();
        }
        updateVisionCompatibility();
        genCode();
    });

    // Language change: update hint
    $("#cfg_language").on("change", function () {
        var lang = $(this).val();
        if (lang === "chinese") {
            $("#lang_hint").text("内置");
        } else {
            $("#lang_hint").text("首次需下载");
        }
        genCode();
    });

    // Pattern preset → fill input
    $("#cfg_pattern_preset").on("change", function () {
        var val = $(this).val();
        if (val) {
            $("#cfg_pattern").val(val);
            $(this).val(""); // reset dropdown
            genCode();
        }
    });

    // Binary toggle
    $("#cfg_binary_enable").on("change", function () {
        if ($(this).val() === "on") {
            $("#cfg_binary_val").show();
        } else {
            $("#cfg_binary_val").hide();
        }
        genCode();
    });

    $("#btn_test").click(runTest);

    $("#btn_submit").click(function () {
        genCode();
        api.strack.add(task);
    });

    $("#btn_clear_res").click(function () {
        $("#res_list").html('<div class="empty-hint">已清空</div>');
        $("#res_count").text("0");
        try { window.parent.gpapi.marks.rect.clear(); } catch (e) {}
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

    // Initial state
    $("#row_confidence").hide();
    updateVisionCompatibility();

    // Forward number keys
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

function on_color(key, color) { }
function on_reload(p_gp) { gp = p_gp; }

function on_rect(rect) {
    if (rect && rect.length >= 4) {
        $("#cfg_rect").val(rect.join(","));
    } else {
        $("#cfg_rect").val("");
    }
    genCode();
}

function on_data(data) { }

// --- Code generation ---

function genCode() {
    var engine = $("#cfg_engine").val();
    var rect = $("#cfg_rect").val().trim();
    var pattern = $("#cfg_pattern").val().trim();
    var confidence = parseFloat($("#cfg_confidence").val()) || 0.5;
    var binaryOn = $("#cfg_binary_enable").val() === "on";
    var binaryVal = parseInt($("#cfg_binary_val").val()) || 128;
    var language = $("#cfg_language").val();

    var enhLines = [];
    try { enhLines = api.enhance.getCodeLines(); } catch(e) {}
    var hasEnh = enhLines.length > 0;

    var code = 'from ascript.ios.screen import Ocr\n';
    if (hasEnh) {
        code += enhLines.join('\n') + '\n\n';
    } else {
        code += '\n';
    }

    var params = [];
    if (hasEnh) params.push('image=img');

    if (engine === "vision") {
        if (rect) params.push('rect=[' + rect + ']');
        if (pattern) params.push('pattern=r"' + pattern + '"');
        if (binaryOn) params.push('binary=' + binaryVal);

        code += 'res = Ocr.vision(' + params.join(', ') + ')\n';
    } else {
        if (rect) params.push('rect=[' + rect + ']');
        if (pattern) params.push('pattern=r"' + pattern + '"');
        if (confidence !== 0.5) params.push('confidence=' + confidence);
        if (binaryOn) params.push('binary=' + binaryVal);
        if (language && language !== "chinese") params.push('language="' + language + '"');

        code += 'res = Ocr.paddleocr(' + params.join(', ') + ')\n';
    }

    code += 'for i in res:\n';
    code += '    print(i)';

    task.params = params.join(', ');
    $("#code_display").text(code);
}

// --- Test ---

function runTest() {
    $("#btn_test_content").html('<span class="spinner-border spinner-border-sm" style="width:14px;height:14px;border-width:2px;margin-right:4px;"></span>识别中...');
    $("#btn_test").prop('disabled', true);
    $("#res_list").html('<div class="empty-hint">正在识别...</div>');

    var engine = $("#cfg_engine").val();
    var rect = $("#cfg_rect").val().trim();
    var pattern = $("#cfg_pattern").val().trim();
    var confidence = parseFloat($("#cfg_confidence").val()) || 0.5;
    var binaryOn = $("#cfg_binary_enable").val() === "on";
    var binaryVal = parseInt($("#cfg_binary_val").val()) || 128;
    var language = $("#cfg_language").val();
    var imagePath = window.parent.source_path || '';
    var baseUrl = window.parent.baseUrl || '';

    var pyCode = 'from ascript.ios.screen import Ocr\nimport json\n';
    pyCode += 'from PIL import Image\n';
    pyCode += '_bmp = Image.open(r"' + imagePath + '").convert("RGB")\n';

    var params = [];
    if (rect) params.push('rect=[' + rect + ']');
    if (pattern) params.push('pattern=r"' + pattern + '"');

    if (engine === "vision") {
        if (binaryOn) params.push('binary=' + binaryVal);
        params.push('bitmap=_bmp');
        pyCode += '_res = Ocr.vision(' + params.join(',') + ')\n';
    } else {
        params.push('confidence=' + confidence);
        if (binaryOn) params.push('binary=' + binaryVal);
        if (language && language !== "chinese") params.push('language="' + language + '"');
        params.push('bitmap=_bmp');
        pyCode += '_res = Ocr.paddleocr(' + params.join(',') + ')\n';
    }

    pyCode += 'if _res and len(_res) > 0:\n';
    pyCode += '    _result = json.dumps([{"text":r["text"],"conf":round(r["confidence"],3),"rect":list(r["rect"]),"cx":int(r["center_x"]),"cy":int(r["center_y"])} for r in _res], ensure_ascii=False)\n';
    pyCode += 'else:\n';
    pyCode += '    _result = "[]"';

    $.ajax({
        url: baseUrl + '/api/gp/eval',
        type: 'post',
        timeout: 30000,
        dataType: 'json',
        data: { code: pyCode, image: imagePath },
        success: function (res) {
            resetTestBtn();
            if (res && res.code == 1) {
                showResults(res.data);
            } else {
                $("#res_list").html('<div class="empty-hint" style="color:#f25767;">' + ((res && res.msg) || '识别出错') + '</div>');
            }
        },
        error: function (xhr, status) {
            resetTestBtn();
            $("#res_list").html('<div class="empty-hint" style="color:#f25767;">' + (status === 'timeout' ? '识别超时' : '请求失败') + '</div>');
        }
    });
}

function resetTestBtn() {
    $("#btn_test_content").html('<i class="bi bi-play-fill" style="margin-right:4px;"></i>测试识别');
    $("#btn_test").prop('disabled', false);
}

function _esc(s) {
    if (s == null) return '';
    return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function showResults(data) {
    var resList = $("#res_list");
    resList.empty();
    try { window.parent.gpapi.marks.rect.clear(); } catch (e) {}

    var parsed;
    if (typeof data === 'string') {
        try { parsed = JSON.parse(data); } catch (e) { parsed = null; }
    } else if (Array.isArray(data)) {
        parsed = data;
    } else {
        parsed = null;
    }

    if (!parsed || !Array.isArray(parsed) || parsed.length === 0) {
        $("#res_count").text("0");
        resList.html('<div class="empty-hint">未识别到文字</div>');
        return;
    }

    $("#res_count").text(parsed.length);

    for (var i = 0; i < parsed.length; i++) {
        var r = parsed[i];
        if (!r || typeof r !== 'object') continue;
        var label = '#' + i;
        var text = r.text || '';
        var cx = r.cx != null ? r.cx : '-';
        var cy = r.cy != null ? r.cy : '-';
        var conf = r.conf != null ? r.conf : '';

        // Draw rect on main image
        if (r.rect && r.rect.length === 4) {
            try { window.parent.gpapi.marks.rect.add(label, r.rect); } catch (e) {}
        }

        resList.append(
            '<div class="res-item" title="' + _esc(text) + '">' +
            '<span style="opacity:0.4; font-size:10px; flex:0 0 auto; font-family:Consolas,monospace;">#' + i + '</span>' +
            '<span class="res-text">' + _esc(text) + '</span>' +
            '<span class="res-pos">(' + cx + ',' + cy + ')</span>' +
            '<span class="res-conf">' + conf + '</span>' +
            '</div>'
        );
    }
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

var api;
var gp;
var task = { params: "" };

var FORMAT_NAMES = {
    0: "UNKNOWN", 1: "CODE_128", 2: "CODE_39", 4: "CODE_93",
    8: "CODABAR", 16: "DATA_MATRIX", 32: "EAN_13", 64: "EAN_8",
    128: "ITF", 256: "QR_CODE", 512: "UPC_A", 1024: "UPC_E",
    2048: "PDF417", 4096: "AZTEC"
};

function on_load(p_gp, gp_api) {
    gp = p_gp;
    api = gp_api;
    bindEvents();
    genCode();
}

function bindEvents() {
    $("#cfg_rect, #cfg_format").on("change input", genCode);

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
    var rect = $("#cfg_rect").val().trim();

    var enhLines = [];
    try { enhLines = api.enhance.getCodeLines(); } catch(e) {}
    var hasEnh = enhLines.length > 0;

    var code = 'from ascript.ios.screen import CodeScanner\n';
    if (hasEnh) {
        code += enhLines.join('\n') + '\n\n';
    } else {
        code += '\n';
    }

    var params = [];
    if (hasEnh) params.push('image=img');
    if (rect) params.push('rect=[' + rect + ']');

    code += 'res = CodeScanner.scan(' + params.join(', ') + ')\n';
    code += 'print(res)';

    task.params = params.join(', ');
    $("#code_display").text(code);
}

// --- Test ---

function runTest() {
    $("#btn_test_content").html('<span class="spinner-border spinner-border-sm" style="width:14px;height:14px;border-width:2px;margin-right:4px;"></span>识别中...');
    $("#btn_test").prop('disabled', true);
    $("#res_list").html('<div class="empty-hint">正在识别...</div>');

    var rect = $("#cfg_rect").val().trim();
    var imagePath = window.parent.source_path || '';
    var baseUrl = window.parent.baseUrl || '';

    var pyCode = 'from ascript.ios.screen import CodeScanner\nimport json\n';
    pyCode += 'from PIL import Image\n';
    pyCode += '_bmp = Image.open(r"' + imagePath + '").convert("RGB")\n';

    var params = [];
    if (rect) params.push('rect=[' + rect + ']');
    params.push('bitmap=_bmp');
    pyCode += '_res = CodeScanner.scan(' + params.join(',') + ')\n';

    pyCode += 'if _res and len(_res) > 0:\n';
    pyCode += '    _result = json.dumps([{"value":r["value"],"format":r.get("format",0),"type":r.get("type",0),"rect":r["rect"]} for r in _res])\n';
    pyCode += 'else:\n';
    pyCode += '    _result = "[]"';

    $.ajax({
        url: baseUrl + '/api/gp/eval',
        type: 'post',
        timeout: 30000,
        data: { code: pyCode, image: imagePath },
        success: function (res) {
            resetTestBtn();
            if (res.code == 1) {
                showResults(res.data);
            } else {
                $("#res_list").html('<div class="empty-hint" style="color:#f25767;">' + (res.msg || '识别出错') + '</div>');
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

function showResults(data) {
    var resList = $("#res_list");
    resList.empty();
    try { window.parent.gpapi.marks.rect.clear(); } catch (e) {}

    var parsed;
    try { parsed = JSON.parse(data); } catch (e) { parsed = null; }

    if (!parsed || parsed.length === 0) {
        $("#res_count").text("0");
        resList.html('<div class="empty-hint">未识别到条码</div>');
        return;
    }

    $("#res_count").text(parsed.length);

    for (var i = 0; i < parsed.length; i++) {
        var r = parsed[i];
        var label = '#' + i;
        var formatName = FORMAT_NAMES[r.format] || 'CODE';

        // Draw rect on main image
        if (r.rect && r.rect.length === 4) {
            try { window.parent.gpapi.marks.rect.add(label, r.rect); } catch (e) {}
        }

        var cx = r.rect ? Math.round((r.rect[0] + r.rect[2]) / 2) : 0;
        var cy = r.rect ? Math.round((r.rect[1] + r.rect[3]) / 2) : 0;

        resList.append(
            '<div class="res-item" title="' + r.value + '">' +
            '<span style="opacity:0.4; font-size:10px; flex:0 0 auto; font-family:Consolas,monospace;">#' + i + '</span>' +
            '<span class="res-type">' + formatName + '</span>' +
            '<span class="res-text">' + r.value + '</span>' +
            '<span class="res-pos">(' + cx + ',' + cy + ')</span>' +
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

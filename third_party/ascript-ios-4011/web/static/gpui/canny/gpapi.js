var api;
var gp;
var task = { params: "" };

var SHAPE_NAMES = { 3: '三角形', 4: '矩形', 5: '五边形', 6: '六边形', 0: '圆形' };

function on_load(p_gp, gp_api) {
    gp = p_gp;
    api = gp_api;
    bindEvents();
    genCode();
}

function bindEvents() {
    $("#cfg_algo, #cfg_low, #cfg_high, #cfg_blur, #cfg_retr, #cfg_area_min, #cfg_area_max, #cfg_w_min, #cfg_w_max, #cfg_h_min, #cfg_h_max, #cfg_approx, #cfg_shape, #cfg_sobel_ksize, #cfg_sobel_dir, #cfg_block, #cfg_c").on("change input", genCode);

    // Algorithm toggle: show/hide relevant params
    $("#cfg_algo").on("change", function () {
        $(".algo-canny, .algo-sobel, .algo-adaptive").hide();
        var algo = $(this).val();
        if (algo === "canny") $(".algo-canny").show();
        else if (algo === "sobel") $(".algo-sobel").show();
        else if (algo === "adaptive") $(".algo-adaptive").show();
        // laplacian has no extra params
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
function on_rect(rect) { genCode(); }
function on_data(data) { }

// --- Code generation ---

function genCode() {
    var algo = $("#cfg_algo").val();

    var enhLines = [];
    try { enhLines = api.enhance.getCodeLines(); } catch(e) {}
    var hasEnh = enhLines.length > 0;

    var code = 'from ascript.ios.screen import Canny\n';
    if (hasEnh) {
        code += enhLines.join('\n') + '\n\n';
    } else {
        code += '\n';
    }

    var params = [];

    if (algo === "canny") {
        params.push($("#cfg_low").val());
        params.push($("#cfg_high").val());
    }
    params.push('algo="' + algo + '"');

    var blur = parseInt($("#cfg_blur").val());
    if (blur > 0) params.push('blur=' + blur);

    var retr = $("#cfg_retr").val();
    if (retr !== "external") params.push('mode=Canny.RETR_' + retr.toUpperCase());

    var areaMin = parseInt($("#cfg_area_min").val()) || 0;
    var areaMax = parseInt($("#cfg_area_max").val()) || 0;
    if (areaMin > 0 || areaMax > 0) params.push('area_range=[' + areaMin + ',' + (areaMax || 0) + ']');

    var wMin = parseInt($("#cfg_w_min").val()) || 0;
    var wMax = parseInt($("#cfg_w_max").val()) || 0;
    if (wMin > 0 || wMax > 0) params.push('width_range=[' + wMin + ',' + (wMax || 0) + ']');

    var hMin = parseInt($("#cfg_h_min").val()) || 0;
    var hMax = parseInt($("#cfg_h_max").val()) || 0;
    if (hMin > 0 || hMax > 0) params.push('height_range=[' + hMin + ',' + (hMax || 0) + ']');

    var approx = parseFloat($("#cfg_approx").val());
    if (approx > 0) params.push('approx=' + approx);

    var shape = parseInt($("#cfg_shape").val());
    if (shape) params.push('detect_shape=True');

    // Algo-specific params
    if (algo === "sobel") {
        params.push('sobel_ksize=' + $("#cfg_sobel_ksize").val());
        var dir = $("#cfg_sobel_dir").val();
        if (dir !== "xy") params.push('sobel_dir="' + dir + '"');
    } else if (algo === "adaptive") {
        params.push('block_size=' + $("#cfg_block").val());
        params.push('c_val=' + $("#cfg_c").val());
    }

    if (hasEnh) params.push('image=img');
    code += 'result = Canny.detect(' + params.join(', ') + ')\n';
    code += '# result = [{x,y,w,h,area,cx,cy,vertices,shape,...}]\n';
    code += 'print(result)';
    task.params = params.join(', ');
    $("#code_display").text(code);
}

// --- Test ---

function runTest() {
    $("#btn_test_content").html('<span class="spinner-border spinner-border-sm" style="width:14px;height:14px;border-width:2px;margin-right:4px;"></span>检测中...');
    $("#btn_test").prop('disabled', true);
    $("#res_list").html('<div class="empty-hint">正在检测...</div>');

    var imagePath = window.parent.source_path || '';
    var baseUrl = window.parent.baseUrl || '';

    var algo = $("#cfg_algo").val();
    var blur = parseInt($("#cfg_blur").val()) || 0;
    var low = parseInt($("#cfg_low").val()) || 50;
    var high = parseInt($("#cfg_high").val()) || 150;
    var retr = $("#cfg_retr").val();
    var areaMin = parseInt($("#cfg_area_min").val()) || 0;
    var areaMax = parseInt($("#cfg_area_max").val()) || 0;
    var wMin = parseInt($("#cfg_w_min").val()) || 0;
    var wMax = parseInt($("#cfg_w_max").val()) || 0;
    var hMin = parseInt($("#cfg_h_min").val()) || 0;
    var hMax = parseInt($("#cfg_h_max").val()) || 0;
    var approx = parseFloat($("#cfg_approx").val()) || 0;
    var shape = parseInt($("#cfg_shape").val()) || 0;

    var pyCode = 'import cv2, json, numpy as np\n';
    pyCode += '_img = cv2.imread(r"' + imagePath + '")\n';
    pyCode += '_gray = cv2.cvtColor(_img, cv2.COLOR_BGR2GRAY)\n';

    // Blur
    if (blur > 0) {
        pyCode += '_gray = cv2.GaussianBlur(_gray, (' + blur + ',' + blur + '), 0)\n';
    }

    // Edge detection by algorithm
    if (algo === "canny") {
        pyCode += '_edges = cv2.Canny(_gray, ' + low + ', ' + high + ')\n';
    } else if (algo === "sobel") {
        var ksize = parseInt($("#cfg_sobel_ksize").val()) || 3;
        var dir = $("#cfg_sobel_dir").val();
        if (dir === "x") {
            pyCode += '_edges = cv2.convertScaleAbs(cv2.Sobel(_gray, cv2.CV_64F, 1, 0, ksize=' + ksize + '))\n';
        } else if (dir === "y") {
            pyCode += '_edges = cv2.convertScaleAbs(cv2.Sobel(_gray, cv2.CV_64F, 0, 1, ksize=' + ksize + '))\n';
        } else {
            pyCode += '_sx = cv2.convertScaleAbs(cv2.Sobel(_gray, cv2.CV_64F, 1, 0, ksize=' + ksize + '))\n';
            pyCode += '_sy = cv2.convertScaleAbs(cv2.Sobel(_gray, cv2.CV_64F, 0, 1, ksize=' + ksize + '))\n';
            pyCode += '_edges = cv2.addWeighted(_sx, 0.5, _sy, 0.5, 0)\n';
        }
        pyCode += '_edges = cv2.threshold(_edges, 50, 255, cv2.THRESH_BINARY)[1]\n';
    } else if (algo === "laplacian") {
        pyCode += '_edges = cv2.convertScaleAbs(cv2.Laplacian(_gray, cv2.CV_64F))\n';
        pyCode += '_edges = cv2.threshold(_edges, 30, 255, cv2.THRESH_BINARY)[1]\n';
    } else if (algo === "adaptive") {
        var block = parseInt($("#cfg_block").val()) || 11;
        var cval = parseInt($("#cfg_c").val()) || 2;
        if (block % 2 === 0) block++;
        pyCode += '_edges = cv2.adaptiveThreshold(_gray, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY_INV, ' + block + ', ' + cval + ')\n';
    }

    // Find contours
    var retrMap = { 'external': 'cv2.RETR_EXTERNAL', 'list': 'cv2.RETR_LIST', 'tree': 'cv2.RETR_TREE' };
    pyCode += '_contours, _ = cv2.findContours(_edges, ' + (retrMap[retr] || 'cv2.RETR_EXTERNAL') + ', cv2.CHAIN_APPROX_SIMPLE)\n';

    // Filter and collect
    pyCode += '_results = []\n';
    pyCode += 'for cnt in _contours:\n';
    pyCode += '    _area = cv2.contourArea(cnt)\n';
    pyCode += '    _peri = cv2.arcLength(cnt, True)\n';
    pyCode += '    x, y, w, h = cv2.boundingRect(cnt)\n';

    // Area filter
    pyCode += '    if _area < ' + areaMin + ': continue\n';
    if (areaMax > 0) pyCode += '    if _area > ' + areaMax + ': continue\n';

    // Size filter
    if (wMin > 0) pyCode += '    if w < ' + wMin + ': continue\n';
    if (wMax > 0) pyCode += '    if w > ' + wMax + ': continue\n';
    if (hMin > 0) pyCode += '    if h < ' + hMin + ': continue\n';
    if (hMax > 0) pyCode += '    if h > ' + hMax + ': continue\n';

    // Approx + shape detection
    pyCode += '    _approx_pts = len(cnt)\n';
    pyCode += '    _shape = ""\n';
    if (approx > 0) {
        pyCode += '    _eps = ' + approx + ' * _peri\n';
        pyCode += '    _ap = cv2.approxPolyDP(cnt, _eps, True)\n';
        pyCode += '    _approx_pts = len(_ap)\n';
    }
    if (shape) {
        pyCode += '    if _approx_pts == 3: _shape = "triangle"\n';
        pyCode += '    elif _approx_pts == 4:\n';
        pyCode += '        _ar = float(w) / h if h > 0 else 0\n';
        pyCode += '        _shape = "square" if 0.85 <= _ar <= 1.15 else "rectangle"\n';
        pyCode += '    elif _approx_pts == 5: _shape = "pentagon"\n';
        pyCode += '    elif _approx_pts == 6: _shape = "hexagon"\n';
        pyCode += '    elif _approx_pts > 6:\n';
        pyCode += '        _circ = 4 * 3.14159 * _area / (_peri * _peri) if _peri > 0 else 0\n';
        pyCode += '        _shape = "circle" if _circ > 0.7 else "polygon"\n';
    }

    // Center point
    pyCode += '    _M = cv2.moments(cnt)\n';
    pyCode += '    _cx = int(_M["m10"]/_M["m00"]) if _M["m00"] > 0 else x + w // 2\n';
    pyCode += '    _cy = int(_M["m01"]/_M["m00"]) if _M["m00"] > 0 else y + h // 2\n';

    pyCode += '    _results.append({"x":x,"y":y,"w":w,"h":h,"area":int(_area),"perimeter":round(_peri,1),"cx":_cx,"cy":_cy,"vertices":_approx_pts,"shape":_shape,"aspect":round(float(w)/h,2) if h>0 else 0})\n';
    pyCode += '\n';
    pyCode += '_results.sort(key=lambda r: (r["y"], r["x"]))\n';
    pyCode += '_result = json.dumps(_results[:500])\n';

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
                $("#res_list").html('<div class="empty-hint" style="color:#f25767;">' + (res.msg || '检测出错') + '</div>');
            }
        },
        error: function (xhr, status) {
            resetTestBtn();
            $("#res_list").html('<div class="empty-hint" style="color:#f25767;">' + (status === 'timeout' ? '检测超时' : '请求失败') + '</div>');
        }
    });
}

function resetTestBtn() {
    $("#btn_test_content").html('<i class="bi bi-play-fill" style="margin-right:4px;"></i>测试检测');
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
        resList.html('<div class="empty-hint">未检测到轮廓</div>');
        return;
    }

    $("#res_count").text(parsed.length);

    for (var i = 0; i < parsed.length; i++) {
        var r = parsed[i];
        var label = '#' + i;

        if (r.x !== undefined && r.w !== undefined) {
            try { window.parent.gpapi.marks.rect.add(label, [r.x, r.y, r.x + r.w, r.y + r.h]); } catch (e) {}
        }

        var shapeTag = r.shape ? '<span class="res-type">' + (r.shape === 'circle' ? '圆' : r.shape === 'triangle' ? '△' : r.shape === 'rectangle' ? '矩形' : r.shape === 'square' ? '正方' : r.shape) + '</span>' : '';

        resList.append(
            '<div class="res-item" title="面积:' + r.area + ' 周长:' + r.perimeter + '">' +
            '<span style="opacity:0.4; font-size:10px; flex:0 0 auto; font-family:Consolas,monospace;">#' + i + '</span>' +
            shapeTag +
            '<span class="res-text">' + r.w + 'x' + r.h + ' area=' + r.area + '</span>' +
            '<span class="res-pos">(' + r.cx + ',' + r.cy + ')</span>' +
            '<span style="font-size:10px; opacity:0.4;">' + (r.aspect || '') + '</span>' +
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

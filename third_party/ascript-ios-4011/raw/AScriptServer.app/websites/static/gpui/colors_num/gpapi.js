var api;
var gp;
var colorSlots = new Array(9).fill(null); // {hex, diff}
var diffTargetSlot = -1; // which slot the diff calculator will fill
var task = { params: "" };

function on_load(p_gp, gp_api) {
    gp = p_gp;
    api = gp_api;
    buildSlots();
    bindEvents();
    genCode();
    on_rect(api.image.get_rect());
}

// --- Slots ---

function buildSlots() {
    var container = $("#colors_list");
    container.empty();
    for (var i = 0; i < 9; i++) {
        (function (idx) {
            var k = idx + 1;
            var d = colorSlots[idx];
            var cls = d ? ' active' : '';
            var hexText = d ? d.hex.toUpperCase() : '--';
            var diffText = d && d.diff ? d.diff : '';
            var bgColor = d ? d.hex : 'transparent';

            var row = $('<div class="color-row' + cls + '">' +
                '<span class="c-index">' + k + '</span>' +
                '<div class="c-preview" style="background:' + bgColor + ';"></div>' +
                '<span class="c-hex">' + hexText + '</span>' +
                '<span class="c-diff">' + (diffText ? '±' + diffText : '') + '</span>' +
                '<i class="bi bi-shuffle btn-del-row" title="偏色计算" style="font-size:12px; opacity:0.3; color:var(--normal-text-color);"></i>' +
                '<i class="bi bi-x btn-del-row" title="清除"></i>' +
                '</div>');

            row.find('.bi-x').click(function () {
                colorSlots[idx] = null;
                buildSlots();
                genCode();
            });

            row.find('.bi-shuffle').click(function () {
                diffTargetSlot = idx;
                var d = colorSlots[idx];
                if (d) {
                    $("#diff_color1 .diff-input").val(d.hex);
                    $("#diff_color1 .diff-preview").css("background", d.hex);
                }
                $("#btn_diff_apply").show().text("回填颜色 " + k);
                $("#diff_modal").modal("show");
            });

            container.append(row);
        })(i);
    }
}

// --- Events ---

function bindEvents() {
    $("#btn_clear_colors").click(function () {
        colorSlots = new Array(9).fill(null);
        buildSlots();
        genCode();
    });

    $("#cfg_rect, #cfg_sim").on("change input", genCode);

    $("#btn_test").click(runTest);

    $("#btn_submit").click(function () {
        buildTaskParams();
        api.strack.add(task);
    });

    $("#btn_copy").click(function () {
        var code = $("#code_display").text();
        copyText(code);
        var btn = $(this);
        btn.html('<i class="bi bi-check" style="margin-right:3px; color:#5cc9a7;"></i>Copied');
        setTimeout(function () { btn.html('<i class="bi bi-clipboard" style="margin-right:3px;"></i>COPY'); }, 1500);
    });

    $("#btn_calc_diff").click(function () {
        diffTargetSlot = -1;
        $("#btn_diff_apply").hide();
        $("#diff_modal").modal("show");
    });

    // Diff modal: live calculate
    $(".diff-input").on("input", calcDiff);

    // Diff modal: apply
    $("#btn_diff_apply").click(function () {
        if (diffTargetSlot >= 0 && colorSlots[diffTargetSlot]) {
            var hex = $("#diff_color1 .diff-input").val().trim();
            var diffVal = $("#diff_result").val().trim();
            if (hex) colorSlots[diffTargetSlot].hex = hex;
            if (diffVal) colorSlots[diffTargetSlot].diff = diffVal;
            buildSlots();
            genCode();
        }
        $("#diff_modal").modal("hide");
    });

    $.contextMenu({
        selector: "#code_display",
        trigger: 'right',
        items: {
            copy_all: {
                name: "复制代码", callback: function () {
                    copyText($("#code_display").text());
                }
            }
        }
    });
}

// --- Color callback ---

function on_color(key, color) {
    var idx = Number(key) - 1;
    if (idx < 0 || idx >= 9) return;

    if ($('#diff_modal').hasClass('show')) {
        // Fill diff calculator
        var dom = idx === 0 ? $("#diff_color1") : $("#diff_color2");
        dom.find(".diff-input").val("#" + color.c);
        dom.find(".diff-preview").css("background", "#" + color.c);
        calcDiff();
        return;
    }

    // Fill color slot (keep existing diff if any)
    var existingDiff = colorSlots[idx] ? colorSlots[idx].diff : '';
    colorSlots[idx] = { hex: '#' + color.c, diff: existingDiff };
    buildSlots();
    genCode();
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

function on_data(data) {
    // Called from GP strack result
}

// --- Diff calculator ---

function calcDiff() {
    var c1 = $("#diff_color1 .diff-input").val().trim();
    var c2 = $("#diff_color2 .diff-input").val().trim();
    if (c1 && c2 && c1.length >= 4 && c2.length >= 4) {
        var rgb1 = hexToRgb(c1);
        var rgb2 = hexToRgb(c2);
        if (rgb1 && rgb2) {
            var dr = Math.abs(rgb1[0] - rgb2[0]).toString(16).padStart(2, '0');
            var dg = Math.abs(rgb1[1] - rgb2[1]).toString(16).padStart(2, '0');
            var db = Math.abs(rgb1[2] - rgb2[2]).toString(16).padStart(2, '0');
            $("#diff_result").val('#' + dr + dg + db);
        }
    }
}

function hexToRgb(hex) {
    hex = hex.replace('#', '');
    if (hex.length < 6) return null;
    return [parseInt(hex.substring(0, 2), 16), parseInt(hex.substring(2, 4), 16), parseInt(hex.substring(4, 6), 16)];
}

// --- Code generation ---

function getColorsString() {
    var parts = [];
    for (var i = 0; i < colorSlots.length; i++) {
        var d = colorSlots[i];
        if (!d) continue;
        var s = d.hex;
        if (d.diff) s += '-' + d.diff.replace('#', '');
        parts.push(s);
    }
    return parts.join('|');
}

function buildTaskParams() {
    var colors = getColorsString();
    if (!colors) { task.params = '""'; return; }

    var sim = parseFloat($("#cfg_sim").val());
    var rect = $("#cfg_rect").val().trim();

    task.params = '"' + colors + '"';
    if (rect) task.params += ',rect=[' + rect + ']';
    if (!isNaN(sim) && sim !== 1) task.params += ',sim=' + sim;
}

function genCode() {
    buildTaskParams();
    var colors = getColorsString();
    if (!colors) {
        $("#code_display").text("# 请先取色...");
        return;
    }

    var enhLines = [];
    try { enhLines = api.enhance.getCodeLines(); } catch(e) {}
    var hasEnh = enhLines.length > 0;

    var code = 'from ascript.ios.screen import Colors\n';
    if (hasEnh) {
        code += enhLines.join('\n') + '\n\n';
    } else {
        code += '\n';
    }

    var params = task.params;
    if (hasEnh) params += ',image=img';
    code += 'res = Colors.count(' + params + ')\n';
    code += 'print(res)';

    $("#code_display").text(code);
}

// --- Test ---

function runTest() {
    var colors = getColorsString();
    if (!colors) return;

    $("#btn_test_content").html('<span class="spinner-border spinner-border-sm" style="width:14px;height:14px;border-width:2px;margin-right:4px;"></span>测试中...');
    $("#btn_test").prop('disabled', true);
    $("#result_display").html('<span style="opacity:0.3;">正在统计...</span>');

    buildTaskParams();
    var imagePath = window.parent.source_path || '';
    var baseUrl = window.parent.baseUrl || '';

    // 用 Python OpenCV 在截图文件上直接统计，不走 Java GetColorNum
    var colors = getColorsString();
    var sim = parseFloat($("#cfg_sim").val()) || 1;
    var rect = $("#cfg_rect").val().trim();
    var tol = Math.round((1 - sim) * 255);

    var pyCode = 'import cv2, numpy as np\n';
    pyCode += '_img = cv2.imread(r"' + imagePath + '")\n';
    if (rect) {
        pyCode += '_r = [' + rect + ']\n';
        pyCode += '_img = _img[_r[1]:_r[3], _r[0]:_r[2]]\n';
    }
    // Parse colors and count matching pixels
    var colorParts = colors.split('|');
    pyCode += '_count = 0\n';
    for (var i = 0; i < colorParts.length; i++) {
        var cp = colorParts[i].split('-');
        var hex = cp[0].replace('#', '');
        var r = parseInt(hex.substring(0, 2), 16);
        var g = parseInt(hex.substring(2, 4), 16);
        var b = parseInt(hex.substring(4, 6), 16);
        var t = tol;
        if (cp.length > 1) {
            var dh = cp[1].replace('#', '');
            t = Math.max(parseInt(dh.substring(0, 2), 16), parseInt(dh.substring(2, 4), 16), parseInt(dh.substring(4, 6), 16));
        }
        pyCode += '_mask' + i + ' = (np.abs(_img[:,:,2].astype(int)-' + r + ')<=' + t + ') & (np.abs(_img[:,:,1].astype(int)-' + g + ')<=' + t + ') & (np.abs(_img[:,:,0].astype(int)-' + b + ')<=' + t + ')\n';
        pyCode += '_count += int(np.count_nonzero(_mask' + i + '))\n';
    }
    pyCode += '_result = str(_count)';

    $.ajax({
        url: baseUrl + '/api/gp/eval',
        type: 'post',
        timeout: 30000,
        data: { code: pyCode, image: imagePath },
        success: function (res) {
            $("#btn_test_content").html('<i class="bi bi-play-fill" style="margin-right:4px;"></i>测试');
            $("#btn_test").prop('disabled', false);

            if (res.code == 1) {
                var num = parseInt(res.data) || 0;
                $("#result_display").html(
                    '<div style="text-align:center;">' +
                    '<div style="font-size:36px; font-weight:bold; color:#007acc;">' + num.toLocaleString() + '</div>' +
                    '<div style="opacity:0.5; margin-top:4px;">个匹配像素</div>' +
                    '</div>'
                );
            } else {
                $("#result_display").html('<span style="opacity:0.3; color:#f25767;">' + (res.msg || '统计失败') + '</span>');
            }
        },
        error: function (xhr, status) {
            $("#btn_test_content").html('<i class="bi bi-play-fill" style="margin-right:4px;"></i>测试');
            $("#btn_test").prop('disabled', false);
            $("#result_display").html('<span style="opacity:0.3; color:#f25767;">' + (status === 'timeout' ? '超时' : '请求失败') + '</span>');
        }
    });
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

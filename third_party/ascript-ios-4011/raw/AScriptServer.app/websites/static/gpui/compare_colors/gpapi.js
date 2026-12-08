var api;
var gp;

// Multi-group data: groups[i] = { slots: [null x 9] }
var groups = [{ slots: new Array(9).fill(null) }];
var activeGroup = 0;

var task = { params: "", data: {} };

function on_load(p_gp, gp_api) {
    gp = p_gp;
    api = gp_api;

    buildSlots();
    renderGroupTabs();
    bindEvents();
    genCode();
}

// --- Slot UI ---

function buildSlots() {
    var container = $("#colors_list");
    container.empty();
    var slots = groups[activeGroup].slots;
    for (var i = 0; i < 9; i++) {
        (function (idx) {
            var k = idx + 1;
            var d = slots[idx];
            var activeClass = d ? ' active' : '';
            var row = $('<div class="color-row' + activeClass + '" id="row-' + k + '">' +
                '<span class="c-index">' + k + '</span>' +
                '<div class="c-preview" id="pre-' + k + '"></div>' +
                '<span class="c-hex" id="hex-' + k + '">' + (d ? d.color.toUpperCase() : '--') + '</span>' +
                '<span class="c-pos" id="pos-' + k + '">' + (d ? d.x + ',' + d.y : '--') + '</span>' +
                '<i class="bi bi-x btn-del-row" title="清除"></i>' +
                '</div>');

            if (d) row.find('#pre-' + k).css('background', d.color);

            row.find('.bi-x').click(function () {
                groups[activeGroup].slots[idx] = null;
                buildSlots();
                genCode();
            });

            container.append(row);
        })(i);
    }
}

function updateSlot(idx, data) {
    groups[activeGroup].slots[idx] = data;
    buildSlots();
    genCode();
}

// --- Group Tabs ---

function renderGroupTabs() {
    var container = $("#group_tabs");
    container.find('.group-tab').remove();
    for (var i = 0; i < groups.length; i++) {
        (function (idx) {
            var tab = $('<div class="group-tab' + (idx === activeGroup ? ' active' : '') + '" data-group="' + idx + '">组 ' + (idx + 1) + '</div>');

            if (groups.length > 1) {
                var closeBtn = $('<span class="tab-close">&times;</span>');
                closeBtn.click(function (e) {
                    e.stopPropagation();
                    removeGroup(idx);
                });
                tab.append(closeBtn);
            }

            tab.click(function () {
                switchGroup(idx);
            });

            container.find('#add_group_btn').before(tab);
        })(i);
    }
    // Update result title
    if (groups.length > 1) {
        $("#result_title").text("多组比色结果");
    } else {
        $("#result_title").text("比色结果");
    }
    genCode();
}

function switchGroup(idx) {
    activeGroup = idx;
    renderGroupTabs();
    buildSlots();
}

function addGroup() {
    groups.push({ slots: new Array(9).fill(null) });
    activeGroup = groups.length - 1;
    renderGroupTabs();
    buildSlots();
}

function removeGroup(idx) {
    if (groups.length <= 1) return;
    groups.splice(idx, 1);
    if (activeGroup >= groups.length) activeGroup = groups.length - 1;
    renderGroupTabs();
    buildSlots();
}

// --- Events ---

function bindEvents() {
    $("#add_group_btn").click(addGroup);

    $("#btn_reset_colors").click(function () {
        groups[activeGroup].slots = new Array(9).fill(null);
        buildSlots();
        genCode();
    });

    $("#cfg_diff, #cfg_mode, #cfg_sim").on("change input", genCode);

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

    $.contextMenu({
        selector: "#code_display",
        trigger: 'right',
        items: {
            copy_all: {
                name: "复制代码", callback: function () {
                    copyText($("#code_display").text());
                    if (api && api.sys) api.sys.alert("已复制");
                }
            }
        }
    });
}

// --- Color callback from parent ---

function on_color(key, color) {
    var idx = Number(key) - 1;
    if (idx < 0 || idx >= 9) return;
    updateSlot(idx, {
        x: color.x,
        y: color.y,
        color: '#' + color.c,
        val: color.x + ',' + color.y + ',#' + color.c
    });
}

function on_reload(p_gp) { gp = p_gp; }
function on_rect() { }

function on_data(data) {
    $("#btn_test_content").html('<i class="bi bi-play-fill" style="margin-right:4px;"></i>测试');
    $("#btn_test").prop('disabled', false);

    var result = extractResult(data);

    if (result === true || result === "true") {
        $("#result_display").html('<div style="text-align:center;">' +
            '<i class="bi bi-check-circle" style="font-size:32px; color:#5cc9a7;"></i>' +
            '<div class="result-pass" style="margin-top:4px;">比色通过</div></div>');
    } else {
        $("#result_display").html('<div style="text-align:center;">' +
            '<i class="bi bi-x-circle" style="font-size:32px; color:#f25767;"></i>' +
            '<div class="result-fail" style="margin-top:4px;">比色失败</div></div>');
    }
}

// --- Test ---

function runTest() {
    $("#btn_test_content").html('<span class="spinner-border spinner-border-sm" style="width:14px;height:14px;border-width:2px;margin-right:4px;"></span>测试中...');
    $("#btn_test").prop('disabled', true);

    var diff = parseFloat($("#cfg_diff").val()) || 0.9;
    var mode = parseInt($("#cfg_mode").val()) || 0;
    var sim = parseFloat($("#cfg_sim").val()) || 1.0;
    var imagePath = window.parent.source_path || '';

    // All tests run against the currently loaded image, not the live screen
    var loadBitmap = 'from PIL import Image\n_bmp = Image.open(r"' + imagePath + '").convert("RGB")\n';
    var extraParams = '';
    if (diff != 0.9) extraParams += ',diff=' + diff;
    if (mode != 0) extraParams += ',mode=' + mode;
    if (sim != 1.0) extraParams += ',sim=' + sim;

    var pyCode;
    if (groups.length > 1) {
        var groupStrs = [];
        for (var i = 0; i < groups.length; i++) {
            var s = getGroupColorString(i);
            if (s) groupStrs.push('"' + s + '"');
        }
        if (groupStrs.length < 2) {
            resetTestBtn();
            $("#result_display").html('<span class="result-waiting">至少需要2组颜色</span>');
            return;
        }
        pyCode = 'from ascript.ios.screen import CompareColors\n' + loadBitmap;
        pyCode += '_result = -1\n';
        pyCode += '_groups = [' + groupStrs.join(',') + ']\n';
        pyCode += 'for _i, _g in enumerate(_groups):\n';
        pyCode += '    if CompareColors.compare(_g' + extraParams + ',bitmap=_bmp):\n';
        pyCode += '        _result = _i\n';
        pyCode += '        break\n';
    } else {
        var colorStr = getGroupColorString(0);
        if (!colorStr) {
            resetTestBtn();
            $("#result_display").html('<span class="result-waiting">请先取色</span>');
            return;
        }
        pyCode = 'from ascript.ios.screen import CompareColors\n' + loadBitmap;
        pyCode += '_result = CompareColors.compare("' + colorStr + '"' + extraParams + ',bitmap=_bmp)';
    }

    var baseUrl = window.parent.baseUrl || '';
    $.ajax({
        url: baseUrl + '/api/gp/eval',
        type: 'post',
        data: { code: pyCode, image: imagePath },
        success: function (res) {
            resetTestBtn();
            if (res.code == 1) {
                var result = res.data;
                if (groups.length > 1) {
                    var idx = parseInt(result);
                    showMultiTestResult(isNaN(idx) ? -1 : idx);
                } else {
                    if (result === "True" || result === "true" || result === true) {
                        showSingleResult(true);
                    } else {
                        showSingleResult(false);
                    }
                }
            } else {
                showSingleResult(false);
            }
        },
        error: function () {
            resetTestBtn();
            showSingleResult(false);
        }
    });
}

function resetTestBtn() {
    $("#btn_test_content").html('<i class="bi bi-play-fill" style="margin-right:4px;"></i>测试');
    $("#btn_test").prop('disabled', false);
}

function showSingleResult(pass) {
    if (pass) {
        $("#result_display").html('<div style="text-align:center;">' +
            '<i class="bi bi-check-circle" style="font-size:32px; color:#5cc9a7;"></i>' +
            '<div class="result-pass" style="margin-top:4px;">比色通过</div></div>');
    } else {
        $("#result_display").html('<div style="text-align:center;">' +
            '<i class="bi bi-x-circle" style="font-size:32px; color:#f25767;"></i>' +
            '<div class="result-fail" style="margin-top:4px;">比色失败</div></div>');
    }
}

// All testing goes through backend GPEval for consistency

function extractResult(data) {
    // Try all possible nesting levels: res.data.data or res.data
    if (data && data.data) {
        if (typeof data.data === 'object' && data.data.data !== undefined) {
            return data.data.data;
        }
        return data.data;
    }
    return undefined;
}

function showMultiTestResult(matchIndex) {
    $("#btn_test_content").html('<i class="bi bi-play-fill" style="margin-right:4px;"></i>测试');
    $("#btn_test").prop('disabled', false);

    if (matchIndex >= 0) {
        $("#result_display").html('<div style="text-align:center;">' +
            '<div class="result-multi-index">' + matchIndex + '</div>' +
            '<div style="margin-top:4px; color:#5cc9a7;">匹配组 ' + (matchIndex + 1) + '</div></div>');
    } else {
        $("#result_display").html('<div style="text-align:center;">' +
            '<div class="result-fail" style="font-size:18px;">-1</div>' +
            '<div style="margin-top:4px; opacity:0.5;">无匹配组</div></div>');
    }
}

// --- Code generation ---

function getGroupColorString(groupIdx) {
    var slots = groups[groupIdx].slots;
    var parts = [];
    for (var i = 0; i < slots.length; i++) {
        if (slots[i]) parts.push(slots[i].val);
    }
    return parts.join('|');
}

function buildTaskParams() {
    var diff = parseFloat($("#cfg_diff").val()) || 0.9;
    var mode = parseInt($("#cfg_mode").val()) || 0;
    var sim = parseFloat($("#cfg_sim").val()) || 1.0;

    if (groups.length > 1) {
        var groupStrs = [];
        for (var i = 0; i < groups.length; i++) {
            groupStrs.push('"' + getGroupColorString(i) + '"');
        }
        task.params = '[' + groupStrs.join(',') + ']';
        if (diff != 0.9) task.params += ',diff=' + diff;
        if (mode != 0) task.params += ',mode=' + mode;
        if (sim != 1.0) task.params += ',sim=' + sim;
    } else {
        task.params = '"' + getGroupColorString(0) + '"';
        if (diff != 0.9) task.params += ',diff=' + diff;
        if (mode != 0) task.params += ',mode=' + mode;
        if (sim != 1.0) task.params += ',sim=' + sim;
    }
}

function genCode() {
    buildTaskParams();

    var enhLines = [];
    try { enhLines = api.enhance.getCodeLines(); } catch(e) {}
    var hasEnh = enhLines.length > 0;

    var code = 'from ascript.ios.screen import CompareColors\n';
    if (hasEnh) {
        code += enhLines.join('\n') + '\n\n';
    } else {
        code += '\n';
    }

    var params = task.params;
    if (hasEnh) params += ',image=img';

    if (groups.length > 1) {
        code += 'res = CompareColors.compare_multi(' + params + ')\n';
    } else {
        code += 'res = CompareColors.compare(' + params + ')\n';
    }
    code += 'print(res)';
    $("#code_display").text(code);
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

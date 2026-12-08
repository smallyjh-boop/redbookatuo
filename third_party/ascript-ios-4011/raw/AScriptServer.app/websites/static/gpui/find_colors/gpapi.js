var api;
var colors = new Array(9);
var gp;
var p_max_nums = 1;
var choose_color = -1;

var task = {
    params: ""
};

function on_load(p_gp, gp_api) {
    gp = p_gp;
    api = window.parent;

    // Build color slot rows
    var container = $("#colors_list");
    for (var i = 0; i < colors.length; i++) {
        (function (idx) {
            var k = idx + 1;
            var row = $('<div class="color-row" id="row-' + k + '">' +
                '<span class="c-index">' + k + '</span>' +
                '<div class="c-preview" id="pre-' + k + '"></div>' +
                '<span class="c-hex" id="hex-' + k + '">--</span>' +
                '<span class="c-pos" id="pos-' + k + '">--</span>' +
                '<span class="c-diff" id="diff-' + k + '"></span>' +
                '<i class="bi bi-shuffle btn-del-row" title="偏色计算" style="font-size:12px; opacity:0.3; color:var(--normal-text-color);" id="diffbtn-' + k + '"></i>' +
                '<i class="bi bi-x btn-del-row" title="清除"></i>' +
                '</div>');

            // Delete button
            row.find('.bi-x').click(function () {
                clearSlot(idx);
            });

            // Diff button
            row.find('.bi-shuffle').click(function () {
                choose_color = idx;
                var d = colors[idx];
                if (d) {
                    $("#color_item_diff1").find(".color_item_xy_color_calc").val(d.val);
                    $("#color_item_diff1").find(".color_item_color").css("background-color", d.color);
                }
                $("#submit_diff").show().text("回填颜色:" + k);
                $("#diff_modal").modal("show");
            });

            container.append(row);
        })(i);
    }

    // Bind events
    $("#find_colors_test").click(function () {
        test_data();
    });

    $("#find_colors_submit").click(function () {
        mkae_data();
        api.gpapi.strack.add(task);
    });

    $("#findcolor_mode").on("change", function () {
        p_max_nums = Number($(this).val());
        mk_code();
    });

    $("#btn_reset_all_colors").click(function () {
        for (var i = 0; i < colors.length; i++) {
            colors[i] = null;
            updateSlotUI(i);
        }
        mk_code();
    });

    $("#find_color_space, #ori_select, #find_color_diff, #findcolor_algo").on("change", function () {
        mk_code();
    });

    $(".close_res").click(function () {
        $(".find_res").html('<li class="empty-hint">已清空</li>');
        $("#res_no").text("0");
        api.gpapi.marks.point.clear();
    });

    $("#submit_diff").click(function () {
        if (choose_color > -1) {
            var key_color = $("#color_item_diff1").find(".color_item_xy_color_calc").val();
            var diff_color = $(".color_item_xy_color_calc_res").val();

            if (key_color) {
                var parts = key_color.split(",");
                colors[choose_color] = {
                    val: key_color,
                    x: parts[0],
                    y: parts[1],
                    color: parts[2] || '',
                    diff: diff_color || ''
                };
                updateSlotUI(choose_color);
            }
        }
        $("#diff_modal").modal("hide");
        mk_code();
    });

    $.contextMenu({
        selector: "#findcolor_code",
        trigger: 'right',
        items: {
            copy_params: {
                name: "复制参数", callback: function () {
                    copy(task.params);
                    api.gpapi.sys.alert("复制:" + task.params);
                }
            },
            copy_all: {
                name: "复制全部", callback: function () {
                    var val = $("#findcolor_code").text();
                    copy(val);
                    api.gpapi.sys.alert("复制:" + val);
                }
            }
        }
    });

    mk_code();
}

function updateSlotUI(idx) {
    var k = idx + 1;
    var d = colors[idx];
    var row = $("#row-" + k);
    if (d && d.val) {
        row.addClass('active');
        $("#pre-" + k).css('background', d.color);
        $("#hex-" + k).text((d.color || '--').toUpperCase());
        $("#pos-" + k).text(d.x + ',' + d.y);
        $("#diff-" + k).text(d.diff || '');
    } else {
        row.removeClass('active');
        $("#pre-" + k).css('background', 'transparent');
        $("#hex-" + k).text('--');
        $("#pos-" + k).text('--');
        $("#diff-" + k).text('');
    }
}

function clearSlot(idx) {
    colors[idx] = null;
    updateSlotUI(idx);
    mk_code();
}

function on_reload(p_gp) {
    gp = p_gp;
}

function on_rect(rect) {
    if (rect && rect.length >= 4) {
        $("#find_color_rect").val(rect.join(","));
    } else {
        $("#find_color_rect").val("");
    }
    mk_code();
}

function on_data(data) {
    if (!data.data || data.data.length < 1) {
        alert("没找到任何结果");
        return;
    }
    api.gpapi.marks.point.clear();
    data.data.forEach(function (p, index) {
        api.gpapi.marks.point.add(index + 1, [p.x, p.y]);
    });
}

function on_color(key, color) {
    var key_index = Number(key) - 1;
    if (key_index < 0 || key_index >= 9) return;

    if ($('#diff_modal').hasClass('show')) {
        var dom;
        if (key_index == 0) {
            dom = $("#color_item_diff1");
        } else {
            dom = $("#color_item_diff2");
        }
        dom.find(".color_item_xy_color_calc").val(color.x + ',' + color.y + ',#' + color.c);
        dom.find(".color_item_color").css("background-color", "#" + color.c);
        cacl_diff();
        return;
    }

    colors[key_index] = {
        val: color.x + ',' + color.y + ',#' + color.c,
        x: color.x,
        y: color.y,
        color: '#' + color.c,
        diff: colors[key_index] ? colors[key_index].diff : ''
    };
    updateSlotUI(key_index);
    mk_code();
}

// --- Test & Build ---

function test_data() {
    var btn = $("#find_colors_test_content");
    btn.html('<span class="spinner-border spinner-border-sm" style="width:14px;height:14px;border-width:2px;margin-right:4px;"></span>测试中...');
    $("#find_colors_test").prop('disabled', true);

    try { api.gpapi.marks.point.clear(); } catch(e) {}
    mkae_data();

    var imagePath = window.parent.source_path || '';
    var baseUrl = window.parent.baseUrl || '';

    var findMethod = p_max_nums == 1 ? 'find' : 'find_all';

    // find() 不接受 p_max_num，去掉
    var testParams = task.params;
    if (findMethod === 'find') {
        testParams = testParams.replace(/,?\s*p_max_num\s*=\s*\d+/g, '');
    }

    var pyCode = 'from ascript.ios.screen import FindColors\n';
    pyCode += 'from PIL import Image\nimport json\n';
    pyCode += '_bmp = Image.open(r"' + imagePath + '").convert("RGB")\n';
    pyCode += '_res = FindColors.' + findMethod + '(' + testParams + ',image=_bmp)\n';
    pyCode += 'if _res:\n';
    if (p_max_nums == 1) {
        pyCode += '    _result = json.dumps([{"x":_res.x,"y":_res.y}])\n';
    } else {
        pyCode += '    _result = json.dumps([{"x":p.x,"y":p.y} for p in _res])\n';
    }
    pyCode += 'else:\n';
    pyCode += '    _result = "[]"';

    $.ajax({
        url: baseUrl + '/api/gp/eval',
        type: 'post',
        timeout: 30000,
        data: { code: pyCode, image: imagePath },
        success: function (res) {
            btn.html('<i class="bi bi-play-fill" style="margin-right:4px;"></i>测试');
            $("#find_colors_test").prop('disabled', false);

            if (res.code == 1) {
                var parsed;
                try { parsed = JSON.parse(res.data); } catch(e) { parsed = []; }

                if (!parsed || parsed.length < 1) {
                    $(".find_res").html('<li class="empty-hint">没找到任何结果</li>');
                    $("#res_no").text("0");
                    return;
                }

                $(".find_res").empty();
                $("#res_no").text(parsed.length);

                parsed.forEach(function (p, index) {
                    try { api.gpapi.marks.point.add(index + 1, [p.x, p.y]); } catch(e) {}
                    var item = $('<li class="res-item">' +
                        '<span class="label-tag">#' + (index + 1) + '</span>' +
                        '<span>' + p.x + ', ' + p.y + '</span>' +
                        '</li>');
                    $(".find_res").append(item);
                });
            } else {
                $(".find_res").html('<li class="empty-hint" style="color:#f25767;">' + (res.msg || '测试出错') + '</li>');
            }
        },
        error: function (xhr, status) {
            btn.html('<i class="bi bi-play-fill" style="margin-right:4px;"></i>测试');
            $("#find_colors_test").prop('disabled', false);
            $(".find_res").html('<li class="empty-hint" style="color:#f25767;">' + (status === 'timeout' ? '超时' : '请求失败') + '</li>');
        }
    });
}

function mkae_data(n_modal) {
    var colorStrings = [];
    for (var i = 0; i < colors.length; i++) {
        var d = colors[i];
        if (d && d.val) {
            var s = d.val;
            if (d.diff) s += '-' + d.diff;
            colorStrings.push(s);
        }
    }

    task.params = '"' + colorStrings.join('|') + '"';

    if ($("#find_color_rect").val().length > 0) {
        task.params += ',rect=[' + $("#find_color_rect").val() + ']';
    }

    var diff_str = $("#find_color_diff").val().trim();
    if (diff_str.length > 0 && diff_str != "0.98") {
        task.params += ',diff=' + diff_str;
    }

    var ori_str = Number($("#ori_select").val());
    if (ori_str != 2) {
        task.params += ',ori=' + ori_str;
    }

    if (p_max_nums != 0 && !n_modal) {
        task.params += ',p_max_num=' + p_max_nums;
    }

    var space_str = Number($("#find_color_space").val());
    if (space_str != 5) {
        task.params += ',space=' + space_str;
    }

    var algo = Number($("#findcolor_algo").val());
    if (algo != 0) {
        task.params += ',mode=' + algo;
    }
}

function mk_code() {
    var find_m = p_max_nums == 1 ? "find" : "find_all";
    mkae_data();

    var enhLines = [];
    try { enhLines = api.gpapi.enhance.getCodeLines(); } catch(e) {}
    var hasEnh = enhLines.length > 0;

    var code = 'from ascript.ios.screen import FindColors\n';
    if (hasEnh) {
        code += enhLines.join('\n') + '\n\n';
    } else {
        code += '\n';
    }

    // 和 eval 执行保持一致：find 去掉 p_max_num，find_all 保留
    var params = task.params;
    if (find_m === 'find') {
        params = params.replace(/,?\s*p_max_num\s*=\s*\d+/g, '');
    }
    if (hasEnh) params += ',image=img';
    code += 'res = FindColors.' + find_m + '(' + params + ')\n';
    code += 'print(res)';

    $("#findcolor_code").text(code);
}

function copy(msg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(msg);
    } else {
        // Fallback: use textarea (not input) to preserve newlines
        var ta = document.createElement("textarea");
        ta.value = msg;
        ta.style.cssText = "position:fixed;left:-9999px;";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("Copy");
        ta.remove();
    }
}

function hexToRgb(hex) {
    hex = hex.replace('#', '');
    if (hex.length < 6) hex = hex.split('').map(function (c) { return c + c; }).join('');
    return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];
}

function rgbDifferenceToHex(hex1, hex2) {
    var rgb1 = hexToRgb(hex1), rgb2 = hexToRgb(hex2);
    var dr = Math.abs(rgb1[0] - rgb2[0]).toString(16).padStart(2, '0');
    var dg = Math.abs(rgb1[1] - rgb2[1]).toString(16).padStart(2, '0');
    var db = Math.abs(rgb1[2] - rgb2[2]).toString(16).padStart(2, '0');
    return '#' + dr + dg + db;
}

function cacl_diff() {
    var v1 = $("#color_item_diff1").find(".color_item_xy_color_calc").val();
    var v2 = $("#color_item_diff2").find(".color_item_xy_color_calc").val();
    if (v1 && v2) {
        var c1 = v1.split(",")[2];
        var c2 = v2.split(",")[2];
        if (c1 && c2) {
            $(".color_item_xy_color_calc_res").val(rgbDifferenceToHex(c1, c2));
        }
    }
}

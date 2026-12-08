// var gp_job = [];

// ----
const strackDir = "~/data/gp/"
var temp_gp_dataname = "data.gp"

function api_clean_image_path(filePath) {
    return String(filePath || '').split('&t=')[0];
}

function api_image_cache_time(filePath) {
    var match = String(filePath || '').match(/[?&]t=([^&]+)/);
    return match ? match[1] : null;
}

function api_file_picture_url(filePath, params) {
    params = params || {};
    var url = baseUrl + '/api/file/getpicture?path=' + encodeURIComponent(api_clean_image_path(filePath));
    Object.keys(params).forEach(function (key) {
        if (params[key] !== undefined && params[key] !== null) {
            url += '&' + encodeURIComponent(key) + '=' + encodeURIComponent(params[key]);
        }
    });
    if (params.t === undefined) {
        var cacheTime = api_image_cache_time(filePath);
        if (cacheTime) url += '&t=' + encodeURIComponent(cacheTime);
    }
    return url;
}

var gpapi = {
    url: baseUrl,
    file: {
        file_url:api_file_url,
        url: api_file_url,
        img_url:api_file_url,
        path: {
            workspace: "~/",
            model: "~/modules/",
            screen: "~/data/screenshot/",
            concat: api_file_path_concat
        },
        read:api_file_read,
        copy: api_file_copy,
        dir:api_file_dir,
        rname:api_file_rname,
        delete: api_file_delect,
        write: api_file_write,
    },
    strack: {
        info: {
            id: "",
            name: "",
            path: "",
            data_path: "",
        },
        result:undefined,
        export: api_strack_export,
        save_res: {},
        load: api_strack_load,
        daos: [],
        add: api_strack_insert,
        delete: api_strack_delect,
        clear: api_strack_clear,
        run: api_strack_run,
        test: api_strack_test,
        res: api_strack_res_get_path,
        file:api_strack_file
    },
    stack:undefined,
    marks: {
        point: {
            daos: [],
            add: api_marks_point_add,
            clear: api_marks_point_clear
        },
        rect: {
            daos: [],
            add: api_marks_rect_add,
            clear: api_marks_rect_clear
        },
    },
    image: {
        show:api_image_show,
        get_rect: api_get_rect,
        set_rect: api_set_rect,
        get_color: {},
        crop: api_image_crop
    },
    module: {
        current: undefined,
        all: undefined,
        get_all: api_module_getlist
    },
    sys:{
        copy:api_sys_copy,
        alert:api_sys_tip
    },
    enhance: {
        getCodeLines: function() { return typeof getEnhanceCodeLines === 'function' ? getEnhanceCodeLines() : []; },
        hasEnhance: function() { return typeof hasEnhance === 'function' ? hasEnhance() : false; }
    }
}

gpapi.stack = gpapi.strack

function api_image_show(path){
    gp_path = path;
    showImg(gp_path)
}

function api_getimage() {
    alert("img")
}

function api_get_rect() {
    // Read from img_view.js box state
    if (typeof box !== 'undefined' && box.w > 2 && box.h > 2) {
        var ux = box.w < 0 ? box.x + box.w : box.x;
        var uy = box.h < 0 ? box.y + box.h : box.y;
        var uw = Math.abs(box.w);
        var uh = Math.abs(box.h);
        return [Math.floor(ux), Math.floor(uy), Math.floor(ux + uw), Math.floor(uy + uh)];
    }
    return []
}

function api_set_rect(rect, noti_iframe) {
    if (rect == undefined || !rect || rect.length < 4) {
        // Clear selection via img_view.js
        if (typeof window.clearSelection === 'function') window.clearSelection();
        return;
    }

    // Set box state in img_view.js
    if (typeof box !== 'undefined') {
        box.x = rect[0];
        box.y = rect[1];
        box.w = rect[2] - rect[0];
        box.h = rect[3] - rect[1];
        if (typeof updateSelectionUI === 'function') {
            document.getElementById('selection_group').style.visibility = 'visible';
            updateSelectionUI();
        }
    }

    if (noti_iframe) {
        if (typeof gp_rect_change === 'function') gp_rect_change();
    }
}

function api_get_xycolor() {

}

function api_strack_load() {
    // 创建临时目录（strack.test 需要写临时文件）
    var temp_gpname = "as_gp_test_screen_temp";
    var temp_gpdir = strackDir + temp_gpname;

    $.ajax({
        url: baseUrl + '/api/gp/create',
        type: 'post',
        data: { path: temp_gpdir, name: temp_gp_dataname, type: "file" },
        async: false,
        success: function (res) {},
        error: function (err) {}
    });

    gpapi.strack.info.gpname = temp_gpname;
    gpapi.strack.info.name = temp_gpname;
    gpapi.strack.info.path = temp_gpdir;
    gpapi.strack.info.data_path = temp_gpdir + "/" + temp_gp_dataname;
    gpapi.strack.info.id = temp_gpname;
}

// === GP管线相关方法已禁用 ===
function api_strack_export() {}
function api_strack_res_get_path(file) { return ''; }
function api_strack_file(file) { return {path:'',url:''}; }
function api_strack_daos_exist(nid) { return false; }
function api_strack_insert(data) {
    // GP管线已禁用，走原 /api/gp/strack 执行并返回结果
    api_strack_test(data, function (res) {
        if (res.code == 1) {
            // res.data 已经是 JSON.parse 后的对象: {image:"...", data:..., offset_x:..., offset_y:...}
            // 直接传给 fill_excute_res，格式和原来完全一致
            fill_excute_res(res.data, true);
        } else {
            var msg = res.msg || '执行失败';
            alert(msg);
        }
    });
}
function api_strack_update(data) {}
function api_strack_delect(nid) {
}

function api_strack_clear() {}

function api_strack_test(data, listener) {

    var gp = JSON.parse(JSON.stringify(gpframe.contentWindow.gp));

    if (!gp.nid) {
        gp["nid"] = Date.now();
    }
    if (data) {
        gp["data"] = data;
    }

    console.log("strack.test gp:", JSON.stringify(gp));

    // 只发当前这一个任务到原 /api/gp/strack（不构建完整管线）
    var singleTask = [gp];

    var imgPath = source_path || '';
    if (imgPath.indexOf('&t=') > 0) imgPath = imgPath.substring(0, imgPath.indexOf('&t='));

    if (!imgPath) {
        if (listener) listener({ code: 0, msg: '请先截图' });
        return;
    }

    $.ajax({
        url: baseUrl + '/api/gp/strack',
        type: 'post',
        data: { strack: JSON.stringify(singleTask), image: imgPath, gp: 'as_gp_test_screen_temp' },
        async: true,
        success: function (res) {
            if (res.code == 1) {
                try {
                    res.data = JSON.parse(res.data);
                } catch (e) {}
            }
            listener(res);
        },
        error: function (err) {
            listener({ code: 0, msg: '请求失败' });
        }
    });
}

function api_strack_run(listener, pos) {
    // GP管线已禁用
    if (listener) {
        listener({ code: 1, data: { image: source_path, data: "" } });
    }
}


function api_marks_point_add(id, xy) {
    gpapi.marks.point.daos.push({ id: id, x: xy[0], y: xy[1] })
    // Use SVG-based mark from img_view.js
    if (typeof window.addPointMark === 'function') {
        window.addPointMark(id + '', xy[0], xy[1]);
    }
    $("#toolbar_mask_clear").addClass("toolbar_mask_active")
}

function api_marks_point_clear() {
    gpapi.marks.point.daos = []
    var layer = document.getElementById('mark_points_layer');
    if (layer) layer.innerHTML = '';
    $("#toolbar_mask_clear").removeClass("toolbar_mask_active")
}

function api_marks_rect_add(id, rect) {
    gpapi.marks.rect.daos.push({ id: id, rect: rect })
    // Use SVG-based mark from img_view.js
    if (typeof window.addRectMark === 'function') {
        window.addRectMark(id + '', rect[0], rect[1], rect[2], rect[3]);
    }
    $("#toolbar_mask_clear").addClass("toolbar_mask_active")
}

function api_marks_rect_clear() {
    gpapi.marks.rect.daos = []
    var layer = document.getElementById('mark_rects_layer');
    if (layer) layer.innerHTML = '';
    $("#toolbar_mask_clear").removeClass("toolbar_mask_active")
}

// function api_marks_rect_add(id,rect){
//     var dom = $("#mark-point-item").clone()
//     gpapi.marks.point.daos.push({id:id,x:xy[0],y:xy[1]})
//     dom.appendTo(".mark-points")
//     dom.attr("id",null)
//     dom.find(".mark-points-number").text(id+"")
//     dom.find(".mark-points-xy").text(xy[0]+","+xy[1])

//     changeImageMarkSize()

// }

function api_image_crop(listener, p_rect, target_path) {
    if (p_rect) {
        $.ajax({
            url: `${baseUrl}/api/gp/image/crop`,
            type: 'post',
            data: { image: gp_path, rect: JSON.stringify(p_rect), target: target_path },
            async: true,
            success: function (res) {
                if (res.code == 1) {
                    listener(res.data)
                    // fill_excute_res(data,param_gpjob[param_gpjob.length-1])
                } else {
                    alert(res.msg)
                }
            },
            error: function (err) {
                alert(res.msg)
            }
        })
    } else {
        return source_path
    }
}

function api_file_url(file_path) {
    return api_file_picture_url(file_path);
}

function api_file_path_concat(paths) {
    var real_path = ""
    paths.forEach(path => {
        var spc = ""
        if(!path.startsWith("/")){
            spc = "/"
        }
        real_path = real_path +spc+ path;
    });
    real_path = real_path.replace(/\/\//g, '/')
    return real_path;
}

function api_file_read(source_file,listener){
    $.ajax({
        url: `${baseUrl}/api/file/get`,
        type: 'post',
        data: { path: source_file },
        async: false,
        success: function (res) {
            if (listener && res) {
                listener(res)
            }
        },
        error: function (err) {
            alert(err)
        }
    })
}

function api_file_copy(source_file, target_file, listener) {
    $.ajax({
        url: `${baseUrl}/api/file/copy`,
        type: 'post',
        data: { source: source_file, target: target_file },
        async: false,
        success: function (res) {
            if (res.code == 1) {
                if (listener) {
                    listener(res.data)
                }
                // fill_excute_res(data,param_gpjob[param_gpjob.length-1])
            } else {
                listener(res)
                // alert(res.msg)
            }
        },
        error: function (err) {
            alert(res.msg)
        }
    })
}

function api_file_dir(dir_path,listener){
    $.ajax({
        url: `${baseUrl}/api/file/dir`,
        type: 'post',
        data: { path: dir_path },
        async: false,
        success: function (res) {
            if (listener) {
                listener(res)
            }
        },
        error: function (err) {
            alert(res.msg)
        }
    })
}

function api_file_rname(path,rname,listener){
    $.ajax({
        url: `${baseUrl}/api/file/rename`,
        type: 'post',
        data: { path: path,name:rname },
        async: false,
        success: function (res) {
            if (listener) {
                listener(res)
            }
        },
        error: function (err) {
            alert(res.msg)
        }
    })
}

function api_file_delect(path,listener){
    $.ajax({
        url: `${baseUrl}/api/file/remove`,
        type: 'post',
        data: { path: path },
        async: false,
        success: function (res) {
            if (listener) {
                listener(res)
            }
        },
        error: function (err) {
            alert(res.msg)
        }
    })
}

function api_file_write(path,content){
    $.ajax({
        url: `${baseUrl}/api/file/save`,
        type: 'post',
        data: { path: path,content: content},
        async: false,
        success: function (res) {
            if (listener) {
                listener(res)
            }
        },
        error: function (err) {
            alert(res.msg)
        }
    })
}

function api_module_getlist(listener) {
    $.get(baseUrl + "/api/model/getlist ", {}, function (data, textStatus) {

        listener(data)
    }
    );
}

function api_strack_genor_code(name) {
    var header = []
    var body = []

    header.push("from ascript.ios.screen import gp")
    header.push("from ascript.ios.system import R")
    header.push("")

    body.push(`res = gp.run(R.res('gp/${name}.gp'))`)
    body.push(`if res:`)
    body.push(`   print(res.data)`)

    let all_codes = header.concat(body); 
    var f_code = all_codes.join("\n");
    $("#gp_export_code").val(f_code)
}

function api_strack_source_code(name) {
    var header = []
    var body = []

    header.push("from ascript.ios.screen import gp")
    header.push("from ascript.ios.system import R")
    header.push("")

    body.push(`res = gp.run(R.res('gp/${name}.gp'))`)
    body.push(`if res:`)
    body.push(`   print(res.data)`)

    let all_codes = header.concat(body); 
    var f_code = all_codes.join("\n");
    $("#gp_export_code").val(f_code)
}

function api_sys_copy(msg){
    // alert(msg)
    var createInput = document.createElement("input");
    createInput.value = msg;
    document.getElementById("container_img").appendChild(createInput);
    createInput.select();
    document.execCommand("Copy");
    createInput.className = 'createInput';
    createInput.style.display = "none";

    api_sys_tip("已复制:"+msg)

    // alert(createInput.value)
}

function api_sys_copy_form(msg,formid){
    // alert(msg)
    createInput = document.getElementById(formid)
    createInput.select();
    document.execCommand("Copy");

    api_sys_tip("已复制:"+msg)

    // alert(createInput.value)
}

async function copyToClipboard(text) {
    try {
      await navigator.clipboard.writeText(text);
      console.log('Text copied to clipboard');
    } catch (err) {
      console.error('Failed to copy text: ', err);
    }
  }
  

var _tipTimer = null;
function api_sys_tip(msg){
    if (msg.length > 50) msg = msg.slice(0, 50) + '...';
    var toast = document.getElementById('as_toast');
    var msgEl = document.getElementById('as_toast_msg');
    if (!toast || !msgEl) return;
    msgEl.textContent = msg;
    toast.style.display = 'flex';
    toast.style.animation = 'none';
    toast.offsetHeight; // reflow
    toast.style.animation = 'toastIn 0.25s ease-out';
    clearTimeout(_tipTimer);
    _tipTimer = setTimeout(function() {
        toast.style.animation = 'toastOut 0.3s ease-in forwards';
        setTimeout(function() { toast.style.display = 'none'; }, 300);
    }, 2000);
}

function showGPBoard() {
    var board = document.getElementById('coder_board');
    if (board) board.style.display = '';
}

function hideGPBoard() {
    var board = document.getElementById('coder_board');
    if (board) board.style.display = 'none';
}

// ==================== 帮助按钮 ====================

$(function() {
    var helpBtn = $('#help_btn');
    var helpPanel = $('#help_panel');
    var helpTimer;

    helpBtn.on('mouseenter', function() {
        clearTimeout(helpTimer);
        helpPanel.show();
    }).on('mouseleave', function() {
        helpTimer = setTimeout(function() { helpPanel.hide(); }, 400);
    });

    helpPanel.on('mouseenter', function() {
        clearTimeout(helpTimer);
    }).on('mouseleave', function() {
        helpTimer = setTimeout(function() { helpPanel.hide(); }, 400);
    });
});

// ==================== 图片增强 ====================

var _enhance_original_path = null;  // 增强前的原图路径
var _enhance_temp_path = null;      // 增强后的临时图路径
var _enhance_hide_timer = null;

// 获取当前增强选项
function getEnhanceOptions() {
    var opts = [];
    // 顺序：灰度 → 对比度 → 去噪 → 反转 → 二值化 → 加粗/减细
    if ($('#enh_gray').is(':checked')) opts.push({id: 'gray'});
    if ($('#enh_contrast').is(':checked')) opts.push({id: 'contrast', v: parseFloat($('#enh_contrast_v').val())});
    if ($('#enh_blur').is(':checked')) opts.push({id: 'blur', k: parseInt($('#enh_blur_k').val())});
    if ($('#enh_invert').is(':checked')) opts.push({id: 'invert'});
    if ($('#enh_thresh').is(':checked')) opts.push({id: 'thresh', v: parseInt($('#enh_thresh_v').val())});
    if ($('#enh_erode').is(':checked')) opts.push({id: 'erode', n: parseInt($('#enh_erode_n').val())});
    if ($('#enh_dilate').is(':checked')) opts.push({id: 'dilate', n: parseInt($('#enh_dilate_n').val())});
    return opts;
}

// 生成增强 Python 代码片段（给工具生成代码用）
function getEnhanceCodeLines() {
    var opts = getEnhanceOptions();
    if (opts.length === 0) return [];
    var lines = ['import cv2', 'from ascript.ios import screen', '', 'img = screen.capture(format=screen.FORMAT_CV_MAT)'];
    opts.forEach(function(o) {
        if (o.id === 'gray') lines.push('img = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)');
        if (o.id === 'blur') lines.push('img = cv2.GaussianBlur(img, (' + o.k + ',' + o.k + '), 0)');
        if (o.id === 'thresh') {
            lines.push('if len(img.shape) == 3: img = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)');
            lines.push('_, img = cv2.threshold(img, ' + o.v + ', 255, cv2.THRESH_BINARY)');
        }
        if (o.id === 'invert') lines.push('img = cv2.bitwise_not(img)  # 黑白反转');
        if (o.id === 'contrast') lines.push('img = cv2.convertScaleAbs(img, alpha=' + o.v + ', beta=0)  # 增强对比');
        if (o.id === 'erode') lines.push('img = cv2.erode(img, None, iterations=' + o.n + ')  # 文字加粗');
        if (o.id === 'dilate') lines.push('img = cv2.dilate(img, None, iterations=' + o.n + ')  # 文字减细');
    });
    return lines;
}

// 是否有增强选项启用
function hasEnhance() {
    return getEnhanceOptions().length > 0;
}

// 通知 iframe 重新生成代码（增强变化时调用）
function _notifyIframeGenCode() {
    try {
        var gpf = document.getElementById("gpiframe");
        if (gpf && gpf.contentWindow) {
            if (gpf.contentWindow.genCode) gpf.contentWindow.genCode();
            else if (gpf.contentWindow.mk_code) gpf.contentWindow.mk_code();
        }
    } catch (e) {}
}

// 应用增强到当前截图并更新预览
var _enhance_applying = false;
function applyEnhance() {
    if (_enhance_applying) return;
    _enhance_applying = true;

    var opts = getEnhanceOptions();
    // 更新蓝点指示器
    $('#enhance_dot').toggle(opts.length > 0);

    if (opts.length === 0) {
        // 无增强，恢复原图
        if (_enhance_original_path && source_path !== _enhance_original_path) {
            source_path = _enhance_original_path;
            var imgEl = document.getElementById('img_preview');
            if (imgEl) imgEl.src = api_file_picture_url(source_path, { t: Date.now() });
        }
        _enhance_temp_path = null;
        _enhance_applying = false;
        _notifyIframeGenCode();
        return;
    }

    // 记住原图
    var origPath = _enhance_original_path || source_path;
    if (!origPath) return;
    _enhance_original_path = origPath;

    // 构造 Python 代码
    var pyCode = 'import cv2\n';
    pyCode += '_img = cv2.imread(r"' + origPath + '")\n';
    opts.forEach(function(o) {
        if (o.id === 'gray') pyCode += '_img = cv2.cvtColor(_img, cv2.COLOR_BGR2GRAY)\n';
        if (o.id === 'blur') pyCode += '_img = cv2.GaussianBlur(_img, (' + o.k + ',' + o.k + '), 0)\n';
        if (o.id === 'thresh') {
            pyCode += 'if len(_img.shape) == 3: _img = cv2.cvtColor(_img, cv2.COLOR_BGR2GRAY)\n';
            pyCode += '_, _img = cv2.threshold(_img, ' + o.v + ', 255, cv2.THRESH_BINARY)\n';
        }
        if (o.id === 'invert') pyCode += '_img = cv2.bitwise_not(_img)\n';
        if (o.id === 'contrast') pyCode += '_img = cv2.convertScaleAbs(_img, alpha=' + o.v + ', beta=0)\n';
        if (o.id === 'dilate') pyCode += '_img = cv2.dilate(_img, None, iterations=' + o.n + ')\n';
        if (o.id === 'erode') pyCode += '_img = cv2.erode(_img, None, iterations=' + o.n + ')\n';
    });
    var tempPath = origPath + '.enhance.png';
    pyCode += 'cv2.imwrite(r"' + tempPath + '", _img)\n';
    pyCode += '_result = "ok"\n';

    $.ajax({
        url: baseUrl + '/api/gp/eval',
        type: 'post',
        data: { code: pyCode, image: origPath },
        success: function(res) {
            if (res.code == 1) {
                _enhance_temp_path = tempPath;
                source_path = tempPath;
                // 直接更新图片 src，不调 showImg（避免触发 _loadImage 循环）
                var imgEl = document.getElementById('img_preview');
                if (imgEl) imgEl.src = api_file_picture_url(tempPath, { t: Date.now() });
            }
            _enhance_applying = false;
            _notifyIframeGenCode();
        },
        error: function() {
            _enhance_applying = false;
        }
    });
}

// 暴露给 iframe 工具获取增强后的 source_path
function getEnhancedSourcePath() {
    return _enhance_temp_path || source_path;
}

$(function() {
    var panel = $('#enhance_panel');
    var btn = $('#toolbar_enhance');
    var hideTimer;

    // 面板嵌套在 btn 内，统一监听 btn（包含面板）的 enter/leave
    btn.on('mouseenter', function() {
        clearTimeout(hideTimer);
        panel.show();
    }).on('mouseleave', function() {
        hideTimer = setTimeout(function() {
            panel.hide();
        }, 600);
    });

    // 面板本身也阻止关闭（双重保险）
    panel.on('mouseenter', function() {
        clearTimeout(hideTimer);
    }).on('mouseleave', function() {
        hideTimer = setTimeout(function() {
            panel.hide();
        }, 600);
    });

    // 勾选变化 → 显示/隐藏参数 + 应用增强
    $('#enh_gray').on('change', applyEnhance);
    $('#enh_invert').on('change', applyEnhance);
    $('#enh_contrast').on('change', function() {
        $('#enh_contrast_v').toggle(this.checked);
        applyEnhance();
    });
    $('#enh_blur').on('change', function() {
        $('#enh_blur_k').toggle(this.checked);
        applyEnhance();
    });
    $('#enh_thresh').on('change', function() {
        $('#enh_thresh_v').toggle(this.checked);
        applyEnhance();
    });
    $('#enh_dilate').on('change', function() {
        $('#enh_dilate_n').toggle(this.checked);
        applyEnhance();
    });
    $('#enh_erode').on('change', function() {
        $('#enh_erode_n').toggle(this.checked);
        applyEnhance();
    });

    // 参数变化 → 重新应用
    $('#enh_blur_k, #enh_thresh_v, #enh_dilate_n, #enh_erode_n, #enh_contrast_v').on('change', applyEnhance);

    // 重置
    $('#enhance_reset').on('click', function() {
        $('#enh_gray, #enh_blur, #enh_thresh, #enh_dilate, #enh_erode, #enh_invert, #enh_contrast').prop('checked', false).trigger('change');
        $('.enhance-param').hide();
        if (_enhance_original_path) {
            source_path = _enhance_original_path;
            showImg(source_path + '&t=' + Date.now(), true);
        }
        _enhance_temp_path = null;
        _enhance_original_path = null;
        $('#enhance_dot').hide();
    });
});

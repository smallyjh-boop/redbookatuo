// ===== YOLO 标注工具 =====

const uploadDir = "~/label/";
var image = document.getElementById('img_preview');
var image_data_object = null;
var conimg = $("#viewer_container");
var part_box = $("#part_box");
var loadModule = null;
var tags = [];
var imageLables = null;
var showimg = null;

// 缩放/平移状态
var viewScale = 1;
var viewX = 0, viewY = 0;
var isPanning = false;
var panStartX = 0, panStartY = 0;
var panStartVX = 0, panStartVY = 0;

// 画框状态
var isDrawing = false;
var drawStartX = 0, drawStartY = 0;
var scope_pos = [null, null];

// 标注框交互状态
var selectedMarkIndex = -1;
var isMarkDragging = false;
var isMarkResizing = false;
var markDragStart = { mx: 0, my: 0, ox: 0, oy: 0, ow: 0, oh: 0 };
var markResizeDir = '';
var markClickStartPos = { x: 0, y: 0, idx: -1 };
var isBoxResizing = false;
var boxResizeDir = '';
var boxResizeStart = {};
var isBoxDragging = false;
var boxDragStart = {};

// 类别颜色
var TAG_COLORS = ['#4ec9b0','#007acc','#dcdcaa','#ce9178','#c586c0','#569cd6','#f48771','#b5cea8','#d7ba7d','#6a9955'];

function getTagColor(index) {
    return TAG_COLORS[index % TAG_COLORS.length];
}

// ===== 初始化 =====
window.onload = function () {
    image.onload = function () {
        $("#image_loading").hide();
        image_data_object = getImageData();
        $("#header_pixels").text(image_data_object.width + " × " + image_data_object.height);
        fitToView();
        updateMarks();
    };

    getLMoudles();

    // 工具栏
    $("#toolbar_img_capture, #empty_capture").click(function () { if (loadModule) captureToLabel(); });
    $("#empty_upload, #toolbar_float_upload").click(function () { if (loadModule) triggerFolderUpload(); });
    $("#toolbar_img_delall").click(function () {
        if (!loadModule) return;
        if (!confirm("确定删除该标注集下所有图片和标注？")) return;
        var btn = $(this);
        var origHtml = btn.html();
        btn.html('<div class="spinner-border" style="width:12px; height:12px;" role="status"></div>');
        btn.css('pointer-events', 'none');
        removeFile(uploadDir + loadModule.name + "/images", function () {
            removeFile(uploadDir + loadModule.name + "/labels", function () {
                btn.html(origHtml);
                btn.css('pointer-events', '');
                reloadCurrentModule();
            });
        });
    });

    // 标注面板
    $("#lable_pannel_close").click(function () {
        $("#label_pannel").hide();
        _relabelIndex = -1;
        $(".label-tag-panel-header span:first").text('选择类别');
    });
    $("#pannel_label_add").click(function () {
        var name = $("#pannel_label_input").val().trim();
        if (!name) return;
        if (_relabelIndex >= 0) {
            relabelMark(_relabelIndex, name);
        } else {
            addLabel(name);
        }
    });
    $("#pannel_label_input").keydown(function (e) {
        if (e.key === 'ArrowDown') { e.preventDefault(); moveTagSelection(1); return; }
        if (e.key === 'ArrowUp') { e.preventDefault(); moveTagSelection(-1); return; }
        if (e.key === 'Enter') {
            e.preventDefault();
            var items = $("#module_tags li:visible");
            if (tagMenuIndex >= 0 && tagMenuIndex < items.length) {
                items.eq(tagMenuIndex).click();
            } else {
                var name = $(this).val().trim();
                if (!name) return;
                if (_relabelIndex >= 0) {
                    relabelMark(_relabelIndex, name);
                } else {
                    addLabel(name);
                }
            }
            return;
        }
    });
    $("#pannel_label_input").on('input', function () {
        var val = $(this).val().toLowerCase();
        tagMenuIndex = -1;
        $("#module_tags li").removeClass('tag-hover').each(function () {
            $(this).toggle($(this).text().toLowerCase().indexOf(val) >= 0);
        });
    });

    // 缩放
    $("#toolbar_zoom_fit").click(function () { fitToView(); });

    // 上一张/下一张/定位
    $("#toolbar_prev").click(function () { switchImage(-1); });
    $("#toolbar_next").click(function () { switchImage(1); });
    $("#toolbar_locate").click(function () { locateCurrentImage(); });

    // 重命名当前标注集
    $("#btn_rename_module").click(function () {
        if (!loadModule) return;
        var oldName = loadModule.name;
        var newName = prompt("重命名标注集", oldName);
        if (newName && newName.trim() && newName.trim() !== oldName) {
            $.get(baseUrl + "/api/file/rename?path=" + uploadDir + oldName + "&name=" + newName.trim(), function () {
                loadModule.name = newName.trim();
                $("#clabelmodule_name").text(newName.trim());
                getLMoudles_then(function () {
                    loadFullModule(newName.trim());
                });
            });
        }
    });

    // 删除当前标注集
    $("#btn_delete_module").click(function () {
        if (!loadModule) return;
        if (!confirm("确定删除整个标注集 '" + loadModule.name + "'？\n所有图片和标注将被永久删除！")) return;
        removeFile(uploadDir + loadModule.name, function () {
            loadModule = null;
            showimg = null;
            $("#clabelmodule_name").text("选择标注集");
            $("#clabelmodule_count").text("");
            $("#images_list").empty();
            $("#image_label_list").empty();
            $("#img_labels").empty();
            image.src = '';
            showEmptyState();
            getLMoudles();
        });
    });

    // 创建/上传标注集
    $("#lables_create_new").click(function () { createLabelModule(); });
    $("#lable_cnp_upload").click(function () {
        $("#zip_upload_input").click();
    });
    $("#zip_upload_input").on('change', function () {
        var file = this.files[0];
        if (!file) return;
        if (!file.name.toLowerCase().endsWith('.zip')) {
            alert("仅支持上传 .zip 格式的标注集文件");
            this.value = '';
            return;
        }
        // 用文件名（去后缀）作为标注集名，重名加后缀
        var baseName = file.name.replace(/\.zip$/i, '');
        var targetName = baseName;
        var existing = [];
        $("#label_menu .dropdown-item").each(function () {
            existing.push($(this).find('span').text() || $(this).text());
        });
        var suffix = 1;
        while (existing.indexOf(targetName) >= 0) {
            targetName = baseName + '_' + suffix;
            suffix++;
        }

        var formData = new FormData();
        formData.append("data", file);
        var targetPath = uploadDir + targetName + '.zip';
        var zipDir = uploadDir + targetName;

        showUploadToast("正在上传并解压标注集...", "ok");

        $.ajax({
            url: baseUrl + '/api/file/upload?path=' + targetPath + '&zip=' + zipDir,
            type: 'POST',
            data: formData,
            processData: false,
            contentType: false,
        }).done(function (res) {
            // 解压完成后，整理目录格式（train/val 合并 + yaml 转 tag.txt）
            $.get(baseUrl + "/api/tool/yolo/import?name=" + targetName, function () {
                showUploadToast("标注集 '" + targetName + "' 导入成功", "ok");
                getLMoudles_then(function () {
                    loadFullModule(targetName);
                });
            });
        }).fail(function () {
            showUploadToast("上传失败", "warn");
        });

        this.value = '';
    });

    // 导出
    $("#module_export_cnp").click(function () { if (loadModule) window.open(baseUrl + "/api/tool/yolo/export?name=" + loadModule.name); });
    $("#module_export_cnp_local").click(function () { if (loadModule) window.open(baseUrl + "/api/tool/yolo/export?name=" + loadModule.name + "&type=zip"); });
    $("#module_export_train").click(function () { if (loadModule) window.open("http://card.nspirit.cn/"); });
    $("#module_export_train_local").click(function () { window.open("http://ascript.cn/docs/android/api/screen/yolo/v8/traing"); });

    // 自动标注
    $("#toolbar_auto_label").click(function () {
        if (!loadModule) return;
        $("#auto_label_panel").toggle();
    });
    $("#auto_label_close").click(function () { stopAutoLabel(); $("#auto_label_panel").hide(); });
    $("#al_start").click(function () { startAutoLabel(); });
    $(".al-scope-btn").click(function () {
        $(".al-scope-btn").removeClass("active");
        $(this).addClass("active");
    });
    $("#al_stop").click(function () { stopAutoLabel(); });

    // 模型文件选择上传 + 缓存
    var alFileTarget = null;
    restoreModelFiles();

    var alFileAccept = { param: '.param', bin: '.bin', yaml: '.yaml,.yml' };
    $("#al_param_btn").click(function () { alFileTarget = 'param'; $("#al_file_input").attr('accept', alFileAccept.param).click(); });
    $("#al_bin_btn").click(function () { alFileTarget = 'bin'; $("#al_file_input").attr('accept', alFileAccept.bin).click(); });
    $("#al_yaml_btn").click(function () { alFileTarget = 'yaml'; $("#al_file_input").attr('accept', alFileAccept.yaml).click(); });

    $("#al_file_input").on('change', function () {
        var file = this.files[0];
        if (!file || !alFileTarget) return;
        var target = alFileTarget;
        var validExt = alFileAccept[target].split(',');
        var fileName = file.name.toLowerCase();
        var extOk = validExt.some(function (ext) { return fileName.endsWith(ext); });
        if (!extOk) {
            alert("请选择 " + alFileAccept[target] + " 格式的文件");
            this.value = '';
            return;
        }
        var btn = $("#al_" + target + "_btn");
        var nameEl = $("#al_" + target + "_name");

        btn.addClass('uploading').text('上传中');
        var formData = new FormData();
        formData.append("data", file);
        var remotePath = "~/data/cache/yolo_model/" + file.name;

        $.ajax({
            url: baseUrl + '/api/file/upload?path=' + remotePath,
            type: 'POST',
            data: formData,
            processData: false,
            contentType: false,
        }).done(function () {
            nameEl.text(file.name).addClass('selected');
            nameEl.attr('data-path', remotePath);
            btn.removeClass('uploading').text('更换');
            saveModelFiles();
        }).fail(function () {
            btn.removeClass('uploading').text('选择');
            showUploadToast("上传失败", "warn");
        });

        this.value = '';
    });

    // 标签管理
    $("#btn_tag_manager").click(function () {
        if (!loadModule) return;
        openTagManager();
    });
    $("#tag_manager_close").click(function () { $("#tag_manager_panel").hide(); });
    $("#tag_mgr_clean").click(function () {
        if (!loadModule) return;
        if (!confirm("将清理未被引用的标签，确定？")) return;
        cleanUnusedTags();
        setTimeout(openTagManager, 500);
    });
    $("#tag_mgr_delall").click(function () {
        if (!loadModule || !tags || tags.length === 0) return;
        if (!confirm("确定删除所有标签？这将同时清空所有标注数据！")) return;
        // 删除所有 label 文件和 tag.txt
        removeFile(uploadDir + loadModule.name + "/labels", function () {
            $.get(baseUrl + "/api/file/create", { path: uploadDir + loadModule.name, name: "labels", type: "floder" }, function () {
                // 重写空 tag.txt
                tags = [];
                var tagPath = uploadDir + loadModule.name + "/tag.txt";
                $.post(baseUrl + "/api/file/save", { path: tagPath, content: "nc: 0\r\nnames: []" }, function () {
                    openTagManager();
                    if (showimg) geimageLables(showimg);
                    showUploadToast("已删除所有标签和标注", "ok");
                });
            });
        });
    });

    // 删除未标注图片
    $("#toolbar_img_del_unlabeled").click(function () {
        if (!loadModule) return;
        var unlabeled = $("#images_list .label-list-item:not(.has-label)");
        if (unlabeled.length === 0) { showUploadToast("没有未标注的图片", "ok"); return; }
        if (!confirm("确定删除 " + unlabeled.length + " 张未标注的图片？")) return;

        var btn = $(this);
        var origHtml = btn.html();
        btn.html('<div class="spinner-border" style="width:12px; height:12px;" role="status"></div>');
        btn.css('pointer-events', 'none');

        var total = unlabeled.length, done = 0;
        unlabeled.each(function () {
            var imgName = $(this).find('.image_item_des').text();
            var imgPath = uploadDir + loadModule.name + "/images/" + imgName;
            removeFile(imgPath, function () {
                done++;
                if (done >= total) {
                    btn.html(origHtml);
                    btn.css('pointer-events', '');
                    showUploadToast("已删除 " + total + " 张未标注图片", "ok");
                    reloadCurrentModule();
                }
            });
        });
    });

    // 标注操作
    $("#toolbar_label_delall").click(function () {
        if (!loadModule || !showimg || !imageLables || imageLables.length === 0) return;
        if (!confirm("确定删除当前图片的全部标注？")) return;
        var labelPath = showimg.path.replace("/images/", "/labels/").replace(/\.[^.]+$/, ".txt");
        removeFile(labelPath, function () {
            geimageLables(showimg);
        });
    });

    $("#toolbar_label_clean").click(function () {
        if (!loadModule || !tags || tags.length === 0) return;
        if (!confirm("将删除当前标注集中未被任何标注引用的标签，确定？")) return;
        cleanUnusedTags();
    });

    // 自动截图
    $("#toolbar_auto_capture").click(function () {
        if (!loadModule) return;
        $("#auto_capture_panel").toggle();
    });
    $("#auto_capture_close").click(function () { stopAutoCapture(); $("#auto_capture_panel").hide(); });
    $("#ac_start").click(function () { startAutoCapture(); });
    $("#ac_stop").click(function () { stopAutoCapture(); });
    $("#ac_interval, #ac_count").on('input', function () {
        var v = $(this).val().replace(/[^0-9]/g, '');
        if (v !== $(this).val()) $(this).val(v);
        if (v !== '' && parseInt(v) < 1) $(this).val(1);
        updateAcEstimate();
    });
    setTimeout(updateAcEstimate, 100);

    // 图片过滤
    $(".label-filter-item").click(function () {
        $(".label-filter-item").removeClass("active");
        $(this).addClass("active");
        applyImageFilter();
    });

    // 画布事件
    bindViewerEvents();
};

// ===== 图片查看器 — CSS Transform =====
function applyTransform() {
    $(image).css('transform', 'translate(' + viewX + 'px,' + viewY + 'px) scale(' + viewScale + ')');
    updatePartBox();
}

// 选区框跟随缩放/平移
function updatePartBox() {
    if (!scope_pos[0] || !scope_pos[1] || !part_box.is(':visible')) return;
    var x1 = Math.min(scope_pos[0].x, scope_pos[1].x);
    var y1 = Math.min(scope_pos[0].y, scope_pos[1].y);
    var x2 = Math.max(scope_pos[0].x, scope_pos[1].x);
    var y2 = Math.max(scope_pos[0].y, scope_pos[1].y);
    var sl = x1 * viewScale + viewX;
    var st = y1 * viewScale + viewY;
    var sw = (x2 - x1) * viewScale;
    var sh = (y2 - y1) * viewScale;
    part_box.css({ left: sl, top: st, width: sw, height: sh });
}

function fitToView() {
    if (!image_data_object) return;
    var cw = conimg.width(), ch = conimg.height();
    var iw = image_data_object.width, ih = image_data_object.height;
    viewScale = Math.min(cw / iw, ch / ih, 1) * 0.9;
    viewX = (cw - iw * viewScale) / 2;
    viewY = (ch - ih * viewScale) / 2;
    applyTransform();
    updateMarks();
}

function zoomAt(cx, cy, factor) {
    var newScale = viewScale * factor;
    if (newScale < 0.05 || newScale > 20) return;
    viewX = cx - (cx - viewX) * (newScale / viewScale);
    viewY = cy - (cy - viewY) * (newScale / viewScale);
    viewScale = newScale;
    applyTransform();
    updateMarks();
}

function screenToImage(sx, sy) {
    var rect = conimg[0].getBoundingClientRect();
    return {
        x: Math.round((sx - rect.left - viewX) / viewScale),
        y: Math.round((sy - rect.top - viewY) / viewScale)
    };
}

// ===== 画布事件 =====
function bindViewerEvents() {
    var el = conimg[0];

    el.addEventListener('contextmenu', function (e) { e.preventDefault(); });

    // 双击缩放 — 用标记防止和画框冲突
    var dblClicked = false;

    el.addEventListener('dblclick', function (e) {
        e.preventDefault();
        dblClicked = true;
        isDrawing = false;
        part_box.css('display', 'none');
        var rect = el.getBoundingClientRect();
        var cx = e.clientX - rect.left;
        var cy = e.clientY - rect.top;
        if (viewScale > 1.5) {
            fitToView();
        } else {
            zoomAt(cx, cy, 2);
        }
        setTimeout(function () { dblClicked = false; }, 50);
    });

    // 选框手柄拖拽调整
    // 选区框拖拽（completed 状态下 pointer-events: auto）
    part_box.on('mousedown', function (e) {
        if (e.button !== 0) return;
        if ($(e.target).hasClass('box-handle')) return;
        e.stopPropagation();
        isBoxDragging = true;
        boxDragStart = {
            mx: e.clientX, my: e.clientY,
            l: parseFloat(part_box.css('left')),
            t: parseFloat(part_box.css('top')),
            ix0: scope_pos[0].x, iy0: scope_pos[0].y,
            ix1: scope_pos[1].x, iy1: scope_pos[1].y
        };
        $('body').css('cursor', 'move');
        $("#label_pannel").hide();
    });

    // 选区框双击 → 放大到选区 / 恢复
    var boxZoomedIn = false;
    var boxZoomPrev = { scale: 1, x: 0, y: 0 };
    part_box.on('dblclick', function (e) {
        e.stopPropagation();
        if (!scope_pos[0] || !scope_pos[1] || !image_data_object) return;

        if (boxZoomedIn) {
            // 恢复
            viewScale = boxZoomPrev.scale;
            viewX = boxZoomPrev.x;
            viewY = boxZoomPrev.y;
            boxZoomedIn = false;
        } else {
            // 记住当前视图
            boxZoomPrev = { scale: viewScale, x: viewX, y: viewY };
            // 计算选区范围
            var x1 = Math.min(scope_pos[0].x, scope_pos[1].x);
            var y1 = Math.min(scope_pos[0].y, scope_pos[1].y);
            var x2 = Math.max(scope_pos[0].x, scope_pos[1].x);
            var y2 = Math.max(scope_pos[0].y, scope_pos[1].y);
            var bw = x2 - x1, bh = y2 - y1;
            if (bw < 2 || bh < 2) return;
            var cw = conimg.width(), ch = conimg.height();
            // 缩放到选区填满视口 80%
            viewScale = Math.min(cw / bw, ch / bh) * 0.8;
            var cx = (x1 + x2) / 2, cy = (y1 + y2) / 2;
            viewX = cw / 2 - cx * viewScale;
            viewY = ch / 2 - cy * viewScale;
            boxZoomedIn = true;
        }
        applyTransform();
        updateMarks();
        // 刷新标签面板位置
        if ($("#label_pannel").is(':visible')) {
            setTimeout(function () {
                var pbRect = part_box[0].getBoundingClientRect();
                showLabelPanelNear({ clientX: pbRect.right, clientY: pbRect.top });
            }, 50);
        }
    });

    $('.box-handle').on('mousedown', function (e) {
        e.stopPropagation();
        isBoxResizing = true;
        boxResizeDir = $(this).data('dir');
        var pRect = part_box[0].getBoundingClientRect();
        var cRect = conimg[0].getBoundingClientRect();
        boxResizeStart = { mx: e.clientX, my: e.clientY, l: pRect.left - cRect.left, t: pRect.top - cRect.top, w: pRect.width, h: pRect.height };
        $('body').css('cursor', boxResizeDir + '-resize');
        $("#label_pannel").hide();
    });

    el.addEventListener('wheel', function (e) {
        e.preventDefault();
        var rect = el.getBoundingClientRect();
        zoomAt(e.clientX - rect.left, e.clientY - rect.top, e.deltaY < 0 ? 1.15 : 0.87);
    }, { passive: false });

    $(el).on('mousedown', function (e) {
        if (e.button === 1 || e.button === 2 || (e.button === 0 && e.altKey)) {
            isPanning = true;
            panStartX = e.clientX; panStartY = e.clientY;
            panStartVX = viewX; panStartVY = viewY;
            $(el).css('cursor', 'grabbing');
            e.preventDefault();
            return;
        }
        if (e.button === 0 && !e.altKey) {
            if (dblClicked) return;
            if (e.detail > 1) return;

            // 开始新画框（选区框的拖拽由 part_box 自身的 mousedown 处理）
            isDrawing = true;
            drawStartX = e.clientX;
            drawStartY = e.clientY;
            scope_pos[0] = screenToImage(e.clientX, e.clientY);
            part_box.removeClass('completed').css({ display: 'none', width: 0, height: 0 });
            $("#label_pannel").hide();
            e.preventDefault();
        }
    });

    $(document).on('mousemove', function (e) {
        // 坐标/颜色信息
        if (image_data_object) {
            var pos = screenToImage(e.clientX, e.clientY);
            if (pos.x >= 0 && pos.x < image_data_object.width && pos.y >= 0 && pos.y < image_data_object.height) {
                var idx = (pos.y * image_data_object.width + pos.x) * 4;
                var r = image_data_object.data[idx], g = image_data_object.data[idx + 1], b = image_data_object.data[idx + 2];
                var hex = '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1).toUpperCase();
                $("#header_cur_xy").text(pos.x + ", " + pos.y);
                $("#header_cur_rgb").text(hex);
                $("#header_cur_colrshow").css('background-color', hex);
            }
        }

        // 标注框拖拽移动
        if (isMarkDragging && selectedMarkIndex >= 0) {
            var dx = e.clientX - markDragStart.mx;
            var dy = e.clientY - markDragStart.my;
            var mark = $('#img_labels .label-mark[data-index="' + selectedMarkIndex + '"]');
            mark.css({ left: markDragStart.ol + dx, top: markDragStart.ot + dy });
            return;
        }

        // 标注框调整大小
        if (isMarkResizing && selectedMarkIndex >= 0) {
            var mark = $('#img_labels .label-mark[data-index="' + selectedMarkIndex + '"]');
            var dx = e.clientX - markDragStart.mx;
            var dy = e.clientY - markDragStart.my;
            var nl = markDragStart.ol, nt = markDragStart.ot;
            var nw = markDragStart.ow, nh = markDragStart.oh;

            if (markResizeDir.indexOf('e') >= 0) nw = markDragStart.ow + dx;
            if (markResizeDir.indexOf('w') >= 0) { nw = markDragStart.ow - dx; nl = markDragStart.ol + dx; }
            if (markResizeDir.indexOf('s') >= 0) nh = markDragStart.oh + dy;
            if (markResizeDir.indexOf('n') >= 0) { nh = markDragStart.oh - dy; nt = markDragStart.ot + dy; }

            if (nw > 5 && nh > 5) mark.css({ left: nl, top: nt, width: nw, height: nh });
            return;
        }

        // 选框拖拽移动
        if (isBoxDragging) {
            var dx = e.clientX - boxDragStart.mx;
            var dy = e.clientY - boxDragStart.my;
            part_box.css({ left: boxDragStart.l + dx, top: boxDragStart.t + dy });
            // 同步更新图片坐标
            var dix = dx / viewScale;
            var diy = dy / viewScale;
            scope_pos[0] = { x: Math.round(boxDragStart.ix0 + dix), y: Math.round(boxDragStart.iy0 + diy) };
            scope_pos[1] = { x: Math.round(boxDragStart.ix1 + dix), y: Math.round(boxDragStart.iy1 + diy) };
            var sx = Math.min(scope_pos[0].x, scope_pos[1].x), sy = Math.min(scope_pos[0].y, scope_pos[1].y);
            var ex = Math.max(scope_pos[0].x, scope_pos[1].x), ey = Math.max(scope_pos[0].y, scope_pos[1].y);
            $("#header_rect").text('[' + sx + ', ' + sy + ', ' + ex + ', ' + ey + '] ' + (ex - sx) + '×' + (ey - sy));
            return;
        }

        // 选框手柄调整
        if (isBoxResizing) {
            var dx = e.clientX - boxResizeStart.mx;
            var dy = e.clientY - boxResizeStart.my;
            var nl = boxResizeStart.l, nt = boxResizeStart.t, nw = boxResizeStart.w, nh = boxResizeStart.h;
            if (boxResizeDir.indexOf('e') >= 0) nw = boxResizeStart.w + dx;
            if (boxResizeDir.indexOf('w') >= 0) { nw = boxResizeStart.w - dx; nl = boxResizeStart.l + dx; }
            if (boxResizeDir.indexOf('s') >= 0) nh = boxResizeStart.h + dy;
            if (boxResizeDir.indexOf('n') >= 0) { nh = boxResizeStart.h - dy; nt = boxResizeStart.t + dy; }
            if (nw > 5 && nh > 5) {
                part_box.css({ left: nl, top: nt, width: nw, height: nh });
                // 更新 scope_pos
                scope_pos[0] = screenToImage(nl + conimg[0].getBoundingClientRect().left, nt + conimg[0].getBoundingClientRect().top);
                scope_pos[1] = screenToImage(nl + nw + conimg[0].getBoundingClientRect().left, nt + nh + conimg[0].getBoundingClientRect().top);
                var sx = Math.min(scope_pos[0].x, scope_pos[1].x), sy = Math.min(scope_pos[0].y, scope_pos[1].y);
                var ex = Math.max(scope_pos[0].x, scope_pos[1].x), ey = Math.max(scope_pos[0].y, scope_pos[1].y);
                $("#header_rect").text('[' + sx + ', ' + sy + ', ' + ex + ', ' + ey + '] ' + (ex - sx) + '×' + (ey - sy));
            }
            return;
        }

        if (isPanning) {
            viewX = panStartVX + (e.clientX - panStartX);
            viewY = panStartVY + (e.clientY - panStartY);
            applyTransform();
            updateMarks();
            return;
        }

        if (isDrawing) {
            var rect = conimg[0].getBoundingClientRect();
            var x1 = Math.min(drawStartX, e.clientX) - rect.left;
            var y1 = Math.min(drawStartY, e.clientY) - rect.top;
            var w = Math.abs(e.clientX - drawStartX);
            var h = Math.abs(e.clientY - drawStartY);
            part_box.css({ left: x1, top: y1, width: w, height: h, display: w > 3 && h > 3 ? 'block' : 'none' });

            scope_pos[1] = screenToImage(e.clientX, e.clientY);
            var sx = Math.min(scope_pos[0].x, scope_pos[1].x);
            var sy = Math.min(scope_pos[0].y, scope_pos[1].y);
            var ex = Math.max(scope_pos[0].x, scope_pos[1].x);
            var ey = Math.max(scope_pos[0].y, scope_pos[1].y);
            $("#header_rect").text('[' + sx + ', ' + sy + ', ' + ex + ', ' + ey + '] ' + (ex - sx) + '×' + (ey - sy));
        }
    });

    $(document).on('mouseup', function (e) {
        // 标注框拖拽/调整结束
        if ((isMarkDragging || isMarkResizing) && selectedMarkIndex >= 0) {
            var wasDragging = isMarkDragging;
            isMarkDragging = false;
            isMarkResizing = false;
            $('body').css('cursor', '');

            // 判断是否为单击（没有实际移动）
            if (wasDragging && markClickStartPos.idx >= 0) {
                var cdx = Math.abs(e.clientX - markClickStartPos.x);
                var cdy = Math.abs(e.clientY - markClickStartPos.y);
                if (cdx < 4 && cdy < 4) {
                    // 单击 → 弹出重选类别
                    showRelabelPanel(markClickStartPos.idx);
                    markClickStartPos.idx = -1;
                    return;
                }
            }
            markClickStartPos.idx = -1;

            // 实际拖动了 → 保存新位置
            var mark = $('#img_labels .label-mark[data-index="' + selectedMarkIndex + '"]');
            var ml = parseFloat(mark.css('left'));
            var mt = parseFloat(mark.css('top'));
            var mw = parseFloat(mark.css('width'));
            var mh = parseFloat(mark.css('height'));
            var ix1 = (ml - viewX) / viewScale;
            var iy1 = (mt - viewY) / viewScale;
            var ix2 = ix1 + mw / viewScale;
            var iy2 = iy1 + mh / viewScale;
            saveEditedMark(selectedMarkIndex, ix1, iy1, ix2, iy2);
            return;
        }

        if (isBoxDragging) {
            isBoxDragging = false;
            $('body').css('cursor', '');
            if (part_box.is(':visible') && scope_pos[0] && scope_pos[1]) {
                showLabelPanelNear(e);
                filetagsmenus();
            }
            return;
        }
        if (isBoxResizing) {
            isBoxResizing = false;
            $('body').css('cursor', '');
            if (part_box.is(':visible') && scope_pos[0] && scope_pos[1]) {
                showLabelPanelNear(e);
                filetagsmenus();
            }
            return;
        }
        if (isPanning) { isPanning = false; $(el).css('cursor', 'crosshair'); return; }
        if (isDrawing) {
            isDrawing = false;
            if (part_box.is(':visible') && scope_pos[0] && scope_pos[1]) {
                var x1 = Math.min(scope_pos[0].x, scope_pos[1].x);
                var y1 = Math.min(scope_pos[0].y, scope_pos[1].y);
                var x2 = Math.max(scope_pos[0].x, scope_pos[1].x);
                var y2 = Math.max(scope_pos[0].y, scope_pos[1].y);
                scope_pos[0] = { x: x1, y: y1 };
                scope_pos[1] = { x: x2, y: y2 };
                if (x2 - x1 > 3 && y2 - y1 > 3) {
                    part_box.addClass('completed');
                    showLabelPanelNear(e);
                    filetagsmenus();
                }
            }
        }
    });

    $(document).on('keydown', function (e) {
        if (e.key === 'Escape') {
            part_box.css('display', 'none');
            $("#label_pannel").hide();
            selectedMarkIndex = -1;
            updateMarks();
        }
        if ((e.key === 'Delete' || e.key === 'Backspace') && selectedMarkIndex >= 0) {
            if ($(e.target).is('input')) return;
            delImageLabel(selectedMarkIndex);
            selectedMarkIndex = -1;
        }
        if ($(e.target).is('input')) return;
        if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') switchImage(-1);
        if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') switchImage(1);
    });
}

// ===== 图片数据 =====
function getImageData() {
    var cvs = document.getElementById('preview_img_canvas');
    cvs.width = image.naturalWidth;
    cvs.height = image.naturalHeight;
    var ctx = cvs.getContext('2d');
    ctx.drawImage(image, 0, 0);
    return ctx.getImageData(0, 0, image.naturalWidth, image.naturalHeight);
}

// ===== 标注框渲染 =====
function updateMarks() {
    $("#img_labels").empty();
    if (!imageLables || !image_data_object) return;

    var iw = image_data_object.width, ih = image_data_object.height;

    imageLables.forEach(function (p, index) {
        var cx = p.x * iw, cy = p.y * ih;
        var bw = p.w * iw, bh = p.h * ih;
        var x1 = cx - bw / 2, y1 = cy - bh / 2;

        var sx = x1 * viewScale + viewX;
        var sy = y1 * viewScale + viewY;
        var sw = bw * viewScale;
        var sh = bh * viewScale;

        var tagName = (p.pos < tags.length) ? tags[p.pos] : '?';
        var color = getTagColor(p.pos);

        var mark = $('<div class="label-mark"></div>');
        mark.attr('data-index', index);
        mark.css({ left: sx, top: sy, width: sw, height: sh, borderColor: color });
        if (index === selectedMarkIndex) mark.addClass('selected');

        mark.append($('<span class="label-mark-text"></span>').text(tagName).css('background', color));

        // 删除按钮
        var delBtn = $('<div class="label-mark-del"><i class="bi bi-x"></i></div>');
        delBtn.on('mousedown', function (e) {
            e.stopPropagation();
            delImageLabel(index);
        });
        mark.append(delBtn);

        // 四角调整手柄
        ['nw','ne','sw','se'].forEach(function (dir) {
            var handle = $('<div class="mark-handle mark-handle-' + dir + '"></div>');
            handle.on('mousedown', function (e) {
                e.stopPropagation();
                isMarkResizing = true;
                markResizeDir = dir;
                selectedMarkIndex = index;
                markDragStart = {
                    mx: e.clientX, my: e.clientY,
                    ol: parseFloat(mark.css('left')),
                    ot: parseFloat(mark.css('top')),
                    ow: parseFloat(mark.css('width')),
                    oh: parseFloat(mark.css('height'))
                };
                $('body').css('cursor', dir + '-resize');
            });
            mark.append(handle);
        });

        // 单击选中 / 拖拽移动
        mark.on('mousedown', function (e) {
            if (e.button !== 0) return;
            e.stopPropagation();
            selectedMarkIndex = index;
            isMarkDragging = true;
            markClickStartPos = { x: e.clientX, y: e.clientY, idx: index };
            markDragStart = {
                mx: e.clientX, my: e.clientY,
                ol: parseFloat(mark.css('left')),
                ot: parseFloat(mark.css('top')),
                ow: parseFloat(mark.css('width')),
                oh: parseFloat(mark.css('height'))
            };
            $('body').css('cursor', 'move');
        });

        // 悬停联动：标注框 → 标注列表
        mark.on('mouseenter', function () {
            $("#image_label_list .label-list-item").eq(index).addClass('hover-highlight');
        });
        mark.on('mouseleave', function () {
            $("#image_label_list .label-list-item").eq(index).removeClass('hover-highlight');
        });

        mark.appendTo('#img_labels');
    });
}

// 保存编辑后的标注（删除旧的 + 添加新的）
function saveEditedMark(index, newX1, newY1, newX2, newY2) {
    if (!loadModule || !showimg || !image_data_object) return;
    var iw = image_data_object.width, ih = image_data_object.height;

    // clamp
    newX1 = Math.max(0, Math.min(iw, newX1));
    newY1 = Math.max(0, Math.min(ih, newY1));
    newX2 = Math.max(0, Math.min(iw, newX2));
    newY2 = Math.max(0, Math.min(ih, newY2));
    if (newX2 - newX1 < 2 || newY2 - newY1 < 2) return;

    var oldLabel = imageLables[index];
    var tagName = (oldLabel.pos < tags.length) ? tags[oldLabel.pos] : '';
    if (!tagName) return;

    // 先删除旧的
    $.get(baseUrl + "/api/tool/yolo/img/del/label?name=" + loadModule.name + "&iname=" + showimg.name + "&line=" + index, function (res) {
        if (res.code == 1) {
            // 再添加新的
            var nlabel = {
                module: loadModule.name,
                name: tagName,
                image: showimg.name,
                x: (newX1 + newX2) / (2 * iw),
                y: (newY1 + newY2) / (2 * ih),
                w: (newX2 - newX1) / iw,
                h: (newY2 - newY1) / ih
            };
            $.get(baseUrl + "/api/tool/yolo/img/add/label?label=" + encodeURIComponent(JSON.stringify(nlabel)), function (res2) {
                selectedMarkIndex = -1;
                geimageLables(showimg);
            });
        }
    });
}

// ===== 标注管理 =====
function addLabel(name) {
    if (!name || !scope_pos[0] || !scope_pos[1] || !image_data_object || !showimg) return;

    var w = image_data_object.width, h = image_data_object.height;
    var x1 = Math.max(0, Math.min(scope_pos[0].x, scope_pos[1].x));
    var y1 = Math.max(0, Math.min(scope_pos[0].y, scope_pos[1].y));
    var x2 = Math.min(w, Math.max(scope_pos[0].x, scope_pos[1].x));
    var y2 = Math.min(h, Math.max(scope_pos[0].y, scope_pos[1].y));
    if (x2 - x1 < 2 || y2 - y1 < 2) return;

    var nlabel = {
        module: loadModule.name,
        name: name,
        image: showimg.name,
        x: (x1 + x2) / (2 * w),
        y: (y1 + y2) / (2 * h),
        w: (x2 - x1) / w,
        h: (y2 - y1) / h
    };

    if (tags.indexOf(name) < 0) tags.push(name);

    $.get(baseUrl + "/api/tool/yolo/img/add/label?label=" + encodeURIComponent(JSON.stringify(nlabel)), function (res) {
        if (res.code == 1) geimageLables(showimg);
    });

    part_box.css('display', 'none');
    $("#label_pannel").hide();
}

function delImageLabel(index) {
    if (!loadModule || !showimg) return;
    $.get(baseUrl + "/api/tool/yolo/img/del/label?name=" + loadModule.name + "&iname=" + showimg.name + "&line=" + index, function (res) {
        if (res.code == 1) geimageLables(showimg);
    });
}

// ===== 数据加载（使用原始 API） =====
function getLMoudles() {
    $("#imagelist_loading").show();
    $("#label_menu").empty();
    $("#images_list").empty();
    $("#image_label_list").empty();
    $("#imglist_size").text("0");

    $.get(baseUrl + "/api/file/dir?path=~/label/", function (res) {
        $("#imagelist_loading").hide();
        if (res.data && res.data.childs && res.data.childs.length > 0) {
            var dirs = [];
            res.data.childs.forEach(function (e) { if (!e.isFile) dirs.push(e); });

            if (dirs.length < 1) { createLabelModule(); return; }

            dirs.sort(function (a, b) { return b.lastModified - a.lastModified; });

            var firstModule = null;
            dirs.forEach(function (e) {
                var li = buildModuleMenuItem(e);
                $("#label_menu").append(li);
                if (!firstModule) firstModule = e;
            });

            if (firstModule) loadFullModule(firstModule.name);
        } else {
            createLabelModule();
        }
    });
}

function loadFullModule(name) {
    $("#imagelist_loading").show();
    $.get(baseUrl + "/api/file/dir?path=~/label/" + name + "/", function (res) {
        $("#imagelist_loading").hide();
        if (res.data) {
            loadModule = res.data;
            loadModule.name = name;
            $("#clabelmodule_name").text(name);
            getalltags();
            loadLabelModule_fromDir(res.data);
        }
    });
}

function reloadCurrentModule() {
    if (loadModule) loadFullModule(loadModule.name);
}

function getalltags() {
    if (!loadModule) return;
    $.get(baseUrl + "/api/tool/yolo/tags?name=" + loadModule.name, function (res) {
        if (res.code == 1) {
            tags = res.data || [];
        } else {
            tags = [];
        }
    });
}

function geimageLables(img) {
    if (!loadModule) return;
    $.get(baseUrl + "/api/tool/yolo/img/labels?name=" + loadModule.name + "&iname=" + img.name, function (res) {
        if (res.code == 1) {
            imageLables = res.data || [];
            renderLabelList();
            updateMarks();
            updateCurrentImageBadge();
        }
    });
}

function loadLabelModule_fromDir(module) {
    $("#images_list").empty();
    $("#image_label_list").empty();
    $("#img_labels").empty();
    imageLables = null;
    showimg = null;
    image.src = '';
    $("#imglist_size").text("0");

    var imagesDir = null;
    var labelsDir = null;
    if (module.childs) {
        module.childs.forEach(function (f) {
            if (f.name === "images") imagesDir = f;
            if (f.name === "labels") labelsDir = f;
        });
    }

    if (!imagesDir || !imagesDir.childs || imagesDir.childs.length < 1) {
        $("#clabelmodule_count").text("0 张");
        showEmptyState();
        return;
    }
    hideEmptyState();

    // 构建 label 文件名 → 行数 映射（用于显示标注数量）
    var labelMap = {};
    if (labelsDir && labelsDir.childs) {
        labelsDir.childs.forEach(function (f) {
            labelMap[f.name.replace(/\.[^.]+$/, '')] = f;
        });
    }

    var imgs = imagesDir.childs.slice();
    imgs.sort(function (a, b) { return b.lastModified - a.lastModified; });
    $("#imglist_size").text(imgs.length);
    $("#clabelmodule_count").text(imgs.length + " 张");

    imgs.forEach(function (fimg, index) {
        var baseName = fimg.name.replace(/\.[^.]+$/, '');
        var hasLabel = !!labelMap[baseName];
        var labelFile = labelMap[baseName];

        var li = $('<li class="label-list-item"></li>');
        if (hasLabel) li.addClass('has-label');

        var del = $('<i class="bi bi-x image_item_del"></i>');
        var dot = $('<span class="label-status-dot"></span>').addClass(hasLabel ? 'labeled' : 'unlabeled');
        var nameSpan = $('<span class="image_item_des"></span>').text(fimg.name);
        var countBadge = $('<span class="label-count-badge"></span>');

        // 有标注文件时异步获取标注数量
        if (hasLabel) {
            (function (badge, imgName) {
                $.get(baseUrl + "/api/tool/yolo/img/labels?name=" + loadModule.name + "&iname=" + imgName, function (res) {
                    if (res.code == 1 && res.data && res.data.length > 0) {
                        badge.text(res.data.length);
                    }
                });
            })(countBadge, fimg.name);
        }

        del.click(function (ev) {
            ev.stopPropagation();
            removeFile(fimg.path, function () {
                var labelPath = fimg.path.replace("/images/", "/labels/").replace(/\.[^.]+$/, ".txt");
                removeFile(labelPath, function () { reloadCurrentModule(); });
            });
        });

        li.click(function () {
            showImaAndLabel(fimg);
            $("#images_list .label-list-item").removeClass("active");
            li.addClass("active");
        });

        li.append(del).append(dot).append(nameSpan).append(countBadge);
        $("#images_list").append(li);

        if (index === 0) li.click();
    });

    updateFilterCounts();
    applyImageFilter();
}

function showImaAndLabel(fimg) {
    showimg = fimg;
    hideEmptyState();
    $("#image_loading").show();
    image.src = baseUrl + "/api/file/getpicture?path=" + fimg.path + "&t=" + Date.now();
    geimageLables(fimg);
}

// 更新当前图片在列表中的标注数量
function updateCurrentImageBadge() {
    if (!showimg || !imageLables) return;
    var activeLi = $("#images_list .label-list-item.active");
    if (activeLi.length) {
        var badge = activeLi.find('.label-count-badge');
        var count = imageLables.length;
        badge.text(count > 0 ? count : '');
        var dot = activeLi.find('.label-status-dot');
        if (count > 0) {
            activeLi.addClass('has-label');
            dot.removeClass('unlabeled').addClass('labeled');
        } else {
            activeLi.removeClass('has-label');
            dot.removeClass('labeled').addClass('unlabeled');
        }
    }
    updateFilterCounts();
}

function renderLabelList() {
    $("#image_label_list").empty();
    if (!imageLables) return;

    imageLables.forEach(function (label, index) {
        var li = $('<li class="label-list-item"></li>');
        var del = $('<i class="bi bi-x image_item_del"></i>');
        var tagName = (label.pos < tags.length) ? tags[label.pos] : '?';
        var color = getTagColor(label.pos);
        var dot = $('<span class="label-tag-color"></span>').css('background', color);
        var info = $('<span class="image_item_des"></span>').html(
            '<b>' + tagName + '</b> <span style="opacity:0.4; font-size:10px;">' +
            label.x.toFixed(3) + ', ' + label.y.toFixed(3) + ', ' + label.w.toFixed(3) + ', ' + label.h.toFixed(3) +
            '</span>'
        );

        del.click(function (ev) {
            ev.stopPropagation();
            delImageLabel(index);
        });

        li.click(function () {
            selectedMarkIndex = index;
            updateMarks();
        });

        // 悬停联动：标注列表 → 标注框
        li.on('mouseenter', function () {
            $('#img_labels .label-mark[data-index="' + index + '"]').addClass('mark-hover');
        });
        li.on('mouseleave', function () {
            $('#img_labels .label-mark[data-index="' + index + '"]').removeClass('mark-hover');
        });

        li.append(del).append(dot).append(info);
        $("#image_label_list").append(li);
    });
}

var tagMenuIndex = -1; // 当前高亮的类别索引

function filetagsmenus() {
    $("#module_tags").empty();
    tagMenuIndex = -1;
    tags.forEach(function (tag, index) {
        var li = $('<li data-tag-idx="' + index + '"></li>');
        var num = index + 1;
        var shortcut = num <= 9 ? '<span class="label-tag-shortcut">' + num + '</span>' : '';
        li.append($('<span class="label-tag-color"></span>').css('background', getTagColor(index)));
        li.append($('<span></span>').text(tag));
        li.append($(shortcut));
        li.click(function () { addLabel(tag); });
        $("#module_tags").append(li);
    });
}

function moveTagSelection(delta) {
    var items = $("#module_tags li:visible");
    if (items.length === 0) return;
    tagMenuIndex += delta;
    if (tagMenuIndex < 0) tagMenuIndex = items.length - 1;
    if (tagMenuIndex >= items.length) tagMenuIndex = 0;
    items.removeClass('tag-hover');
    items.eq(tagMenuIndex).addClass('tag-hover');
    items.eq(tagMenuIndex)[0].scrollIntoView({ block: 'nearest' });
}

function confirmTagSelection() {
    var items = $("#module_tags li:visible");
    if (tagMenuIndex >= 0 && tagMenuIndex < items.length) {
        items.eq(tagMenuIndex).click();
    }
}

// ===== 面板定位 =====
function showLabelPanelNear(e) {
    if (!part_box.is(':visible')) {
        showLabelPanelAt(e.clientX + 16, e.clientY - 20);
        return;
    }
    var pbRect = part_box[0].getBoundingClientRect();
    var pw = 270, ph = 320;
    var ww = window.innerWidth, wh = window.innerHeight;

    // 优先右侧
    if (pbRect.right + pw + 10 < ww) {
        showLabelPanelAt(pbRect.right + 8, pbRect.top);
    }
    // 左侧
    else if (pbRect.left - pw - 10 > 0) {
        showLabelPanelAt(pbRect.left - pw - 8, pbRect.top);
    }
    // 下方
    else if (pbRect.bottom + ph + 10 < wh) {
        showLabelPanelAt(pbRect.left, pbRect.bottom + 8);
    }
    // 上方
    else {
        showLabelPanelAt(pbRect.left, pbRect.top - ph - 8);
    }
}

function showLabelPanelAt(x, y) {
    var panel = $("#label_pannel");
    var pw = 260, ph = 320;
    var ww = window.innerWidth, wh = window.innerHeight;
    // 防止超出屏幕
    if (x + pw > ww - 10) x = ww - pw - 10;
    if (y + ph > wh - 10) y = wh - ph - 10;
    if (x < 10) x = 10;
    if (y < 10) y = 10;
    panel.css({ left: x + 'px', top: y + 'px' });
    panel.show();
    $("#pannel_label_input").val('').focus();
    _relabelIndex = -1;
    $(".label-tag-panel-header span:first").text('选择类别');
}

// ===== 重选类别 =====
function showRelabelPanel(markIndex) {
    if (!imageLables || markIndex < 0 || markIndex >= imageLables.length) return;
    var label = imageLables[markIndex];
    var oldTag = (label.pos < tags.length) ? tags[label.pos] : '';

    // 复用标注面板，定位到标注框旁边
    var mark = $('#img_labels .label-mark[data-index="' + markIndex + '"]');
    if (mark.length) {
        var r = mark[0].getBoundingClientRect();
        showLabelPanelAt(r.right + 8, r.top);
    } else {
        showLabelPanelAt(window.innerWidth / 2 - 130, window.innerHeight / 2 - 100);
    }
    $(".label-tag-panel-header span:first").text('重选类别 (当前: ' + oldTag + ')');

    // 重建类别列表，点击后执行重选
    $("#module_tags").empty();
    tagMenuIndex = -1;
    tags.forEach(function (tag, idx) {
        var li = $('<li data-tag-idx="' + idx + '"></li>');
        var num = idx + 1;
        var shortcut = num <= 9 ? '<span class="label-tag-shortcut">' + num + '</span>' : '';
        li.append($('<span class="label-tag-color"></span>').css('background', getTagColor(idx)));
        li.append($('<span></span>').text(tag));
        li.append($(shortcut));
        if (tag === oldTag) li.css('opacity', '0.4');
        li.click(function () {
            if (tag === oldTag) return; // 同一个类别不用改
            relabelMark(markIndex, tag);
        });
        $("#module_tags").append(li);
    });

    // 暂存重选状态，让 Enter/数字键也走重选逻辑
    _relabelIndex = markIndex;
}

var _relabelIndex = -1;

function relabelMark(markIndex, newTagName) {
    if (!loadModule || !showimg || !imageLables || markIndex < 0) return;
    var old = imageLables[markIndex];
    var iw = image_data_object.width, ih = image_data_object.height;
    var bw = old.w * iw, bh = old.h * ih;
    var x1 = old.x * iw - bw / 2, y1 = old.y * ih - bh / 2;

    // 删除旧的，添加新类别的
    $.get(baseUrl + "/api/tool/yolo/img/del/label?name=" + loadModule.name + "&iname=" + showimg.name + "&line=" + markIndex, function (res) {
        if (res.code == 1) {
            var nlabel = {
                module: loadModule.name,
                name: newTagName,
                image: showimg.name,
                x: old.x, y: old.y, w: old.w, h: old.h
            };
            if (tags.indexOf(newTagName) < 0) tags.push(newTagName);
            $.get(baseUrl + "/api/tool/yolo/img/add/label?label=" + encodeURIComponent(JSON.stringify(nlabel)), function () {
                _relabelIndex = -1;
                selectedMarkIndex = -1;
                geimageLables(showimg);
            });
        }
    });

    $("#label_pannel").hide();
    $(".label-tag-panel-header span:first").text('选择类别');
}

// ===== 清理未引用标签 =====
function cleanUnusedTags() {
    if (!loadModule) return;
    var btn = $("#toolbar_label_clean");
    var origHtml = btn.html();
    btn.html('<div class="spinner-border" style="width:12px; height:12px;" role="status"></div>');
    btn.css('pointer-events', 'none');

    $.get(baseUrl + "/api/tool/yolo/clean/tags?name=" + loadModule.name, function (res) {
        btn.html(origHtml);
        btn.css('pointer-events', '');
        if (res.code == 1) {
            var removed = res.data || [];
            if (removed.length === 0) {
                showUploadToast("没有未引用的标签", "ok");
            } else {
                showUploadToast("已清理 " + removed.length + " 个: " + removed.join(", "), "ok");
                // 立即从本地 tags 中移除
                tags = tags.filter(function (t) { return removed.indexOf(t) < 0; });
                if (showimg) geimageLables(showimg);
            }
        }
    }).fail(function () {
        btn.html(origHtml);
        btn.css('pointer-events', '');
        showUploadToast("清理失败", "warn");
    });
}

// ===== 模型文件缓存 =====
function saveModelFiles() {
    var data = {};
    ['param', 'bin', 'yaml'].forEach(function (k) {
        var el = $("#al_" + k + "_name");
        var path = el.attr('data-path');
        if (path) data[k] = { name: el.text(), path: path };
    });
    localStorage.setItem('yolo_model_files', JSON.stringify(data));
}

function restoreModelFiles() {
    try {
        var data = JSON.parse(localStorage.getItem('yolo_model_files'));
        if (!data) return;
        ['param', 'bin', 'yaml'].forEach(function (k) {
            if (data[k] && data[k].path) {
                $("#al_" + k + "_name").text(data[k].name).addClass('selected').attr('data-path', data[k].path);
                $("#al_" + k + "_btn").text('更换');
            }
        });
    } catch (e) {}
}

// ===== 自动标注 =====
var alCancelled = false;

function callYoloDetect(pluginName, paramPath, binPath, yamlPath, imagePath, callback) {
    $.ajax({
        url: baseUrl + '/api/tool/yolo/detect',
        type: 'get',
        data: {
            plugin: pluginName,
            param: paramPath,
            bin: binPath,
            yaml: yamlPath,
            image: imagePath
        },
        timeout: 60000
    }).done(function (res) {
        if (res.code == 1 && res.data) {
            var data = res.data;
            // 检查是否返回了错误
            if (typeof data === 'string' && data.indexOf('ERROR:') === 0) {
                callback(data.substring(6), []);
                return;
            }
            var detections;
            try {
                detections = typeof data === 'string' ? JSON.parse(data) : data;
            } catch (e) {
                detections = [];
            }
            callback(null, detections);
        } else {
            callback(res.msg || '检测失败', []);
        }
    }).fail(function () {
        callback('请求超时或失败', []);
    });
}

function startAutoLabel() {
    if (!loadModule) return;

    var pluginName = "Yolov11Ncnn";
    var paramPath = $("#al_param_name").attr('data-path');
    var binPath = $("#al_bin_name").attr('data-path');
    var yamlPath = $("#al_yaml_name").attr('data-path');
    if (!paramPath || !binPath || !yamlPath) { alert("请选择所有模型文件（.param / .bin / .yaml）"); return; }

    var scope = $("input[name='al_scope']:checked").val();
    var imagesToLabel = [];

    if (scope === 'current') {
        if (!showimg) return;
        imagesToLabel.push(showimg);
    } else {
        $("#images_list .label-list-item").each(function () {
            var isLabeled = $(this).hasClass('has-label');
            if (scope === 'all' || (scope === 'unlabeled' && !isLabeled)) {
                var imgName = $(this).find('.image_item_des').text();
                var imgPath = uploadDir + loadModule.name + "/images/" + imgName;
                imagesToLabel.push({ name: imgName, path: imgPath });
            }
        });
    }

    if (imagesToLabel.length === 0) {
        showUploadToast("没有需要标注的图片", "warn");
        return;
    }

    alCancelled = false;
    var total = imagesToLabel.length;
    var done = 0;
    var totalLabels = 0;

    $("#al_start").hide();
    $("#al_stop").show();
    $(".auto-label-panel input, .auto-label-panel input[type=radio]").prop('disabled', true);
    updateAlProgress(0, total);

    function processNext() {
        if (done >= total || alCancelled) {
            finishAutoLabel(done, totalLabels);
            return;
        }

        var img = imagesToLabel[done];

        // 先清除该图片的旧标注
        var labelPath = img.path.replace("/images/", "/labels/").replace(/\.[^.]+$/, ".txt");
        removeFile(labelPath, function () {

        callYoloDetect(pluginName, paramPath, binPath, yamlPath, img.path, function (err, detections) {
            if (err) {
                showUploadToast("检测失败: " + err, "warn");
                finishAutoLabel(done, totalLabels);
                return;
            }

            if (detections.length > 0) {
                addDetectionsAsLabels(img, detections, function () {
                    totalLabels += detections.length;
                    done++;
                    updateAlProgress(done, total);
                    processNext();
                });
            } else {
                done++;
                updateAlProgress(done, total);
                processNext();
            }
        });
        }); // removeFile
    }

    processNext();
}

function addDetectionsAsLabels(img, detections, callback) {
    var tempImg = new Image();
    tempImg.onload = function () {
        var iw = tempImg.naturalWidth;
        var ih = tempImg.naturalHeight;
        var idx = 0;

        // 串行添加标注，避免并发写同一个文件导致丢失
        function addNext() {
            if (idx >= detections.length) {
                // 全部添加完，切换预览到当前图片
                showImaAndLabel(img);
                $("#images_list .label-list-item").each(function () {
                    if ($(this).find('.image_item_des').text() === img.name) {
                        $("#images_list .label-list-item").removeClass("active");
                        $(this).addClass("active");
                        this.scrollIntoView({ block: 'nearest' });
                    }
                });
                if (callback) callback();
                return;
            }

            var det = detections[idx];
            var rect = det.rect;
            var tagName = det.tag || ('class_' + det.class_id);
            var cx = (rect[0] + rect[2]) / (2 * iw);
            var cy = (rect[1] + rect[3]) / (2 * ih);
            var bw = (rect[2] - rect[0]) / iw;
            var bh = (rect[3] - rect[1]) / ih;

            if (tags.indexOf(tagName) < 0) tags.push(tagName);

            var nlabel = {
                module: loadModule.name,
                name: tagName,
                image: img.name,
                x: cx, y: cy, w: bw, h: bh
            };

            $.get(baseUrl + "/api/tool/yolo/img/add/label?label=" + encodeURIComponent(JSON.stringify(nlabel)), function () {
                idx++;
                addNext();
            });
        }
        addNext();
    };
    tempImg.src = baseUrl + "/api/file/getpicture?path=" + img.path + "&t=" + Date.now();
}

function updateAlProgress(done, total) {
    var pct = total > 0 ? Math.round(done / total * 100) : 0;
    $("#al_bar_fill").css('width', pct + '%');
    $("#al_progress_text").text(done + ' / ' + total);
}

function stopAutoLabel() {
    alCancelled = true;
}

function finishAutoLabel(done, totalLabels) {
    $("#al_start").show();
    $("#al_stop").hide();
    $(".auto-label-panel input, .auto-label-panel input[type=radio]").prop('disabled', false);
    if (done > 0) {
        showUploadToast("自动标注完成: " + done + " 张图片, " + totalLabels + " 个标注", "ok");
        var currentImgName = showimg ? showimg.name : null;
        loadFullModule_keepState(function () {
            // 恢复到之前查看的图片
            if (currentImgName) {
                var found = false;
                $("#images_list .label-list-item").each(function () {
                    if ($(this).find('.image_item_des').text() === currentImgName) {
                        $(this).click();
                        found = true;
                        return false;
                    }
                });
                if (!found) {
                    $("#images_list .label-list-item:first").click();
                }
            }
        });
        getalltags();
    }
}

// ===== 标签管理 =====
function openTagManager() {
    if (!loadModule) return;
    // 先刷新 tags
    $.get(baseUrl + "/api/tool/yolo/tags?name=" + loadModule.name, function (res) {
        if (res.code == 1) tags = res.data || [];
        renderTagManager();
        $("#tag_manager_panel").show();
    });
}

function renderTagManager() {
    var list = $("#tag_manager_list");
    list.empty();
    tags.forEach(function (tag, index) {
        var li = $('<li></li>');
        var color = $('<span class="tag-mgr-color"></span>').css('background', getTagColor(index));
        var name = $('<span class="tag-mgr-name"></span>').text(tag);
        var btns = $('<span class="tag-mgr-item-btns"></span>');
        var renameBtn = $('<i class="bi bi-pencil tag-mgr-item-btn" title="重命名"></i>');
        var delBtn = $('<i class="bi bi-trash3 tag-mgr-item-btn del" title="删除"></i>');

        renameBtn.click(function (ev) {
            ev.stopPropagation();
            var newName = prompt("重命名标签 '" + tag + "'", tag);
            if (newName && newName.trim() && newName.trim() !== tag) {
                renameTag(index, newName.trim());
            }
        });

        delBtn.click(function (ev) {
            ev.stopPropagation();
            if (!confirm("删除标签 '" + tag + "'？引用此标签的标注也将被删除。")) return;
            deleteTag(index);
        });

        btns.append(renameBtn).append(delBtn);
        li.append(color).append(name).append(btns);
        list.append(li);
    });
    $("#tag_mgr_count").text(tags.length + " 个标签");
}

function renameTag(tagIndex, newName) {
    if (!loadModule) return;
    // 需要后端支持，这里先用前端逻辑：
    // 1. 修改 tags 数组
    // 2. 重写 tag.txt
    var oldTags = tags.slice();
    oldTags[tagIndex] = newName;
    var content = "nc: " + oldTags.length + "\r\nnames: " + JSON.stringify(oldTags);
    var tagPath = uploadDir + loadModule.name + "/tag.txt";
    $.post(baseUrl + "/api/file/save", { path: tagPath, content: content }, function () {
        tags = oldTags;
        renderTagManager();
        if (showimg) geimageLables(showimg);
        showUploadToast("已重命名为 '" + newName + "'", "ok");
    });
}

function deleteTag(tagIndex) {
    if (!loadModule) return;
    $.get(baseUrl + "/api/tool/yolo/del/tag?name=" + loadModule.name + "&index=" + tagIndex, function (res) {
        if (res.code == 1) {
            // 刷新 tags
            $.get(baseUrl + "/api/tool/yolo/tags?name=" + loadModule.name, function (r) {
                if (r.code == 1) tags = r.data || [];
                renderTagManager();
                if (showimg) geimageLables(showimg);
                reloadCurrentModule();
                showUploadToast("已删除标签及相关标注", "ok");
            });
        }
    });
}

// ===== 自动截图 =====
var acTimer = null;
var acDone = 0;
var acTotal = 0;
var acStartTime = 0;

function startAutoCapture() {
    if (!loadModule) return;
    var interval = parseInt($("#ac_interval").val()) || 3;
    var count = parseInt($("#ac_count").val()) || 10;
    if (interval < 1) interval = 1;
    if (count < 1) count = 1;

    acDone = 0;
    acTotal = count;
    acStartTime = Date.now();
    $("#ac_start").hide();
    $("#ac_stop").show();
    $("#ac_progress_wrap").show();
    $("#ac_interval, #ac_count").prop('disabled', true);
    updateAcProgress();

    doOneCapture();

    function doOneCapture() {
        if (acDone >= acTotal || !acTimer && acDone > 0) return; // stopped

        var filename = Date.now() + ".jpeg";
        var path = uploadDir + loadModule.name + "/images/" + filename;
        $.get(baseUrl + "/api/tool/yolo/capture?path=" + path, function () {
            acDone++;
            updateAcProgress();

            // 刷新列表并预览最新图片
            loadFullModule_keepState(function () {
                // 选中第一张（最新的）
                $("#images_list .label-list-item:first").click();
            });

            if (acDone >= acTotal) {
                stopAutoCapture();
                var totalTime = ((Date.now() - acStartTime) / 1000).toFixed(1);
                showUploadToast("自动截图完成，共 " + acTotal + " 张，耗时 " + totalTime + "s", "ok");
            } else {
                acTimer = setTimeout(doOneCapture, interval * 1000);
            }
        }).fail(function () {
            stopAutoCapture();
            showUploadToast("截图失败", "warn");
        });
    }
}

function stopAutoCapture() {
    if (acTimer) { clearTimeout(acTimer); acTimer = null; }
    $("#ac_start").show();
    $("#ac_stop").hide();
    $("#ac_interval, #ac_count").prop('disabled', false);
}

function formatDuration(sec) {
    if (sec < 60) return '~' + sec + 's';
    var m = Math.floor(sec / 60), s = sec % 60;
    return '~' + m + 'm' + (s > 0 ? s + 's' : '');
}

function updateAcEstimate() {
    var interval = parseInt($("#ac_interval").val()) || 3;
    var count = parseInt($("#ac_count").val()) || 10;
    var totalSec = interval * (count - 1);
    $("#ac_bar_fill").css('width', '0%');
    $("#ac_progress_text").text('0 / ' + count + ' (' + formatDuration(totalSec) + ')');
}

function updateAcProgress() {
    var pct = acTotal > 0 ? Math.round(acDone / acTotal * 100) : 0;
    $("#ac_bar_fill").css('width', pct + '%');
    var elapsed = ((Date.now() - acStartTime) / 1000).toFixed(1);
    $("#ac_progress_text").text(acDone + ' / ' + acTotal + ' (' + elapsed + 's)');
}

// 刷新模块但不重置当前状态
function loadFullModule_keepState(callback) {
    if (!loadModule) return;
    $.get(baseUrl + "/api/file/dir?path=~/label/" + loadModule.name + "/", function (res) {
        if (res.data) {
            var oldName = loadModule.name;
            loadModule = res.data;
            loadModule.name = oldName;
            loadLabelModule_fromDir(res.data);
            if (callback) callback();
        }
    });
}

// ===== 标注集菜单项 =====
function buildModuleMenuItem(e) {
    var li = $('<li class="dropdown-item label-module-item"></li>');
    var nameSpan = $('<span class="label-module-name"></span>').text(e.name);
    var btns = $('<span class="label-module-btns"></span>');
    var renameBtn = $('<i class="bi bi-pencil label-module-btn-icon" title="重命名"></i>');
    var delBtn = $('<i class="bi bi-trash3 label-module-btn-icon del" title="删除"></i>');

    renameBtn.click(function (ev) {
        ev.stopPropagation();
        var newName = prompt("重命名标注集", e.name);
        if (newName && newName.trim() && newName.trim() !== e.name) {
            $.get(baseUrl + "/api/file/rename?path=" + e.path + "&name=" + newName.trim(), function () {
                getLMoudles();
                if (loadModule && loadModule.name === e.name) {
                    loadModule.name = newName.trim();
                    $("#clabelmodule_name").text(newName.trim());
                }
            });
        }
    });

    delBtn.click(function (ev) {
        ev.stopPropagation();
        if (confirm("确定删除标注集 '" + e.name + "'？")) {
            removeFile(e.path, function () { getLMoudles(); });
        }
    });

    btns.append(renameBtn).append(delBtn);
    li.append(nameSpan).append(btns);
    li.click(function () { loadFullModule(e.name); });
    return li;
}

// ===== 文件操作 =====
function removeFile(path, callback) {
    $.get(baseUrl + "/api/file/remove?path=" + path, function () {
        if (callback) callback();
    });
}

// ===== 截图 =====
function captureToLabel() {
    if (!loadModule) return;
    $("#imagelist_loading").show();
    var filename = Date.now() + ".jpeg";
    var path = uploadDir + loadModule.name + "/images/" + filename;
    $.get(baseUrl + "/api/tool/yolo/capture?path=" + path, function (res) {
        reloadCurrentModule();
    });
}

// ===== 创建标注集 =====
function createLabelModule() {
    $('#input_model_name').val('');
    $('#create_labels_dialog').modal('show');
    $('#btn_create_model_mksure').off('click').on('click', function () {
        var name = $('#input_model_name').val().trim();
        if (!name) return;
        $('#create_labels_dialog').modal('hide');
        $.get(baseUrl + "/api/file/create", { path: uploadDir, name: name, type: "floder" }, function () {
            $.get(baseUrl + "/api/file/create", { path: uploadDir + name, name: "images", type: "floder" }, function () {
                $.get(baseUrl + "/api/file/create", { path: uploadDir + name, name: "labels", type: "floder" }, function () {
                    getLMoudles_then(function () {
                        loadFullModule(name);
                    });
                });
            });
        });
    });
}

// getLMoudles 带回调版本，列表加载完后执行 callback
function getLMoudles_then(callback) {
    $("#imagelist_loading").show();
    $("#label_menu").empty();

    $.get(baseUrl + "/api/file/dir?path=~/label/", function (res) {
        $("#imagelist_loading").hide();
        if (res.data && res.data.childs) {
            var dirs = [];
            res.data.childs.forEach(function (e) { if (!e.isFile) dirs.push(e); });
            dirs.sort(function (a, b) { return b.lastModified - a.lastModified; });

            $("#label_menu").empty();
            dirs.forEach(function (e) {
                var li = buildModuleMenuItem(e);
                $("#label_menu").append(li);
            });
        }
        if (callback) callback();
    });
}

// ===== 图片过滤 =====
function applyImageFilter() {
    var filter = $(".label-filter-item.active").data("filter") || "all";
    $("#images_list .label-list-item").each(function () {
        var hasLabel = $(this).hasClass("has-label");
        if (filter === "all") {
            $(this).show();
        } else if (filter === "labeled") {
            $(this).toggle(hasLabel);
        } else {
            $(this).toggle(!hasLabel);
        }
    });
}

function updateFilterCounts() {
    var all = $("#images_list .label-list-item").length;
    var labeled = $("#images_list .label-list-item.has-label").length;
    $("#filter_count_all").text(all);
    $("#filter_count_labeled").text(labeled);
    $("#filter_count_unlabeled").text(all - labeled);
}

// ===== 上一张/下一张/定位 =====
function switchImage(delta) {
    var items = $("#images_list .label-list-item:visible");
    if (items.length === 0) return;
    var activeEl = $("#images_list .label-list-item.active")[0];
    var currentIdx = -1;
    items.each(function (i) { if (this === activeEl) currentIdx = i; });
    var newIdx = currentIdx + delta;
    if (newIdx < 0) newIdx = items.length - 1;
    if (newIdx >= items.length) newIdx = 0;
    items.eq(newIdx).click();
    locateCurrentImage();
}

function locateCurrentImage() {
    var active = $("#images_list .label-list-item.active");
    if (active.length) {
        active[0].scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
}

// ===== 空状态控制 =====
function showEmptyState() {
    $("#viewer_empty").show();
    $(image).hide();
    fetchDeviceStorage();
}

function hideEmptyState() {
    $("#viewer_empty").hide();
    $(image).show();
}

// ===== 格式化字节 =====
function formatBytes(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
    if (bytes < 1073741824) return (bytes / 1048576).toFixed(1) + ' MB';
    return (bytes / 1073741824).toFixed(2) + ' GB';
}

// ===== 文件夹上传（并发控制 + 进度 + 存储检查） =====
var UPLOAD_CONCURRENCY = 4;

function triggerFolderUpload() {
    if (!loadModule) return;
    var input = document.getElementById('folderupload');
    $(input).off('change').on('change', function () {
        var files = input.files;
        if (!files || files.length === 0) return;

        var fileList = Array.prototype.slice.call(files);
        input.value = '';

        var imgFiles = [];
        var totalSize = 0;
        for (var i = 0; i < fileList.length; i++) {
            if (/\.(jpe?g|png|bmp|webp)$/i.test(fileList[i].name)) {
                imgFiles.push(fileList[i]);
                totalSize += fileList[i].size;
            }
        }

        if (imgFiles.length === 0) { alert("所选文件夹中没有图片文件"); return; }

        checkStorageAndUpload(imgFiles, totalSize);
    });
    input.click();
}


function checkStorageAndUpload(imgFiles, totalSize) {
    $.get(baseUrl + "/api/status", function (res) {
        if (res && res.data && res.data.storage_free) {
            var free = res.data.storage_free;
            if (totalSize > free * 0.9) {
                var ok = confirm(
                    "存储空间可能不足！\n\n" +
                    "待上传: " + formatBytes(totalSize) + " (" + imgFiles.length + " 张图片)\n" +
                    "可用空间: " + formatBytes(free) + "\n\n" +
                    "是否继续上传？"
                );
                if (!ok) { hideUploadProgress(); return; }
            }
        }
        startBatchUpload(imgFiles);
    }).fail(function () {
        startBatchUpload(imgFiles);
    });
}

function startBatchUpload(imgFiles) {
    var total = imgFiles.length;
    var completed = 0;
    var failed = 0;
    var idx = 0;
    var running = 0;
    uploadCancelled = false;

    showUploadProgress(0, total);

    function uploadNext() {
        while (running < UPLOAD_CONCURRENCY && idx < total && !uploadCancelled) {
            (function (file) {
                running++;
                var formData = new FormData();
                formData.append("data", file);
                var targetPath = uploadDir + loadModule.name + "/images/" + file.name;

                $.ajax({
                    url: baseUrl + '/api/file/upload?path=' + targetPath,
                    type: 'POST',
                    data: formData,
                    processData: false,
                    contentType: false,
                }).done(function () {
                    completed++;
                }).fail(function () {
                    completed++;
                    failed++;
                }).always(function () {
                    running--;
                    if (uploadCancelled) return;
                    showUploadProgress(completed, total);
                    if (completed >= total) {
                        hideUploadProgress();
                        var msg = "上传完成：" + (total - failed) + " 张成功";
                        if (failed > 0) msg += "，" + failed + " 张失败";
                        showUploadToast(msg, failed > 0 ? 'warn' : 'ok');
                        reloadCurrentModule();
                    } else {
                        uploadNext();
                    }
                });
            })(imgFiles[idx]);
            idx++;
        }
    }

    uploadNext();
}

var uploadCancelled = false;

function showUploadProgress(done, total) {
    var overlay = document.getElementById('upload_overlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'upload_overlay';
        overlay.className = 'upload-overlay';
        document.body.appendChild(overlay);
    }
    // 首次或从分析状态切换过来，重建内容
    if (!document.getElementById('upload_bar_fill')) {
        overlay.innerHTML =
            '<div class="upload-overlay-card">' +
                '<div class="upload-overlay-title">上传中...</div>' +
                '<div class="upload-overlay-info"><span id="upload_done">0</span> / <span id="upload_total">0</span></div>' +
                '<div class="upload-overlay-bar"><div class="upload-overlay-bar-fill" id="upload_bar_fill"></div></div>' +
                '<div class="upload-overlay-pct" id="upload_pct">0%</div>' +
                '<button class="upload-overlay-cancel" id="upload_cancel_btn">取消上传</button>' +
            '</div>';
        document.getElementById('upload_cancel_btn').addEventListener('click', function () {
            uploadCancelled = true;
            var doneNow = document.getElementById('upload_done').textContent;
            hideUploadProgress();
            showUploadToast('上传已取消，已完成 ' + doneNow + ' 张', 'warn');
            reloadCurrentModule();
        });
    }
    var pct = total > 0 ? Math.round(done / total * 100) : 0;
    document.getElementById('upload_done').textContent = done;
    document.getElementById('upload_total').textContent = total;
    document.getElementById('upload_bar_fill').style.width = pct + '%';
    document.getElementById('upload_pct').textContent = pct + '%';
    overlay.style.display = 'flex';
}

function hideUploadProgress() {
    var overlay = document.getElementById('upload_overlay');
    if (overlay) overlay.style.display = 'none';
}

function showUploadToast(msg, type) {
    var toast = document.createElement('div');
    toast.className = 'label-toast ' + (type === 'ok' ? 'toast-ok' : 'toast-warn');
    toast.textContent = msg;
    document.body.appendChild(toast);
    setTimeout(function () { toast.classList.add('show'); }, 10);
    setTimeout(function () {
        toast.classList.remove('show');
        setTimeout(function () { toast.remove(); }, 300);
    }, 3000);
}

// ===== 设备存储信息 =====
function fetchDeviceStorage() {
    $.get(baseUrl + "/api/status", function (res) {
        if (res && res.data) {
            var d = res.data;
            var parts = [];
            if (d.model) parts.push(d.model);
            if (d.storage_free != null) parts.push("可用 " + formatBytes(d.storage_free));
            if (d.storage_total != null) parts.push("共 " + formatBytes(d.storage_total));
            if (parts.length > 0) {
                $("#device_storage_info").text(parts.join("  ·  "));
            }
        }
    }).fail(function () {});
}

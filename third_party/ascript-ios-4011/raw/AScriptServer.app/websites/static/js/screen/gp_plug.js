// gp_plug.js (v6.5 - 最终优化版：使用自定义弹窗提示下载)

var gpframe;
var fix_ing = false;
var default_open = "Crop";
let first_load = true;

$(document).ready(function () {
    var gp_plug = getQueryParameter("plug", window.location.href);
    if (gp_plug) {
        default_open = gp_plug
    }
    get_gpplug_list();
});


// [核心修正] 显示自定义下载提示弹窗
function showDownloadPrompt(downloadBtn) {
    // 移除可能存在的旧弹窗
    $('.custom-modal-overlay').remove();

    // 创建弹窗HTML
    const modalHtml = `
        <div class="custom-modal-overlay">
            <div class="custom-modal-content">
                <p>此插件需要下载后才能使用。</p>
                <div class="custom-modal-buttons">
                    <button type="button" class="btn btn-secondary btn-cancel">取消</button>
                    <button type="button" class="btn btn-primary btn-download-now">立即下载</button>
                </div>
            </div>
        </div>
    `;

    const $modal = $(modalHtml).appendTo('body');

    // 显示动画
    setTimeout(() => $modal.addClass('show'), 10);

    // 绑定事件
    const closeModal = () => {
        $modal.removeClass('show');
        setTimeout(() => $modal.remove(), 300);
    };

    $modal.find('.btn-cancel, .custom-modal-overlay').on('click', function(e) {
        if ($(e.target).is('.custom-modal-overlay')) {
            closeModal();
        } else if ($(e.target).is('.btn-cancel')) {
             closeModal();
        }
    });

    $modal.find('.btn-download-now').on('click', function() {
        closeModal();
        // 直接调用下载按钮的点击事件，复用所有下载逻辑
        downloadBtn.trigger('click');
    });
}


// [核心修正] 在创建未下载条目的函数中，绑定弹窗事件
function create_undownloaded_plugin_item(item) {
    const onlinePluginIdentifier = item.name + ":" + item.version;
    const li = $('<li class="cloud-plugin-item plug-list-item"></li>').attr("nv", onlinePluginIdentifier);

    const line1 = $('<div class="row"></div>');
    const pluginName = item.name.split(':')[0];
    const className = item.version;
    $('<span class="col-auto mr-auto"></span>').text(pluginName).appendTo(line1);
    $('<span class="col-auto gp_item_title"></span>').text(className).appendTo(line1);

    const line2 = $('<div class="line-2"></div>');
    const description = item.gp && item.gp[0] ? item.gp[0].des : '无简介';
    $('<span class="plugin-description"></span>').text(description).appendTo(line2);

    const actions = $('<span class="plugin-actions"></span>');
    const detailLink = $('<a class="action-link">详情</a>').on('click', e => { e.stopPropagation(); window.open(`https://www.ascript.cn`, "_blank"); });
    actions.append(detailLink);

    const downloadLink = $('<a class="action-link">下载</a>').on('click', function (e) {
        e.stopPropagation();
        handle_plugin_download($(this));
    });
    actions.append(downloadLink);

    line2.append(actions);
    li.append(line1, line2);

    // 绑定主点击事件，用于弹出提示框
    li.on('click', function(e) {
        e.stopPropagation();
        // 找到下载按钮并传递给弹窗函数
        const $downloadBtn = $(this).find('.action-link:contains("下载")');
        showDownloadPrompt($downloadBtn);
    });

    return li;
}


// 处理删除后的原地替换
function handle_plugin_delete(button) {
    const li = button.closest('li.cloud-plugin-item');
    const nv = li.attr('nv');
    const pluginName = li.find('.row .mr-auto').text();

    if (!confirm(`确定要删除插件 ${pluginName} 吗？`)) {
        return;
    }

    $.ajax({
        url: `${baseUrl}/api/gp/plug/remove`,
        type: 'post',
        data: { name: nv },
        success: function(res) {
            if (res.code == 1) {
                $.ajax({
                    url: "http://py.airscript.cn/api/web/plug/list?limit=10000&gp=1",
                    type: 'get',
                    success: function(onlineRes) {
                        if (onlineRes.code == 1) {
                            const onlinePluginData = onlineRes.data.find(p => (p.name + ":" + p.version) === nv);
                            if (onlinePluginData) {
                                const newLi = create_undownloaded_plugin_item(onlinePluginData);
                                li.replaceWith(newLi);
                            } else {
                                li.remove();
                            }
                        }
                    },
                    error: function() {
                        li.remove();
                    }
                });
            } else {
                alert(res.msg);
            }
        },
        error: function(err) {
            alert(JSON.stringify(err));
        }
    });
}

// 下载功能的处理函数
function handle_plugin_download(button) {
    const li = button.closest('li.cloud-plugin-item');
    const nv = li.attr('nv');

    button.text("下载中...").css({ 'pointer-events': 'none', 'text-decoration': 'none', 'color': 'grey' });

    $.ajax({
        url: `${baseUrl}/api/gp/plug`,
        type: 'post',
        data: { name: nv },
        success: function (res) {
            if (res.code == 1) {
                $.ajax({
                    url: `${baseUrl}/api/gp/plug/line/list`,
                    type: 'get',
                    data: {},
                    success: function (listRes) {
                        if (listRes.code == 1) {
                            const newPluginData = listRes.data.find(p => p.nv === nv);
                            if (newPluginData) {
                                const newLi = create_loaded_plugin_item(newPluginData);
                                li.replaceWith(newLi);
                                newLi.trigger('click');
                            } else {
                                alert('插件数据刷新失败，请手动刷新列表。');
                                button.text("下载").css({ 'pointer-events': 'auto', 'color': 'var(--primary)' });
                            }
                        }
                    },
                    error: function() {
                        alert('获取插件列表失败，请手动刷新。');
                        button.text("下载").css({ 'pointer-events': 'auto', 'color': 'var(--primary)' });
                    }
                });
            } else {
                alert(res.msg);
                button.text("下载").css({ 'pointer-events': 'auto', 'color': 'var(--primary)' });
            }
        },
        error: function (err) {
            alert(JSON.stringify(err));
            button.text("下载").css({ 'pointer-events': 'auto', 'color': 'var(--primary)' });
        }
    });
}

// 创建“已加载”状态的条目
function create_loaded_plugin_item(itemData) {
    const li = $('<li class="cloud-plugin-item plug-list-item clickable plug-list-item-line"></li>').attr("nv", itemData.nv);

    const line1 = $('<div class="row"></div>');
    const pluginName = itemData.name.split(':')[0];
    const className = itemData.class_name || '';
    $('<span class="col-auto mr-auto"></span>').text(pluginName).appendTo(line1);
    $('<span class="col-auto gp_item_title"></span>').text(className).appendTo(line1);

    const line2 = $('<div class="line-2"></div>');
    const description = itemData.des || '无简介';
    $('<span class="plugin-description"></span>').text(description).appendTo(line2);

    const actions = $('<span class="plugin-actions"></span>');
    const detailLink = $(`<a class="action-link">详情</a>`).on('click', e => { e.stopPropagation(); window.open(`https://www.ascript.cn`, "_blank"); });
    actions.append(detailLink);

    const deleteLink = $('<a class="action-link text-danger">删除</a>').on('click', function(e) {
        e.stopPropagation();
        handle_plugin_delete($(this));
    });
    actions.append(deleteLink);

    line2.append(actions);
    li.append(line1, line2);

    li.on('click', function () {
        $(".coder-board-body-item-fix").removeClass("coder-board-body-item-fix");
        $(".plug-list-item-active").removeClass("plug-list-item-active");
        $(this).addClass("plug-list-item-active");
        if (fix_ing) { fix_ing = false; gpapi.strack.run(on_strack_run_result); }
        open_gpui(itemData);
    });

    return li;
}

function delect_gpline_module(m_name, callback) {
    $.ajax({
        url: `${baseUrl}/api/gp/plug/remove`,
        type: 'post',
        data: { name: m_name },
        async: true,
        success: function (res) {
            if (res.code == 1) { if (callback) callback(true); } 
            else { alert(res.msg); if (callback) callback(false); }
        },
        error: function (err) { alert(JSON.stringify(err)); if (callback) callback(false); }
    })
}

function create_plug_item(item, parent) {
    var type_class = "";
    if (item.type.includes("调试")) {
        type_class = "plug-list-item-module";
    }

    var gp_item = $(`<li class="row col-12 plug-list-item ${type_class}" i="${item.id}" nv="${item.nv}" ><span class="col-auto mr-auto"> ${item.name}</span><span  class="col-auto gp_item_title">${item.class_name}</span></li>`);
    gp_item.appendTo(parent);
    gp_item.click(function () {
        $(".coder-board-body-item-fix").removeClass("coder-board-body-item-fix");
        $(".plug-list-item-active").removeClass("plug-list-item-active");
        $(this).addClass("plug-list-item-active");
        if (fix_ing) {
            fix_ing = false;
            gpapi.strack.run(on_strack_run_result);
        }
        open_gpui(item);
    });

    if (item.class_name === default_open) {
        open_gpui(item);
        gp_item.addClass("plug-list-item-active");
        default_open = null;
    }
}

$.contextMenu({ selector: ".plug-list-item-module", items: { rename: { name: "删除", callback: function (key, opt) { opt.$trigger.remove(); delect_gptest_module(opt.$trigger.attr("i")); } } } });
$.contextMenu({ selector: ".plug-list-item-line", items: { rename: { name: "删除", callback: function (key, opt) { 
    handle_plugin_delete(opt.$trigger);
}} } });
$.contextMenu({ selector: "#img_preview", events: { show: function() { contextMenuOpen = true; $('#mouse_hud').hide(); }, hide: function() { contextMenuOpen = false; } }, items: { copy_xy: { name: "复制坐标", callback: function (key, opt) { is_mouse_downed = false; api_sys_copy(`${right_click_xyc.x},${right_click_xyc.y}`); }}, copy_color: { name: "复制颜色", callback: function (key, opt) { is_mouse_downed = false; api_sys_copy(`#${right_click_xyc.c}`); }}, copy_xycolor: { name: "复制坐标与颜色", callback: function (key, opt) { is_mouse_downed = false; api_sys_copy(`${right_click_xyc.x},${right_click_xyc.y},#${right_click_xyc.c}`); }}, download: { name: "下载源图", callback: function (key, opt) { is_mouse_downed = false; window.open(source_path); }} } });

function get_gpplug_list() {
    $("#plug-list-con-header-loading").show();

    const plugGroupContainer = $("#group_plug");
    plugGroupContainer.empty().off("click");

    plugGroupContainer.on("click", ".plug_group_header", function() {
        const header = $(this);
        header.next('.plug_group_item_list').slideToggle(200);
        header.find('.bi-chevron-down, .bi-chevron-up').toggleClass('bi-chevron-down bi-chevron-up');
    });

    $.ajax({
        url: `${baseUrl}/api/gp/plug/list`,
        type: 'get',
        data: {},
        success: function (localRes) {
            if(localRes.code != 1){ alert(localRes.msg); $("#plug-list-con-header-loading").hide(); return; }

            const localPlugins = localRes.data;
            console.log("[gp_plug] localPlugins nv values:", localPlugins.map(p => p.nv).filter(v => v));
            const localPluginIdentifiers = new Set(localPlugins.map(p => p.nv));
            
            let groupedByType = localPlugins.reduce((acc, item) => {
                if (!acc[item.type]) acc[item.type] = [];
                acc[item.type].push(item);
                return acc;
            }, {});

            const localTypes = Object.keys(groupedByType);
            for (const type of localTypes) {
                if (type.includes("云端")) continue; 

                const groupLi = $('<li class="plug_group"></li>');

                let ico = '';
                let arrow_ico = 'bi-chevron-down';
                if (type.includes("调试")) ico = `<i class="bi bi-hammer mr-1"></i>`;
                else if (type.includes("图色")) {
                     ico = `<i class="bi bi-palette mr-1"></i>`;
                     arrow_ico = 'bi-chevron-up';
                }
                else if (type.includes("CV")) ico = `<i class="bi bi-palette2 mr-1"></i>`;
                
                $(`<div class="plug_group_header row col-12 pl-2">${ico}<span class="col-auto mr-auto"> ${type}</span> <i class="bi ${arrow_ico} ml-auto mr-2"></i></div>`)
                    .appendTo(groupLi);
                
                const itemListUl = $('<ul class="plug_group_item_list"></ul>').appendTo(groupLi);
                
                const items = groupedByType[type];
                for (let i = 0; i < items.length; i++) {
                    create_plug_item(items[i], itemListUl);
                }
                
                if(arrow_ico === 'bi-chevron-down'){
                    itemListUl.hide();
                }

                groupLi.appendTo(plugGroupContainer);
            }

            $("#plug-list-con-header-loading").hide();
        },
        error: function (err) { alert(JSON.stringify(err)); $("#plug-list-con-header-loading").hide(); }
    });
}

// ... 后续所有函数保持不变 ...
function open_gpui(item) {
    gpframe = document.getElementById("gpiframe")
    gpframe.contentWindow.gp = item
    if ($("#gpiframe").attr("gid") == item.id) {
        if(gpframe.contentWindow.on_reload){
            gpframe.contentWindow.on_reload(item, gpapi)
        }
        return
    }
    $("#gpiframe").attr("gid", item.id)
    gpframe.onload = function () {
        if (gpframe && gpframe.contentWindow) {
            if(gpframe.contentWindow.on_load)
                gpframe.contentWindow.on_load(item, gpapi);
            if (item.data && gpframe.contentWindow.on_reload) {
                gpframe.contentWindow.on_reload(item);
            }
            // 如果已有选区，主动通知 iframe
            if (gpframe.contentWindow.on_rect) {
                var rect = api_get_rect();
                if (rect && rect.length >= 4) {
                    gpframe.contentWindow.on_rect(rect);
                }
            }
        }
    }
    var main_path = item.ui_path
    if (!main_path.startsWith('/')) main_path = '/' + main_path;
    if (!main_path.endsWith('/')) main_path = main_path + '/';
    var url = `${baseUrl}${main_path}index.html`;
    $("#gpiframe").attr("src", url);
}

function gp_rect_change() {
    gpframe = document.getElementById("gpiframe")
    if (gpframe && gpframe.contentWindow.on_rect) {
        var rect = api_get_rect()
        gpframe.contentWindow.on_rect(rect)
    }
}

function fill_excute_res(data, gp) {
    gp_path = data.image
    // gp exists means this is a GP processing result, don't create tab
    // no gp means this is a source image load, create tab
    showImg(data.image + "&t=" + Date.now(), !!gp)
    gpframe = document.getElementById("gpiframe")
    if (gpframe && gpframe.contentWindow.on_data && gp) {
        gpframe.contentWindow.on_data(data)
    }
}

function on_strack_run_result(res, gp) {
    if (res.code == 1) {
        fill_excute_res(res.data, gp)
    } else {
        $("#gp_run_e_code").val(res.data)
        $("#gp_run_e_msg").val(res.msg)
        $('#model_gp_error').modal('show')
        if (gpapi.strack.daos.length > 0) {
            gpapi.strack.delete(gpapi.strack.daos[gpapi.strack.daos.length - 1].nid)
        }
    }
}

function fill_gp_job(gp_job) {
    var dom_item = $("#coder-board-body-item")
    $("#coder-board-body-list").empty()
    gpapi.strack.daos.forEach((job, index) => {
        var new_item = dom_item.clone()
        var fixgp = undefined;
        if (gpframe && gpframe.contentWindow) {
            fixgp = gpframe.contentWindow.gp;
        }
        if (fixgp && job["nid"] && fixgp["nid"] == job["nid"]) {
            new_item.addClass("coder-board-body-item-fix")
        }
        new_item.attr("id", job.id)
        new_item.find(".item-name").text(job.name)
        new_item.find(".item-code").html(`<code>${job.class_name}(${get_gp_param(job)})</code>`)
        var delbtn = new_item.find("#coder-board-body-item_delect")
        var fixbtn = new_item.find("#coder-board-body-item_fix")
        delbtn.attr("nid", job.nid)
        delbtn.click(function () {
            new_item.remove()
            gpapi.strack.daos = gpapi.strack.daos.filter(obj => String(obj.nid) !== $(this).attr("nid"));
            gpapi.strack.run(on_strack_run_result)
            if ($("#gpiframe").attr("gid") == job.id && gpframe.contentWindow.gp["nid"] == job.nid) {
                gpframe.contentWindow.gp["nid"] = undefined
                gpframe.contentWindow.gp["data"] = undefined
                gpframe.contentWindow.on_reload(job)
            }
        })
        fixbtn.click(function (e) {
            gpapi.strack.run(on_strack_run_result, index - 1)
            fix_ing = true
            open_gpui(job)
            new_item.addClass("coder-board-body-item-fix")
            new_item.siblings().removeClass("coder-board-body-item-fix")
            $(".coder-board-body-item-active").removeClass('coder-board-body-item-active');
            e.stopPropagation();
        })
        new_item.click(function () {
            gpapi.strack.run(on_strack_run_result, index)
            $(this).siblings().removeClass('coder-board-body-item-active');
            $(this).addClass('coder-board-body-item-active');
        })
        if (index == gp_job.length - 1) {
            new_item.addClass('coder-board-body-item-active');
        }
        new_item.appendTo("#coder-board-body-list")
    });
}

function get_gp_param(job) {
    var value = job.data.params;
    return value ? value : "";
}

function get_gp_param_value(v) {
    if (typeof v === 'string') {
        if (v.startsWith("$")) return v.substring(1);
        return `"${v}"`;
    } else {
        return v.toString();
    }
}

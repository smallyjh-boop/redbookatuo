
// const webhost = "ws://192.168.31.58:10102/log";
// const host = 'http://' + window.location.host;
// const webhost = 'ws://' + location.hostname + ":9097?debug=true";
var model_show_img = document.getElementById('model_imgshower_img')

var modelObj = null;

$(document).ready(function () {
    model_show_img.onload = function () {
        $("#model_imgshowerimage_loading").hide();
    }
})

function initeditor(module) {
    // init_module_list(module);
    init_module_pip();
    board_change();
    bind_execboard_move();
    init_bottombar();
    file_menu();
    registerMenu();
    registerKeyCode();
    init_module_list(module)
    model_search_logic()
    init_filelist_menu()


}


function init_filelist_menu() {
    $("#drag_editor_with_filelist_menu").css("right",  $("#editor_drag_con").width() + "px");
}

function _showOutput(){
    var dom_exec = $("#exec_board");
    var dom_editor = $("#container");
    dom_editor.css("height", dom_editor.attr("lasth") || "75%");
    dom_exec.css("height", dom_exec.attr("lasth") || "25%");
    dom_exec.show();
    $("#drag_editor_y").show();
    $("#btn_toggle_output").hide();
    my_editor.layout();
}

function _hideOutput(){
    var dom_exec = $("#exec_board");
    var dom_editor = $("#container");
    dom_editor.attr("lasth", dom_editor.height());
    dom_exec.attr("lasth", dom_exec.height());
    dom_editor.css("height", "100%");
    dom_exec.hide();
    $("#drag_editor_y").hide();
    $("#btn_toggle_output").show();
    my_editor.layout();
}

function init_bottombar(){
    $("#btn_toggle_output").click(function(){ _showOutput(); });

    $("#exec_board_clearlog").click(function(e){
        $("#logcontains").empty();
    });

    $("#exec_board_closelog").click(function(e){
        _hideOutput();
    });

    $("#ws_reconnect_btn").click(function(e){
        _wsReconnect();
    });


    initLogFilter();
}

function bind_execboard_move() {
    var src_posi_Y = 0,src_posi_X = 0, dest_posi_Y = 0, move_Y = 0,is_mouse_x_down = false, is_mouse_down = false, destHeight = 0, consleHeight;
    $("#drag_editor_y")
        .mousedown(function (e) {
            src_posi_Y = e.pageY;
            is_mouse_down = true;
        });

    $("#drag_editor_x")
        .mousedown(function (e) {
            src_posi_X = e.pageX;
            is_mouse_x_down = true;
            // alert("?")
            // addLog("按下"+src_posi_Y);
        });

        

    $(document).bind("click mouseup", function (e) {
        if (is_mouse_down || is_mouse_x_down) {
            if (is_mouse_down) {
                localStorage.setItem("editor_split_y_editor", $("#container").height());
                localStorage.setItem("editor_split_y_console", $(".exec_board").height());
            }
            if (is_mouse_x_down) {
                localStorage.setItem("editor_split_x", $(".filelist_board").width());
            }
            is_mouse_down = false;
            is_mouse_x_down = false;
            my_editor.layout();
        }
    })
        .mousemove(function (e) {
            if (is_mouse_down) {
                dest_posi_Y = e.pageY;
                move_Y = src_posi_Y - dest_posi_Y;
                src_posi_Y = dest_posi_Y;
                var totalH = $("#container").height() + $(".exec_board").height();
                destHeight = $("#container").height() - move_Y;
                consleHeight = $(".exec_board").height() + move_Y;
                if (destHeight < 60) { destHeight = 60; consleHeight = totalH - 60; }
                if (consleHeight < 36) { consleHeight = 36; destHeight = totalH - 36; }
                $("#container").css("height", destHeight);
                $(".exec_board").css("height", consleHeight);
            }

            if(is_mouse_x_down){
                var newW = e.pageX - 48;
                var maxW = $(window).width() * 0.6;
                if (newW < 80) newW = 80;
                if (newW > maxW) newW = maxW;
                $(".filelist_board").css("width", newW + "px");
            }

        });

    // head 内联脚本已用 !important 防闪烁，这里转为行内样式后移除
    var savedX = localStorage.getItem("editor_split_x");
    var savedYEditor = localStorage.getItem("editor_split_y_editor");
    var savedYConsole = localStorage.getItem("editor_split_y_console");
    if (savedX) $(".filelist_board").css("width", savedX + "px");
    if (savedYEditor && savedYConsole) {
        $("#container").css("height", savedYEditor + "px");
        $(".exec_board").css("height", savedYConsole + "px");
    }
    $("#split-restore").remove();

    // 重置布局
    $("#btn_reset_layout").click(function(){
        localStorage.removeItem("editor_split_x");
        localStorage.removeItem("editor_split_y_editor");
        localStorage.removeItem("editor_split_y_console");
        $(".filelist_board").css("width", "");
        $("#container").css("height", "75%");
        $(".exec_board").css("height", "25%");
        $(".exec_board").show();
        $("#drag_editor_y").show();
        $("#btn_toggle_output").hide();
        my_editor.layout();
    });

}

function init_module_filelist(module) {
    let filelist_dom = $("#module_files");
    filelist_dom.treeview();
    module_filelist_get(module, filelist_dom);
}

function init_module_list(module) {
    // alert(decodeURI(module))
    // alert('?')
    $("#models").hide();
    $.get(`${baseUrl}/api/model/getlist`, function (res) {
        const data = res.data
        data.forEach(e => {
            var item = $("#model_item_n");
            var nm = item.clone(true);
            nm.find(".model_name").text(e.name);
            nm.find(".model_item_time").text(e.lastModified_format);
            nm.find(".model_length").text(e.length_format);
            nm.attr("href", "./editor.html?module=" + e.name);
            nm.find("#model_delect").attr("data_name", e.name);
            nm.find(".model_logo").attr("src",baseUrl+ "/api/file/get?path=" +e.ico);
            nm.attr("data_name", e.name);
            
            if(decodeURI(module)==e.name){
                $(".model_c_logo").attr("src",baseUrl+ "/api/file/get?path=" +e.ico);
            }

            // nm.find("#model_rename").click(function (e) {
            //     let model_name = $(this).attr("data_name");
            //     e.stopPropagation();
            //     inputmodel("'" + model_name + "' 重命名为", "新的名称", "确定", function (e) {
            //         $.get(host + "/api/model/rename ", {
            //             name: model_name,
            //             rename: $("#input_model_name").val()
            //         }, function (data, textStatus) {
            //             if (data.code == 1) {
            //                 loadModels();
            //                 // $('#modal_success').modal('show')
            //             } else {
            //                 // $('#alert').alert();
            //                 alert(data.msg)
            //             }
            //         }
            //         );
            //     });
            // });
            $("#models_con").append(nm);
        });
    })
}

function init_module_pip() {
    // $("#pip_packages").hide();
    // alert('1')

    $.get(`${baseUrl}/api/model/pip`, function (res) {
        const data = res.data.install;

        // alert(data.length)

        $("#pip_package_count").text(data.length)

        data.forEach(e => {
            var item = $("#pip_item");
            var nm = item.clone(true);
            nm.find(".pip_itemname").text(e);
            
            $("#pip_packages").append(nm);
        });
    })
}



let module_filecount = 0;
var _tabCacheUsed = false;
var _defaultInitFile = null;
var _allFileItems = []; // 扁平化文件列表，用于按 path 查找
var _initialLoadDone = false;

function module_filelist_get(module, dom) {
    dom.empty();
    $("#module_loading_spinner").removeClass("hidden");

    $.get(`${baseUrl}/api/model/get?name=${module}`, function (res) {
        const data = res.data
        modelObj = data;
        if (!data.isFile) {
            // $('.module_files_title_namecon_name').text(data.name)
            $("#model_c_name").text(data.name)
            $("#module_name_display").text(data.name)
            $("title").html(data.name + " | AScript");
            // $('.file_title').text(`文件(${data.childs.length})`)
        }
        const lists = data.childs
        module_filecount = 0;
        _defaultInitFile = null;
        _allFileItems = [];
        module_filelist_create(lists, dom);
        // alert(module_filecount)
        $('#module_file_counts').text(module_filecount)
        $("#module_loading_spinner").addClass("hidden");

        if (!_initialLoadDone) {
            _initialLoadDone = true;
            _restoreOrOpenDefault();
        }
    })
}

function module_filelist_create(list, dom) {
    // 按字母排序：文件夹在前，文件在后，各自按名称升序
    list.sort(function(a, b) {
        if (a.isFile !== b.isFile) return a.isFile ? 1 : -1;
        var na = a.name.toLowerCase(), nb = b.name.toLowerCase();
        // 字母开头的排在前面，特殊字符（_、. 等）排后面
        var aLetter = /^[a-z]/.test(na), bLetter = /^[a-z]/.test(nb);
        if (aLetter !== bLetter) return aLetter ? -1 : 1;
        return na < nb ? -1 : na > nb ? 1 : 0;
    });
    list.forEach(item => {
        if (item.isFile) {
            module_filecount++;
            _allFileItems.push(item);
            var ext = item.name.split(".").pop().toLowerCase();

            var li = $('<li class="file"></li>').attr("path", item.path);
            var span = $('<span></span>').addClass('file_' + ext);
            var link = $('<a href="javascript:void(0)"></a>').text(item.name);
            span.append(link);
            li.append(span);

            li.click(function (e) {
                // 选中高亮
                $('.filetree a').removeClass('selected');
                $('.filetree span.folder').removeClass('selected');
                link.addClass('selected');

                // 图片 → 在编辑器区域显示
                if (/png|jpg|jpeg|gif|svg|ico$/i.test(item.name)) {
                    editor_openimage(item);
                    return;
                }
                // GP 文件
                if (/gp$/i.test(item.name)) {
                    window.open(baseUrl + '/screen.html?gp=' + item.path, '_blank');
                    return;
                }
                editor_createmodule(item);
            });

            li.appendTo(dom);
            dom.treeview({ add: li });

            // __init__.py 默认打开由 _restoreOrOpenDefault 统一处理
            if (!_tabCacheUsed && item.path == modelObj.path + "/__init__.py") {
                _defaultInitFile = item;
            }

        } else {
            var li = $("<li></li>").appendTo(dom);
            var folderId = (item.name === "ui") ? 'uifolder' : undefined;
            var folder = $('<span class="folder"></span>')
                .attr("path", item.path)
                .text(item.name);
            if (folderId) folder.attr("id", folderId);
            folder.click(function(e) {
                e.stopPropagation();
                $('.filetree span.folder').removeClass('selected');
                $('.filetree a').removeClass('selected');
                $(this).addClass('selected');
            });
            folder.appendTo(li);

            var childUl = $("<ul></ul>").appendTo(li);
            module_filelist_create(item.childs, childUl);
            dom.treeview({ add: li });
        }
    });
}

// ==================== 标签缓存 ====================

function _getTabCacheKey() {
    return modelObj ? 'editor_tabs_' + modelObj.name : null;
}

function _getActiveTabCacheKey() {
    return modelObj ? 'editor_active_tab_' + modelObj.name : null;
}

var _isRestoringTabs = false;

function saveTabCache() {
    if (_isRestoringTabs) return; // 恢复期间不覆盖缓存
    var key = _getTabCacheKey();
    var activeKey = _getActiveTabCacheKey();
    if (!key) return;
    var paths = [];
    var activePath = '';
    modalsMap.forEach(function(item) {
        paths.push(item.file.path);
    });
    // 找当前激活的 tab（排除模板元素 #filepannel_item）
    $("#con_file_title_board").children(".con_file_title_board_item").each(function() {
        var p = $(this).attr('path');
        if (p) { activePath = p; return false; }
    });
    localStorage.setItem(key, JSON.stringify(paths));
    localStorage.setItem(activeKey, activePath);
}

function _restoreOrOpenDefault() {
    var key = _getTabCacheKey();
    var activeKey = _getActiveTabCacheKey();
    var cached = key ? localStorage.getItem(key) : null;
    var cachedPaths = null;
    var activePath = activeKey ? localStorage.getItem(activeKey) : '';

    if (cached) {
        try { cachedPaths = JSON.parse(cached); } catch(e) {}
    }

    if (cachedPaths && cachedPaths.length > 0) {
        _tabCacheUsed = true;
        _isRestoringTabs = true;
        // 收集要打开的文件
        var toOpen = [];
        cachedPaths.forEach(function(p) {
            for (var i = 0; i < _allFileItems.length; i++) {
                if (_allFileItems[i].path === p) {
                    toOpen.push(_allFileItems[i]);
                    break;
                }
            }
        });
        if (toOpen.length > 0) {
            _openTabsSequentially(toOpen, 0, activePath);
        } else if (_defaultInitFile) {
            editor_createmodule(_defaultInitFile);
        }
    } else if (_defaultInitFile) {
        editor_createmodule(_defaultInitFile);
    }
}

// 顺序打开标签，等上一个加载完再开下一个，避免异步导致内容错乱
function _openTabsSequentially(items, idx, activePath) {
    if (idx >= items.length) {
        _isRestoringTabs = false;
        // 全部加载完，切换到之前激活的 tab
        if (activePath) {
            for (var i = 0; i < modalsMap.length; i++) {
                if (modalsMap[i].file.path === activePath) {
                    editor_createmodule(modalsMap[i].file);
                    break;
                }
            }
        }
        saveTabCache();
        return;
    }

    var item = items[idx];
    var newModel;
    if (modalsMap.length < 1) {
        newModel = my_editor.getModel();
    } else {
        newModel = monaco.editor.createModel("", "python");
    }
    my_editor.setModel(newModel);
    editor_addmodule(item, newModel, function() {
        _openTabsSequentially(items, idx + 1, activePath);
    });
}

// ==================== 内联创建文件/文件夹 ====================

function getSelectedFolderPath() {
    var sel = $('.filetree span.folder.selected');
    if (sel.length > 0) return sel.attr('path');
    return modelObj ? modelObj.path : null;
}

function startInlineCreate(type) {
    // 取消已有的内联输入
    cancelInlineCreate();

    var parentPath = getSelectedFolderPath();
    if (!parentPath) return;

    // 找到要插入的 ul 容器
    var targetUl;
    var selFolder = $('.filetree span.folder.selected');
    if (selFolder.length > 0) {
        // 展开文件夹（仅在收起状态时展开）
        var li = selFolder.closest('li');
        if (li.hasClass('expandable') || li.hasClass('lastExpandable')) {
            // 切换 class: expandable → collapsable
            li.removeClass('expandable lastExpandable')
              .addClass(li.hasClass('last') || li.is(':last-child') ? 'lastCollapsable' : 'collapsable');
            // 切换 hitarea class
            li.find('> div.hitarea').first()
              .removeClass('expandable-hitarea lastExpandable-hitarea')
              .addClass(li.hasClass('lastCollapsable') ? 'lastCollapsable-hitarea' : 'collapsable-hitarea');
            // 显示子列表
            li.find('> ul').show();
        }
        targetUl = li.find('> ul');
        if (targetUl.length === 0) {
            targetUl = $('<ul></ul>').appendTo(li);
        }
    } else {
        targetUl = $('#module_files');
    }

    // 创建内联输入行
    var icon = type === 'file' ? '<i class="bi bi-file-earmark-plus" style="font-size:14px; color:#007acc; margin-right:6px;"></i>'
                                : '<i class="bi bi-folder-plus" style="font-size:14px; color:#dcb67a; margin-right:6px;"></i>';
    var li = $('<li class="inline-create-li"><div class="inline-create">' + icon + '<input type="text" placeholder="' + (type === 'file' ? '文件名 (回车创建)' : '文件夹名 (回车创建)') + '"></div></li>');

    if (type === 'file') {
        targetUl.append(li);
    } else {
        targetUl.prepend(li);
    }

    var input = li.find('input');
    input.focus();

    input.on('keydown', function(e) {
        if (e.key === 'Enter') {
            var name = $(this).val().trim();
            if (!name) { cancelInlineCreate(); return; }
            if (type === 'file' && name.indexOf('.') < 0) name += '.py';
            createnewfile(parentPath, name, type === 'file' ? 'file' : 'floder');
            cancelInlineCreate();
        } else if (e.key === 'Escape') {
            cancelInlineCreate();
        }
    });

    input.on('blur', function() {
        setTimeout(cancelInlineCreate, 150);
    });
}

function cancelInlineCreate() {
    $('.inline-create-li').remove();
}

$(document).ready(function() {
    $(document).on('click', '#btn_inline_newfile', function() {
        startInlineCreate('file');
    });
    $(document).on('click', '#btn_inline_newfolder', function() {
        startInlineCreate('folder');
    });

    // 点击文件面板空白区域取消选中，聚焦回根目录
    $(document).on('click', '#con_moudule_files', function(e) {
        // 只在点击空白区域时触发，点击文件/文件夹/按钮不触发
        if ($(e.target).closest('li, span.folder, a, .module_files_title_board_i, .inline-create').length === 0) {
            $('.filetree span.folder').removeClass('selected');
            $('.filetree a').removeClass('selected');
        }
    });
});

function getUrlParam(variable) {
    var query = window.location.search.substring(1);
    var vars = query.split("&");
    for (var i = 0; i < vars.length; i++) {
        var pair = vars[i].split("=");
        if (pair[0] == variable) { return pair[1]; }
    }
    return (false);
}

function board_change() {
    $("#btn_board_files").click(function (e) {
        $(this).removeClass("file_nav").addClass("file_nav_hover");
        $("#btn_board_modules").removeClass("file_nav_hover").addClass("file_nav");
        $("#con_moudule_files").show();
        $("#models").hide();
    });

    $("#btn_board_modules").click(function (e) {
        $(this).removeClass("file_nav").addClass("file_nav_hover");
        $("#btn_board_files").removeClass("file_nav_hover").addClass("file_nav");
        $("#con_moudule_files").hide();
        $("#models").show();
    });
}

function createnewfile(floder,n,t){
    var urlData= {
        path:floder,
        name:n,
        type:t
    };

    $.post(`${baseUrl}/api/file/create`, urlData, function (res) {
        init_module_filelist(modelObj.name);
    });
}

function download_file(p){
    var win = window.open(`${baseUrl}/api/file/download?path=${encodeURIComponent(p)}`,"load");
}

function delete_fle(p){
    var urlData= {
        path:p
    };

    $.post(`${baseUrl}/api/file/remove`, urlData, function (res) {
        init_module_filelist(modelObj.name);
    });
}

function rename_file(p){
    var el = $('[path="' + p + '"]');
    if (el.length === 0) {
        inputmodel("重命名","文件名称","确定",function(e,v){
            $.post(baseUrl + '/api/file/rename', {path:p, name:v}, function(){ init_module_filelist(modelObj.name); });
        });
        return;
    }

    var isFolder = el.is('span.folder');
    var li, hideTarget, oldName;

    if (isFolder) {
        li = el.closest('li');
        hideTarget = el;  // 隐藏 span.folder
        oldName = el.text();
    } else {
        // el 是 li.file
        li = el;
        hideTarget = el.find('> span');  // 隐藏里面的 span（图标+链接）
        oldName = el.find('a').text();
    }

    hideTarget.hide();

    var input = $('<input type="text" style="flex:1; height:20px; background:var(--input-bg-color); border:1px solid #007acc; color:var(--normal-text-color); font-size:14px; padding:0 6px; outline:none; border-radius:2px; margin-left:4px;">');
    input.val(oldName);
    var wrap = $('<div class="inline-create" style="display:flex; align-items:center; height:24px; padding:0 4px;"></div>');
    wrap.append(input);
    li.prepend(wrap);
    input.focus().select();

    // 阻止点击输入框时冒泡到 li（否则会触发打开文件）
    wrap.on('click mousedown', function(e) { e.stopPropagation(); });

    var done = false;
    function finish(doRename) {
        if (done) return;
        done = true;
        var newName = input.val().trim();
        wrap.remove();
        hideTarget.show();
        if (doRename && newName && newName !== oldName) {
            $.post(baseUrl + '/api/file/rename', {path: p, name: newName}, function(){
                init_module_filelist(modelObj.name);
            });
        }
    }

    input.on('keydown', function(e) {
        if (e.key === 'Enter') { finish(true); }
        else if (e.key === 'Escape') { finish(false); }
    });
    input.on('blur', function() { setTimeout(function(){ finish(false); }, 150); });
}

function res_file(p){
    p = p.replace(modelObj.path,"").substr(1)

    if(p.endsWith(".py")){
        var files = p.split('/')
        var str = `from `
        var fromlj = ""
        for (var i = 0; i < files.length-1; i++) {
            fromlj = fromlj+"."+files[i];
        }

        if(fromlj.length<1){
            fromlj = "."
        }

        str = str+fromlj+" import "+(files[files.length-1].split(".")[0]);
        copy(str)
        return;
    }

    if(p.substr(0,3)=="res"){
        var str = `R(__file__).res('${p.substr(3)}')`;
        copy(str)
    }
}

function file_menu(){
    $("#root_create_newfile").click(function(e){
        inputmodel("新建文件","文件名称","确定",function(e,v){
            if(v.indexOf('.')<0){
                v = v+".py";
            }
            createnewfile(modelObj.path,v,"file")
        });
    });

    $("#root_create_newfolder").click(function(e){
        inputmodel("新建文件夹","文件夹名称","确定",function(e,v){
            createnewfile(modelObj.path,v,"floder")
        });
    });

    $("#root_create_upload").click(function(e){
        uploadFile($("#fileupload"),modelObj.path,function(){
            init_module_filelist(modelObj.name);
        })
    });
}

function registerMenu() {

    var foldermenu = {
        // define which elements trigger this menu
        selector: "span.folder",
        // define the elements of the menu
        items: {
          addfile: {
            name: "新建文件", callback: function (key, opt) {
              // 选中该文件夹，触发内联创建
              $('.filetree span.folder').removeClass('selected');
              opt.$trigger.addClass('selected');
              startInlineCreate('file');
            }
          },
          adddir: { name: "新建文件夹", callback: function (key, opt) {
              $('.filetree span.folder').removeClass('selected');
              opt.$trigger.addClass('selected');
              startInlineCreate('folder');
           } },
          upload: { name: "上传文件 <span style='opacity:0.45; font-size:11px;'>支持拖拽</span>", isHtmlName: true, callback: function (key, opt) {
               uploadFile($("#fileupload"),opt.$trigger.attr("path"),function(){
                  init_module_filelist(modelObj.name);
               })
              }
          },
          delete: {
            name: "删除目录", callback: function (key, opt) {
              delete_fle(opt.$trigger.attr("path"), opt.$trigger.text());
            }
          },
          rename: {
            name: "重命名", callback: function (key, opt) {
              rename_file(opt.$trigger.attr("path"));
            }
          },
          download: {
            name: "下载", callback: function (key, opt) {
                download_file(opt.$trigger.attr("path"));
            }
          }
        }
        // there's more, have a look at the demos and docs...
    };

    var folderuimenu = $.extend(true,foldermenu);

    folderuimenu.selector = "#uifolder";

    folderuimenu.items["uimaker"] = { name: "UI生成工具", callback: function (key, opt) {
        window.open(`http://ui.ascript.cn`);
    }};

    folderuimenu.items["uimodel"] = { name: "查找UI模版", callback: function (key, opt) {
        window.open(`http://ascript.cn/docs/ios/share/ui`);
    }};

    folderuimenu.items["uiexport"] = { name: "UI导出", callback: function (key, opt) {
        // $('#modal_ui_templete').modal('show')
        window.open(`${baseUrl}/api/model/ui/export?name=${modelObj.name}`);
    }};

    folderuimenu.items["uipullin"] = { name: "UI导入(.asui)", callback: function (key, opt) {
        // $('#modal_ui_templete').modal('show')
        uploadUiFile($("#fileupload"),"~/data/upload",function(res){
            // init_module_filelist(modelObj.name);
            init_module_filelist(modelObj.name);
        },"~/modules/"+modelObj.name+"/res/ui")
    }};

    $.contextMenu(folderuimenu);

    $.contextMenu(foldermenu);

    // uimodel: ,
  
    $.contextMenu({
      // define which elements trigger this menu
      selector: "li.file",
      // define the elements of the menu
      items: {
        delete: {
          name: "删除文件", callback: function (key, opt) {
            delete_fle(opt.$trigger.attr("path"));
          }
        },
        rename: {
          name: "重命名", callback: function (key, opt) {
            rename_file(opt.$trigger.attr("path"));
          }
        },
        rlink: {
          name: "引用", callback: function (key, opt) {
            // , opt.$trigger.text()
            // rename_file(opt.$trigger.attr("path"));
            res_file(opt.$trigger.attr("path"));
          }
        },
        download: {
          name: "下载", callback: function (key, opt) {
              download_file(opt.$trigger.attr("path"));
          }
        }
      }
      // there's more, have a look at the demos and docs...
    });

    $.contextMenu({
        selector:"#con_moudule_files ",
        // define the elements of the menu
        items: {
          rename: {
            name: "刷新", callback: function (key, opt) {
              // , opt.$trigger.text()
              init_module_filelist(modelObj.name);
            }
          },
          create_file: {
            name: "创建文件", callback: function (key, opt) {
              $('.filetree span.folder').removeClass('selected');
              startInlineCreate('file');
            }
          },
          create_folder: {
            name: "创建文件夹", callback: function (key, opt) {
              $('.filetree span.folder').removeClass('selected');
              startInlineCreate('folder');
            }
          },
          upload: {
            name: "上传文件 <span style='opacity:0.45; font-size:11px;'>支持拖拽</span>", isHtmlName: true, callback: function (key, opt) {
              // , opt.$trigger.text()
              uploadFile($("#fileupload"),modelObj.path,function(){
                init_module_filelist(modelObj.name);
              })
            }
          }
        }
        // there's more, have a look at the demos and docs...
      });
    
  }


  function editor_openimage(item) {
    // 检查是否已打开
    var existing = $('[path="' + item.path + '"]', '#con_file_title_board');
    if (existing.length > 0) {
        existing.click();
        return;
    }

    // 创建 tab
    var t_pannel = $("#filepannel_item").clone();
    t_pannel.find("#filepannel_item_name").text(item.name);
    var icon = _getSetiIcon(item.name);
    t_pannel.find("#filepannel_item_icon").text(icon.char).css('color', icon.color);
    t_pannel.attr("title", item.path);
    t_pannel.attr("path", item.path);
    t_pannel.attr("data-type", "image");
    t_pannel.appendTo($("#con_file_title_board"));

    // 点击 tab 切换
    t_pannel.click(function(e) {
        $(this).siblings().attr("class", "con_file_title_board_item_n");
        $(this).attr("class", "con_file_title_board_item");
        // 隐藏 Monaco 编辑器和日志，显示图片
        $(".editor_board").hide();
        $(".exec_board").hide();
        $("#drag_editor_y").hide();
        $("#btn_toggle_output").hide();
        $("#image_preview_con").remove();
        var imgUrl = baseUrl + '/api/file/getpicture?path=' + item.path + '&t=' + Date.now();
        var ext = item.name.split('.').pop().toUpperCase();

        var imgCon = $(
            '<div id="image_preview_con" style="width:100%; height:100%; display:flex; flex-direction:column; background:var(--vsc-editor-bg);">' +
            '  <div id="img_prev_info" style="flex-shrink:0; padding:6px 16px; font-size:12px; color:var(--normal-text-color); opacity:0.5; border-bottom:1px solid var(--divider-color); display:flex; gap:16px; align-items:center;">' +
            '    <span>' + item.name + '</span>' +
            '    <span id="img_prev_size">--</span>' +
            '    <span>' + ext + '</span>' +
            '    <span id="img_prev_zoom">100%</span>' +
            '    <span style="flex:1;"></span>' +
            '    <span style="opacity:0.4; font-size:11px;">滚轮缩放 · 拖拽平移</span>' +
            '  </div>' +
            '  <div id="img_prev_viewport" style="flex:1; overflow:hidden; position:relative; cursor:grab;">' +
            '    <img id="img_prev_el" src="' + imgUrl + '" style="position:absolute; transform-origin:0 0; image-rendering:pixelated;">' +
            '  </div>' +
            '</div>');
        $(".editor_con").append(imgCon);

        // 图片加载后显示尺寸 + 居中
        var imgEl = document.getElementById('img_prev_el');
        var viewport = document.getElementById('img_prev_viewport');
        var _imgZoom = 1, _imgPanX = 0, _imgPanY = 0;

        imgEl.onload = function() {
            $('#img_prev_size').text(imgEl.naturalWidth + ' × ' + imgEl.naturalHeight + ' px');
            // 适应视口居中
            var vw = viewport.clientWidth, vh = viewport.clientHeight;
            var fitScale = Math.min(vw / imgEl.naturalWidth, vh / imgEl.naturalHeight, 1) * 0.9;
            _imgZoom = fitScale;
            _imgPanX = (vw - imgEl.naturalWidth * _imgZoom) / 2;
            _imgPanY = (vh - imgEl.naturalHeight * _imgZoom) / 2;
            _applyImgTransform();
        };

        function _applyImgTransform() {
            imgEl.style.transform = 'translate(' + _imgPanX + 'px,' + _imgPanY + 'px) scale(' + _imgZoom + ')';
            $('#img_prev_zoom').text(Math.round(_imgZoom * 100) + '%');
        }

        // 滚轮缩放
        viewport.addEventListener('wheel', function(e) {
            e.preventDefault();
            var factor = e.deltaY > 0 ? 0.9 : 1.1;
            var newZoom = Math.max(0.05, Math.min(50, _imgZoom * factor));
            var rect = viewport.getBoundingClientRect();
            var mx = e.clientX - rect.left;
            var my = e.clientY - rect.top;
            _imgPanX = mx - (mx - _imgPanX) * (newZoom / _imgZoom);
            _imgPanY = my - (my - _imgPanY) * (newZoom / _imgZoom);
            _imgZoom = newZoom;
            _applyImgTransform();
        });

        // 拖拽平移
        var _dragging = false, _dragStartX, _dragStartY, _panStartX, _panStartY;
        viewport.addEventListener('mousedown', function(e) {
            _dragging = true;
            _dragStartX = e.clientX; _dragStartY = e.clientY;
            _panStartX = _imgPanX; _panStartY = _imgPanY;
            viewport.style.cursor = 'grabbing';
        });
        document.addEventListener('mousemove', function(e) {
            if (!_dragging) return;
            _imgPanX = _panStartX + (e.clientX - _dragStartX);
            _imgPanY = _panStartY + (e.clientY - _dragStartY);
            _applyImgTransform();
        });
        document.addEventListener('mouseup', function() {
            _dragging = false;
            if (viewport) viewport.style.cursor = 'grab';
        });
    });

    // 关闭 tab
    t_pannel.find(".con_file_title_board_item_i").click(function(e) {
        e.stopPropagation();
        var prev = t_pannel.prev();
        var next = t_pannel.next();
        t_pannel.remove();
        $("#image_preview_con").remove();
        // 切换到相邻 tab
        if (prev.length > 0) { prev.click(); }
        else if (next.length > 0) { next.click(); }
        else { $(".editor_board").show(); $(".exec_board").show(); $("#drag_editor_y").show(); $("#btn_toggle_output").hide(); }
    });

    // 激活
    t_pannel.siblings().attr("class", "con_file_title_board_item_n");
    t_pannel.click();
  }

  function showimgModel(url){
    var findpartsrc = `${baseUrl}/api/file/getpicture?path=${url}`;
    $('#model_imgshower').modal('show')
    $("#model_imgshowerimage_loading").show();
    model_show_img.src = findpartsrc;

  }

  function registerKeyCode(){
    document.addEventListener('keydown', function(e){
        // alert(e.keyCode)
        if (e.keyCode == 83 && (e.metaKey || e.ctrlKey)){
            e.preventDefault();
            $("#toolbar_save").click();
        }

        // if (e.keyCode == 187 && (navigator.platform.match("Mac") ? e.metaKey : e.ctrlKey)){
        //     // e.preventDefault();
        //     // alert("+")
        // }

        if (e.keyCode == 49 && (e.metaKey || e.ctrlKey)){
            e.preventDefault();
            $("#toolbar_run").click();
        }

        if (e.keyCode == 50 && ( e.metaKey || e.ctrlKey)){
            // e.preventDefault();
            // alert("+")
            e.preventDefault();
            $("#toolbar_stop").click();
        }

        if (e.keyCode == 51 && (e.metaKey || e.ctrlKey)){
            // e.preventDefault();
            e.preventDefault();
            $("#toolbar_format").click();
        }
    });


    $("#btn_board_quick").click(function(e){
        $("#modal_quick_key").modal('show');
    });

    

  }

function model_search_logic(){
    $('.model_search_input').on('input', function() {
        const newValue = $(this).val();
        console.log('值已改变:', newValue);
        $(".model_name").each(function (index, domEle) {
            const text = $(this).text().trim();
            if(text.includes(newValue)){
                $(this).closest('#model_item_n').show();
            }else{
                $(this).closest('#model_item_n').hide();
            }
        }
        );


    });
}


  

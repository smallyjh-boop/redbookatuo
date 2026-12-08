// const { editor } = require("monaco-editor");

var my_editor = null;
var modalsMap = new Array();//装页面标签的map
var logcon = null;
var sock = null;
var lastlogupdateTime = 0;
var timeoutId = 0;
var maxlength = 3;
var editorconfig;



function initeditorcore(name) {
    initToolBar(name);

    var _mode = localStorage.getItem('screen_theme') || 'auto';
    var _resolved = (_mode === 'light' || _mode === 'dark') ? _mode : (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    var editor_theme = _resolved === "light" ? "vs" : "vs-dark";

    // alert(editor_theme)

    require.config({ paths: { vs: '/static/libs/monaco/min/vs' } });
    require(['vs/editor/editor.main'], function () {
        modalsMap = [];
        init_module_filelist(name);
        var _initFs = parseInt(localStorage.getItem('editor_fontsize')) || 14;
        my_editor = monaco.editor.create(document.getElementById('container'), {
            language: 'python', theme: editor_theme, fontSize: _initFs,
        });
        $("#font_size_label").text(_initFs);

        init_config()

        // my_editor.setValue("123")

        editor_tip(my_editor)

        
        

        

    });

    websocket();
}


// 创建一个新的model,判断是否已存在model
function editor_createmodule(fm){

    // alert(modalsMap.length)
    //保存当前的model 与 状态
    var currentState = my_editor.saveViewState();
    var currentModel = my_editor.getModel();
    var fmData = null;
    
    modalsMap.forEach((item,key) => {
        if (currentModel === item.model) {
            item.state = currentState;
            item.model = currentModel;
            item.content = currentModel.getValue();
        }

        // alert(fm.path)

        if(fm.path == item.file.path){
            fmData = item;
        }

    });

    if(fmData){

        if(fmData.model.isDisposed()){
            fmData.model = monaco.editor.createModel(fmData.content, "python");
        }

        fmData.model.onDidChangeContent(e => {
            // alert(e)
            fmData.dom.find("#filepannel_item_nosave").show();
        });

        my_editor.setModel(fmData.model);
        my_editor.restoreViewState(fmData.state);
        
        my_editor.focus();

        fmData.dom.siblings().attr("class","con_file_title_board_item_n");
        fmData.dom.attr("class","con_file_title_board_item")

    }else{
        var newModel = null;
        if(modalsMap.length<1){
            newModel = my_editor.getModel();
        }else{
            newModel = monaco.editor.createModel("", "python");
        }

        my_editor.setModel(newModel);

        editor_addmodule(fm,newModel);
    }

}

function saveDataToFile(fmData,callback){
    
    var urlData= {
        path:fmData.file.path,
        content:fmData.content
    };

    $.post(`${baseUrl}/api/file/save`, urlData, function (res) {
        // alert(res.msg);
        api_sys_tip("保存完毕")
        fmData.dom.find("#filepannel_item_nosave").hide();
        callback(res);
    });

    // var formData = new FormData();

    // formData.append("path",fmData.file.path);
    // formData.append("content",fmData.content);

    // alert("");

    // $.ajax({
    //     url : `${host}/api/file/save`,
    //     type : "POST",
    //     dataType : 'json',
    //     data : formData,
    //     processData: false,
    //     contentType: false,
    //     success:function (data) {
    //        alert(1);
    //     }
    // });
}


//-如果现有model增加一个model
var _setiIconMap = {
    'py':  {char:'\uE07B', color:'#519aba'},
    'pyc': {char:'\uE07B', color:'#519aba'},
    'html':{char:'\uE048', color:'#e37933'},
    'css': {char:'\uE01D', color:'#519aba'},
    'js':  {char:'\uE051', color:'#cbcb41'},
    'json':{char:'\uE055', color:'#cbcb41'},
    'md':  {char:'\uE060', color:'#519aba'},
    'xml': {char:'\uE0A5', color:'#e37933'},
    'png': {char:'\uE04C', color:'#a074c4'},
    'jpg': {char:'\uE04C', color:'#a074c4'},
    'jpeg':{char:'\uE04C', color:'#a074c4'},
    'gif': {char:'\uE04C', color:'#a074c4'},
    'svg': {char:'\uE091', color:'#a074c4'},
    'ico': {char:'\uE02F', color:'#cbcb41'},
    'txt': {char:'\uE023', color:'#d4d7d6'},
    'log': {char:'\uE023', color:'#d4d7d6'},
    'pdf': {char:'\uE06D', color:'#cc3e44'},
    'zip': {char:'\uE0A9', color:'#6d8086'},
    'jar': {char:'\uE0A9', color:'#cc3e44'},
    'apk': {char:'\uE0A9', color:'#cc3e44'},
    'aar': {char:'\uE0A9', color:'#cc3e44'},
    'as':  {char:'\uE019', color:'#519aba'},
    'gp':  {char:'\uE019', color:'#519aba'},
    't':   {char:'\uE019', color:'#6d8086'},
    'cfg': {char:'\uE019', color:'#6d8086'},
    'ini': {char:'\uE019', color:'#6d8086'},
    'yaml':{char:'\uE019', color:'#6d8086'},
    'yml': {char:'\uE019', color:'#6d8086'},
    'toml':{char:'\uE019', color:'#6d8086'}
};

function _getSetiIcon(filename) {
    var ext = filename.split('.').pop().toLowerCase();
    return _setiIconMap[ext] || {char:'\uE023', color:'#d4d7d6'};
}

function editor_addmodule(item,modal,onReady){
    var t_pannel = $("#filepannel_item").clone();
    t_pannel.find("#filepannel_item_name").text(item.name);
    var icon = _getSetiIcon(item.name);
    t_pannel.find("#filepannel_item_icon").text(icon.char).css('color', icon.color);
    t_pannel.appendTo($("#con_file_title_board"));
    t_pannel.attr("title",item.path)
    t_pannel.attr("path",item.path)
    t_pannel.click(function(e){
        // 切换回代码 tab 时，恢复编辑器，隐藏图片预览
        $("#image_preview_con").remove();
        $(".editor_board").show();
        $(".exec_board").show();
        $("#drag_editor_y").show();
        $("#btn_toggle_output").hide();
        editor_createmodule(item);
        $(this).siblings().attr("class","con_file_title_board_item_n");
        $(this).attr("class","con_file_title_board_item");
        saveTabCache();
    });

    t_pannel.find(".con_file_title_board_item_i").click(function(e){
        //关闭文件标签头

        var ishow = t_pannel.find("#filepannel_item_nosave").css("display");
        //--文件没有保存
        if(ishow!="none"){
            alert(0);
            waring("文件内容可能丢失","${item.name} 有内容没有保存","如果您不保存,修改的部分内容将被丢失","确定",function(e){});
        }


        e.stopPropagation(); //阻止传递事件
        if(modalsMap.length>1){
            let d_p = t_pannel.prev();
            let d_n = t_pannel.next();
            t_pannel.remove(); //--移除当前的元素
            var rkey = -1;
            modalsMap.forEach((item,key) => {
                if (t_pannel.attr("path") === item.file.path) {
                    rkey = key;
                    item.model.dispose();
                }
            });

            modalsMap.splice(rkey,1)
            saveTabCache();

            //展示最后一个文件
            if(d_p){
                d_p.click();
            }else if(d_n){
                d_n.click();
            }

        }

        
    })

    t_pannel.siblings().attr("class","con_file_title_board_item_n");

    

    $.get(`${baseUrl}/api/file/get?path=${item.path}`, function (res) {
        modal.setValue(res);

        modal.onDidChangeContent(e => {
            // alert(e)
            t_pannel.find("#filepannel_item_nosave").show();
        });
        
        var data = {
            file:item,
            model:modal,
            state:null,
            iswhow:true,
            content:res,
            dom:t_pannel
        }

        modalsMap.push(data);
        saveTabCache();
        if (onReady) onReady();
    })


}

function editor_getfileContent(item) {
   

}


// -----toolbar

function save_all_and_start(pos,name){
    if(pos<modalsMap.length){
       var cm = modalsMap[pos];
       var ishow = cm.dom.find("#filepannel_item_nosave").css("display");
       if(ishow!="none"){
            cm.content = cm.model.getValue();  
            saveDataToFile(cm,function(){
                save_all_and_start(pos+1,name);
            });
       }else{
            save_all_and_start(pos+1,name);
       }
    }else{
        $.get(`${baseUrl}/api/model/run?name=${name}`, function (res) {
            api_sys_tip("程序运行了")
        })
    }


}

function initToolBar(name) {
    $("#toolbar_save").click(function (e) {
        var currentModel = my_editor.getModel();
        var fmData = null;
        modalsMap.forEach((item,key) => {
            if (currentModel === item.model) {
                fmData = item;
            }
        });
        fmData.content = fmData.model.getValue();   
        saveDataToFile(fmData);
    });

    $("#toolbar_run").click(function(e){
        if(editorconfig && editorconfig.autoclear){
            $("#logcontains").empty();
        }

        save_all_and_start(0,name);
    });

    $("#toolbar_stop").click(function(e){
        $.get(`${baseUrl}/api/model/stop`, function (res) {
            api_sys_tip("程序停止了")
        })
    });

    $("#toolbar_format").click(function(e){

        var source_code;
        var currentModel = my_editor.getModel();
        var fmData = null;
        modalsMap.forEach((item,key) => {
            if (currentModel === item.model) {
                fmData = item;
            }
        });

        source_code = fmData.model.getValue();  

        $.post(`${baseUrl}/api/code/format`, { // 请求的URL和发送的数据  
            source: source_code,  
        }, function(response) { // 请求成功时调用的回调函数  
            // 处理响应数据
            // console.log(response)
            // alert(JSON.stringify(response,0,2))
            fmData.model.setValue(response)
            api_sys_tip("格式化完毕")
        })
    });

    $("#toolbar_export").click(function(e){

        var win = window.open(`${baseUrl}/api/model/export?name=${modelObj.name}`,"load");

        // setTimeout(function(){
        //     // win.document.writeln(`<div style="color: #ff5722;text-align:center;width: 100%"><h1>请勿走开即将跳转.</h1></div>`)
        //     window.open("http://py.airscript.cn/admin/apply/list/create","load");
        // },2000)



    });

    $("#toolbar_export_plug").click(function(e){

            var win = window.open(`${baseUrl}/api/model/exportplug?name=${modelObj.name}`,"load");

            // setTimeout(function(){
            //     // win.document.writeln(`<div style="color: #ff5722;text-align:center;width: 100%"><h1>请勿走开即将跳转.</h1></div>`)
            //     window.open("http://py.airscript.cn/admin/apply/list/create","load");
            // },2000)



        });

    $("#toolbar_viewtree").click(function () {
        var url = "./vtree.html";
        window.open(url);
    });

    $("#toolbar_screen").click(function () {
        var url = "./screen.html?plug=FindColors";
        window.open(url);
    });

    $("#toolbar_colors").click(function () {
        var url = "./colors.html";
        window.open(url);
    });

    $("#btn_codehelper").click(function(e){
        $('#codehepler').modal('show')
    });

    $("#api_book").click(function(e){
        var url = "http://ascript.cn/docs/ios/intro";
        window.open(url);
    });

    $("#dev_service_site").click(function(e){
        var url = "http://py.airscript.cn";
        window.open(url);
    });

    $("#nav_website").click(function(e){
        var url = "http://www.ascript.cn";
        window.open(url);
    });

    $("#nav_blog").click(function(e){
        var url = "http://bbs.ascript.cn";
        window.open(url);
    });

    

    

    

    $("#btn_board_theme").click(function(e){
        $('#modal_theme').modal('show')
    });

    $("#editor_theme").change(function(e){
        var module = $("#editor_theme").find("option:selected").text();
        monaco.editor.setTheme(module);
        editorconfig.editor_theme = module;
        const newTheme = module === 'vs' ? 'light' : 'dark';

        change_editor_theme(newTheme);
        
    });

    $("#theme_change").click(function () {
        var mode = _getThemeMode();
        var order = ['auto', 'light', 'dark'];
        var next = order[(order.indexOf(mode) + 1) % order.length];
        change_editor_theme(next);
    });


    $("#editor_font_size").change(function(e){
        var module = $("#editor_font_size").find("option:selected").text();
        _applyFontSize(parseInt(module));
    });

    // 工具栏字体大小 +/-
    $("#font_size_inc").click(function(){ _changeFontSize(1); });
    $("#font_size_dec").click(function(){ _changeFontSize(-1); });

    // 快捷键 Ctrl+= / Ctrl+-
    $(document).on('keydown', function(e){
        if (e.ctrlKey && (e.key === '=' || e.key === '+')) { e.preventDefault(); _changeFontSize(1); }
        if (e.ctrlKey && e.key === '-') { e.preventDefault(); _changeFontSize(-1); }
    });

    $("#editor_auto_code").change(function(e){
            var module = $("#editor_auto_code").find("option:selected").text();
            editorconfig.editor_autocode = module;
            save_config();
    });

    $("#add_newlib").click(function(e){
        window.open(`http://www.airscript.cn/aspip.html`);
    });

    $("#toolbar_ui_gen").click(function(e){
        window.open(`http://ui.ascript.cn/`);
    });

    $("#toolbar_plug_center").click(function(e){
        window.open(`http://ascript.cn/docs/ios/api/plug/pluglist`);
    });

    $("#run_clear").change(function(e){
        editorconfig.autoclear = $("#run_clear").prop("checked")
        save_config();
    });

    $(".file_refresh").click(function(e){
        init_module_filelist(getUrlParam("module"));
    })

}

function _applyFontSize(size) {
    if (size < 10) size = 10;
    if (size > 30) size = 30;
    editorconfig.editor_fontsize = size + 'px';
    my_editor.updateOptions({fontSize: size});
    $("#logcontains").css("font-size", size + 'px');
    $("#editor_font_size").val(size + 'px');
    $("#font_size_label").text(size);
    localStorage.setItem("editor_fontsize", size);
    save_config();
}

function _changeFontSize(delta) {
    var current = parseInt(editorconfig.editor_fontsize) || 14;
    _applyFontSize(current + delta);
}


var _wsRetryTimer = null;

function _wsShowDisconnect() {
    $("#ws_disconnect_overlay").show();
    // 只在非重试状态下重置按钮文字
    var btn = $("#ws_reconnect_btn");
    if (!btn.prop("disabled")) {
        btn.text("重新连接");
    }
    $("#exec_board_title_menu_out").attr("class", "exec_board_title_menu_item");
}

function _wsHideDisconnect() {
    $("#ws_disconnect_overlay").hide();
    if (_wsRetryTimer) { clearTimeout(_wsRetryTimer); _wsRetryTimer = null; }
}

function websocket() {
    // 彻底关闭旧连接
    if (sock) {
        try { sock.close(1000, '', {keepClosed: true}); } catch(e) {}
        sock = null;
    }

    makeWsUrl();
    sock = new ReconnectingWebSocket(webhost, null, {
        maxReconnectAttempts: 0  // 禁用自动重连，手动控制
    });

    sock.onopen = function (e) {
        if (logcon == null) {
            logcon = $("#logcontains");
        }
        _wsHideDisconnect();
        $("#exec_board_title_menu_out").attr("class", "exec_board_title_menu_item_connect");
        $("#logcontains").append('<div class="log_item"><span class="log_item_i">[系统] 连接成功</span></div>');
    };

    sock.onmessage = function (e) {
        if (logcon == null) {
            logcon = $("#logcontains");
        }
        _bufferLog(e.data);
    };

    sock.onclose = function () {
        _wsShowDisconnect();
    };

    sock.onerror = function () {
        _wsShowDisconnect();
    };
}

function _wsReconnect() {
    var btn = $("#ws_reconnect_btn");
    var status = $("#ws_reconnect_status");
    btn.prop("disabled", true).text("连接中...");
    status.text("");

    websocket();

    // 超时检测：3秒后如果还没连上，提示用户
    _wsRetryTimer = setTimeout(function() {
        if (!sock || sock.readyState !== WebSocket.OPEN) {
            btn.prop("disabled", false).text("重试");
            status.html('连接失败，请确认设备是否已打开 AScript');
        }
    }, 3000);
}





function init_config() {

    //初始化 才可以设置theme
    

    $.get(`${baseUrl}/api/tool/config/get`, function (res) {
        editorconfig = (res.data && typeof res.data === 'object') ? res.data : {};

        $("#editor_font_size").val(editorconfig.editor_fontsize);
        $("#editor_auto_code").val(editorconfig.editor_autocode);
        let options = {"fontSize": editorconfig.editor_fontsize}
        my_editor.updateOptions(options);
        if (editorconfig.editor_fontsize) {
            $("#logcontains").css("font-size", editorconfig.editor_fontsize);
            $("#font_size_label").text(parseInt(editorconfig.editor_fontsize) || 14);
        }

        $("#run_clear").prop("checked",editorconfig.autoclear);
        

    })
}


function save_config() {
    $.post(`${baseUrl}/api/tool/config/save`,{config:JSON.stringify(editorconfig)},function(result){
        // $("span").html(result);
    })
}


function copy(copyTxt) {
    var createInput = document.createElement("input");
    createInput.value = copyTxt;
    document.getElementById("toolbar_save").appendChild(createInput);
    createInput.select();
    document.execCommand("Copy");
    createInput.className = 'createInput';
    createInput.style.display = "none";
}

function api_sys_tip(msg){

    if (msg.length > 30) {  
        msg = msg.slice(0, 30) + '...';  
      } 

    $("#as_toast_msg").text(msg)
    $('#liveToast').toast('show')
    
}

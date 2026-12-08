
let module = undefined;
$(function(e){

    if(getUrlParam("module").length>0){
        module = {
            name:getUrlParam("module")
        }
        $("#moudle_choose").text(decodeURIComponent(module.name))
    }

    $.get(baseUrl + "/api/model/getlist ", {}, function (data, textStatus) {
        var item = $("#module_item");
        $("#label_menu").empty();
        data.data.forEach(function (e) {
            var nm = item.clone(true);
            nm.find(".image_item_des").text(e.name);
            nm.click(function(){
                module = e;
                $("#moudle_choose").text(module.name)
                $('#choose_application').modal('hide')
            })
            $("#label_menu").append(nm);
        });
    });

    $("#btn_export_module").click(function(e){
        if(module){
            var win = window.open(`${baseUrl}/api/module/export?name=${module.name}`,"load");
        }else{
            $('#choose_application').modal('show')
        }
    })

    $("#ui_export_in").click(function(e){
        // window.open(`${baseUrl}/api/model/ui/export?name=${modelObj.name}`);
        if(module){
            uploadUiFile($("#fileupload"),"~/data/upload",function(res){
                // init_module_filelist(modelObj.name);
                alert("导入成功")
            },"~/modules/"+module.name+"/res/ui")
        }else{
            $('#choose_application').modal('show')
        }
    })

    $("#ui_export_out").click(function(e){
        if(module){
            window.open(`${baseUrl}/api/model/ui/export?name=${module.name}`);
        }else{
            $('#choose_application').modal('show')
        }
    })

    $("#moudle_choose").click(function(e){
        $('#choose_application').modal('show')
    })

    // $('#choose_application').modal('show')
})

function getUrlParam(variable) {
    var query = window.location.search.substring(1);
    var vars = query.split("&");
    for (var i = 0; i < vars.length; i++) {
        var pair = vars[i].split("=");
        if (pair[0] == variable) { return pair[1]; }
    }
    return (false);
}
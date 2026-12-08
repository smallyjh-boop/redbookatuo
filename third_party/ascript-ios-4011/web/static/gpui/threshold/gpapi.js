var gp,api;
var task = {
    data: {},
    params:""
}

function on_load(p_gp) {
    gp = p_gp
    api = window.parent.gpapi;

    // alert($("#threshold_num").val())

    $("#threshold_num").change(function(){
        test_data()
    })

    $("#threshold_inv").change(function(){
        test_data()
    })

    // test_data($("#threshold_num").val())

    $('#threshold_num').on('input', function() {  
        // var value = $(this).val();  
        $("#threshold_no").text($(this).val())
    });
    $("#threshold_no").text($("#threshold_num").val())

    $("#threshold_submit").click(function(){
        make_data()
        api.strack.add(task)
    });
    // alert(inv)

    if(!gp.data){
        test_data()
    }
}

// 当iframe 再次被打开后
function on_reload(p_gp) {
    gp = p_gp

    if(gp.data){
        if(gp.data.data["num"]){
            $("#threshold_no").text(gp.data.data["num"])
            $("#threshold_num").val(Number(gp.data.data["num"]))
        }
    
        if(gp.data.data["inv"]){
            $("#threshold_inv").attr('checked',true)
        }
    
        test_data()
    }
}

// 当主图范围变化后
function on_rect(rect) {
    
}

// 当 调用 main_window.gpapi.strack.add() 后得到数据接口,返回后调用此方法
function on_data(data) {
}

// 当在 主图上,按下按键后,调用此方法
function on_color(key, color) {

}
// 

function make_data(){
    var v = $("#threshold_num").val()
    task.params  = `${v}`

    task.data["num"] = v

    var inv = $("#threshold_inv").is(':checked')

    if(inv){
        task.params = task.params+ `,inv= True`;
        task.data["inv"] = true
    }
}

function test_data(){
    make_data()
    // alert(inv)
    api.strack.test(task, function (res) {
        $("#loading").hide()
        // alert(JSON.stringify(mydata))
        // $("#find_colors_test_loading").hide()
        if (res.code == 1) {
            $("#img_des").attr("src",api.file.url(res.data.image))
        } else {
            alert(res.msg)
        }
    })
}
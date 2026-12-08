var api;
var colors = new Array(9)
var gp;

var p_max_nums = 1

var task = {
    params: "",
    data: {}
}

function on_load(p_gp, gp_api) {
    gp = p_gp
    $("#title").text(gp.name)
    // alert(gp)
    api = gp_api;


    $("#ocr_mode").on("change", function () {
        mk_code()
    })


    $("#find_colors_submit").click(function () {
        api.stack.add(task)
    })

    $(".close_res").click(function(){
        // alert("1")
        api.marks.rect.clear()
        $(".find_res").empty()
        $("#res_no").text(`识别结果`)
    })

    // $("#find_colors_test").click(function(){
    //     mk_code()
    //     $("#find_colors_test_loading").show()
    //     api.stack.test(task,function(res){
    //         $("#find_colors_test_loading").hide()
    //         if(res.code==1){
    //             on_data(res.data)
    //         }else{
    //             alert(res.msg)
    //         }
    //     })
    // })

    $("#ocr_rect").val(api.image.get_rect().join(","))

    $("#find_color_diff").blur(function(){
        mk_code()
    })

    $("#ocr_regx").blur(function(){
        mk_code()
    })

    $("#findcolor_code").dblclick(function () {
        var val = $("#findcolor_code").val();
        copy(val)
        api.sys.alert("复制:" + val)
    })

    $.contextMenu({
        selector: "#findcolor_code",
        trigger: 'right',
        // define the elements of the menu
        items: {
            copy_params: {
                name: "复制参数", callback: function (key, opt) {
                    var c_params = mk_params()
                    copy(c_params)
                    api.sys.alert("复制:"+c_params)
                    // , opt.$trigger.text()
                    //   alert(opt.$trigger.attr("i"))
                    // opt.$trigger.remove()
    
                }
            },
            copy_all: {
                name: "复制全部", callback: function (key, opt) {
                    var val = $("#findcolor_code").val();
                    copy(val)
                    api.sys.alert("复制:"+val)
                    // , opt.$trigger.text()
                    //   alert(opt.$trigger.attr("i"))
                    // opt.$trigger.remove()
    
                }
            },
        }
        // there's more, have a look at the demos and docs...
    });

    mk_code()

}



// function mk_code(rect) {
//     if (rect && rect.length == 4) {
//         var code = `${gp.class_name}(${rect[0]},${rect[1]},${rect[2]},${rect[3]})`
//         $("#crop_code").val(code)
//     }
// }

// 当圈定范围后,会通知iframe

function on_roload(p_gp) {
    gp = p_gp

    if (gp.data) {

    } else {
        // alert("n nid")
    }
}

function on_rect(rect) {
    if (rect) {
        $("#ocr_rect").val(rect.join(","))
        // for (let i = 0; i < input_list.length; i++) {  
        //     input_list[i].val(rect[i])
        // }
        // mk_code(rect)

    }

    mk_code()
}

function on_data(data) {
    $(".find_res").empty()
    api.marks.rect.clear()
    if (data.data.length < 1) {
        $("#res_no").text(`识别结果`)
        alert("没找到任何结果")
        return
    } else {
        // alert(mydata.data[0]["rectangle"][0]+mydata.data[0]["rectangle"][1])
        data.data.forEach((p, index) => {
            var rect = p.rect
            api.marks.rect.add(index + 1, rect)
            var res_item = $("#find_res_item").clone()
            res_item.appendTo(".find_res")
            res_item.find(".find_res_item_no").text(index + 1)
            res_item.find(".find_res_item_point").text(p.text)
            res_item.find(".find_res_item_diff").text(Math.floor(Number(p["confidence"]) * 100) / 100)
            res_item.find(".find_res_item_rect").text(`[${rect}]`)

            res_item.click(function(){
                api.image.set_rect(rect)
            });

        });

        $("#res_no").text(`共识别段落:${data.data.length}个`)

    }
}

// 当按键按下后,会通知
function on_color(key, color) {
    // alert(key)

    mk_code()

}

// -- 自定义
function get_rect() {
    return api.image.get_rect()
}

function mk_code() {

    var mode = "mlkitocr_v2"
    var c_mode = $("#ocr_mode").val()
    task.data["mode"] = c_mode
    if (c_mode == "MODE_MLK") {
        mode = "mlkitocr_v2"
    } else if (c_mode == "MODE_PADDLE_V2") {
        mode = "paddleocr_v2"
    } else if (c_mode == "MODE_PADDLE_V3") {
        mode = "paddleocr_v3"
    } else if (c_mode == "MODE_TESS") {
        mode = "tess"
    }

    if(mode=="mlkitocr_v2"){
        $("#diff_con").hide();
        task.data["diff"] = 0.1
    }else{
        $("#diff_con").show();
        task.data["diff"] = $("#find_color_diff").val()
    }

    task.data["rect"] = api.image.get_rect()

    task.data["pattern"] = $("#ocr_regx").val()

    var parmas  = mk_params()

    var fcode = `Ocr.${mode}(${parmas})`

    $("#findcolor_code").val(fcode)

}

function mk_params() {
    var params = [`mode= Ocr.${task.data["mode"]}`]
    if (task.data["rect"] && task.data["rect"].length > 0) {
        params.push(`rect =[${task.data["rect"].join(",")}]`)
    }

    if(task.data["diff"]!=0.1){
        params.push(`confidence = ${task.data["diff"]}`)   
    }

    if(task.data["pattern"] && task.data["pattern"].length>0){
        params.push(`pattern = '${task.data["pattern"]}'`)
        
    }

    task.params = params.join(",")

    return params.splice(1,params.length).join(",")


}

function copy(msg) {
    // alert(msg)
    var createInput = document.createElement("input");
    createInput.value = msg;
    document.getElementById("res_no").appendChild(createInput);
    createInput.select();
    document.execCommand("Copy");
    createInput.className = 'createInput';
    createInput.style.display = "none";

    // alert(createInput.value)
}

function copy(msg){
    // alert(msg)
    var createInput = document.createElement("input");
    createInput.value = msg;
    document.getElementById("gp_con").appendChild(createInput);
    createInput.select();
    document.execCommand("Copy");
    createInput.className = 'createInput';
    createInput.style.display = "none";

    // alert(createInput.value)
}
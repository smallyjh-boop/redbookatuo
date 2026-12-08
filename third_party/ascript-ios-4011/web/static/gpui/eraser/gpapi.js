var api;

var input_list;
var cut_list;
var add_list;
var gp;

function on_load(p_gp,gp_api){
    gp = p_gp
    $("#title").text(gp.name)
    api = gp_api;
    input_list = [$("#crop_left"), $("#crop_top"), $("#crop_right"), $("#crop_bottom")]
    cut_list = [$("#crop_left_cut"), $("#crop_top_cut"), $("#crop_right_cut"), $("#crop_bottom_cut")]
    add_list = [$("#crop_left_add"), $("#crop_top_add"), $("#crop_right_add"), $("#crop_bottom_add")]

    //获取阔选的范围
    res = api.image.get_rect();
    // mk_code(res)

    for (let i = 0; i < input_list.length; i++) {
        if (res != null && res.length == 4) {
            input_list[i].val(res[i])
        }
        cut_list[i].click(function () {
            var number_str = input_list[i].val()
            if (number_str.length > 0) {
                var number = Number(number_str)
                input_list[i].val(number - 1)
                var rect = get_rect()
                api.image.set_rect(rect)
                // mk_code(rect)
                test_data()
            }
        })

        add_list[i].click(function () {
            var number_str = input_list[i].val()
            if (number_str.length > 0) {
                var number = Number(number_str)
                input_list[i].val(number + 1)
                var rect = get_rect()
                api.image.set_rect(rect)
                // mk_code(rect)
                test_data()
            }
        })

        input_list[i].on("input", function (e) {
            var rect = get_rect()
            test_data()
            // mk_code(rect)
        })
    }

    $("#crop_submit").click(function () {
        // gp.nid = undefined
        make_params()
        api.strack.add(task)
        api.image.set_rect(undefined)

        $("#crop_submit").text("更新")

        // alert("1")
    })

    $("#img_des").on("load",function(e){
        $("#loading").hide()
    })

    test_data()
}

function on_reload(p_gp){
    gp = p_gp
    if (gp.data) {
        // alert("有值了")
        $("#crop_submit").text("更新")
        gp.data.data.forEach((element, index) => {
            input_list[index].val(element)
        });

        api.image.set_rect(get_rect())

        return;
    }else{
        $("#crop_submit").text("更新")
    }
}

function on_create(p_gp, gp_api) {
    gp = p_gp

    if (gp.data) {
        // alert("有值了")
        gp.data.data.forEach((element, index) => {
            input_list[index].val(element)
        });

        api.image.set_rect(get_rect())

        return;
    }

    

}





// 当圈定范围后,会通知iframe

function on_ropen() {

    // if(gp.nid){
    //     $("#crop_change").show()
    //     // alert(gp.data)
    //     gp.data.forEach((element,index) => {
    //         input_list[index].val(element)
    //     });
    // }else{
    //     // alert("n nid")
    // }
}

function on_rect(rect) {
    if (rect) {

        for (let i = 0; i < input_list.length; i++) {
            input_list[i].val(rect[i])
        }

        test_data()
        // mk_code(rect)
    }
}

function on_data(data) {

}

// 当按键按下后,会通知
function on_key(key) {

}




// -- 自定义

function get_rect() {
    var rect = []
    for (let i = 0; i < input_list.length; i++) {
        var num_str = input_list[i].val()
        if (num_str.length > 0) {
            rect[i] = Number(num_str)
        } else {
            return rect
        }
    }
    return rect
}

function make_params() {
    task = {}
    task.data = get_rect()
    task.params = `[${task.data.join(",")}]`
}

function test_data(){
    $("#loading").show()

    make_params()

    if(task.data.length!=4){
        // alert("")
        $("#loading").hide()
        return;
    }

    // alert(inv)
    api.strack.test(task, function (res) {
        // alert(JSON.stringify(mydata))
        // $("#find_colors_test_loading").hide()
        if (res.code == 1) {
            $("#img_des").attr("src",api.file.url(res.data.image))
        } else {
            $("#loading").hide()
            alert(res.msg)
        }
    })

}
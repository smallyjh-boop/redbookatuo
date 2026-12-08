var api;
var gp;
var task = {};


function on_load(p_gp,gp_api){
    gp = p_gp
    $("#title").text(gp.name)
    api = gp_api;
    input_list = [$("#input_1"), $("#input_2")]
    cut_list = [$("#input_1_cut"), $("#input_2_cut")]
    add_list = [$("#input_1_add"), $("#input_2_add")]


    for (let i = 0; i < input_list.length; i++) {
        cut_list[i].click(function () {
            var number_str = input_list[i].val()
            if (number_str.length > 0) {
                var number = Number(number_str)
                input_list[i].val(number - 1)
                test_data()
            }
        })

        add_list[i].click(function () {
            var number_str = input_list[i].val()
            if (number_str.length > 0) {
                var number = Number(number_str)
                input_list[i].val(number + 1)
                test_data()
            }
        })

        input_list[i].on("input", function (e) {
            // var rect = get_rect()
            // mk_code(rect)
            test_data()
        })
    }


    $("#submit").click(function () {
        // gp.nid = undefined
        make_params()
        api.strack.add(task)
        $("#submit").text("更新")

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
        $("#input_1").val(gp.data.data["k"])
        $("#input_2").val(gp.data.data["t"])
        return;
    }else{
        $("#crop_submit").text("更新")
    }
}



function on_rect(rect) {
    
}

function on_data(data) {

}




// -- 自定义

function make_params() {
    task.params = ""
    task.data = {}
    var params = [];
    var knner_str = $("#input_1").val().trim()
    task.data["k"] = knner_str
    if(knner_str.length>0 && knner_str!="5"){
        params.push(knner_str)
    }

    var times_str = $("#input_2").val().trim()
    task.data["t"] = times_str
    if(times_str.length>0 && times_str!="1"){
        params.push("iterations= "+times_str)
    }

    task.params = params.join(",")
}


function test_data(){
    $("#loading").show()
    make_params()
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

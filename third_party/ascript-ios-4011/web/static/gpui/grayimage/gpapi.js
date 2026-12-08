var api;

var input_list;
var cut_list;
var add_list;
var task = {};

function on_load(p_gp,gp_api) {
    gp = p_gp
    api = gp_api;

    $("#gray_submit").click(function(){
        api.strack.add(task)
    })

    // api.strack.test([],function(code,data){
    //     alert(data.image)
    // })
}

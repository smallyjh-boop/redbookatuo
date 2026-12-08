
var baseUrl = ""
var webhost = "";

function makeWsUrl(){
    if(location.host.indexOf("airscript")>0){
        var ips = location.pathname.split("\/")
        webhost = "ws://ws.airscript.cn/"+ips[1]+"/"+ips[2]+"/10102/log/"
    }else{
        webhost = "ws://"+location.hostname+":10102/log/";
    }
}

function makeBaseUrl(){
    if(location.host.indexOf("airscript")>0){
        var path = "http://"+window.location.host;
        var ips = location.pathname.split("9096")[0]+"9096"
        baseUrl = path+ips
    }else{
        baseUrl = "http://"+window.location.host;
    }
}

makeWsUrl();
makeBaseUrl();

function getQueryString(name) {
    var reg = new RegExp('(^|&)' + name + '=([^&]*)(&|$)', 'i');
    var r = window.location.search.substr(1).match(reg);
    if (r != null) {
        return unescape(r[2]);
    }
    return null;
}

function getQueryParameter(name, url) {
    var params = (new URL(url)).searchParams;
    return params.get(name);
}

function getUrlParam(name) {
    var reg = new RegExp("(^|&)" + name + "=([^&]*)(&|$)");
    var r = window.location.search.substr(1).match(reg);
    if (r != null) return decodeURIComponent(r[2]);
    return null;
}

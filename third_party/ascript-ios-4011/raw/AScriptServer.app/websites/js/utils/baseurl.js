// const baseUrl = 'http://192.168.0.100:9096'
// const webhost = "ws://192.168.31.108:10102/log/";

var baseUrl = '../..'
var webhost = "ws://ws.airscript.cn/1/3/10102/log/";

function makeWsUrl(){
    // alert(location.host)
    if(location.host.indexOf("airscript")>0){
        //域名访问
        var ips = location.pathname.split("\/")
        webhost = "ws://ws.airscript.cn/"+ips[1]+"/"+ips[2]+"/10102/log/"
        // alert('域名:'+webhost)
    }else{
        //ip访问
        // var ips = location.host.split(":")
        webhost = "ws://"+location.hostname+":10102/log/";
        // alert('ip:'+webhost)
    }
}

function makeBaseUrl(){
    if(location.host.indexOf("airscript")>0){
        //域名访问
        var path =  "http://"+window.location.host;
        var ips = location.pathname.split("9096")[0]+"9096"
        baseUrl = path+ips

    }else{
        //ip访问
        baseUrl = "http://"+window.location.host;
        
    }
}


makeWsUrl();

makeBaseUrl();

function getQueryParameter(name, url) {  
    const params = (new URL(url)).searchParams;  
    return params.get(name);  
}
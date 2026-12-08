

/**
 * 拖拽上传：逐文件上传到 /api/file/upload，支持进度回调
 * @param {FormData} formData - 包含 targetPath 和 files 字段
 * @param {Object} callbacks - { onStart, onProgress, onSuccess, onError }
 */
function uploadFileProgress(formData, callbacks) {
    var targetPath = formData.get('targetPath') || '';
    if (targetPath && !targetPath.endsWith('/')) targetPath += '/';

    var files = formData.getAll('files');
    if (!files || files.length === 0) {
        if (callbacks.onError) callbacks.onError('没有文件');
        return;
    }

    if (callbacks.onStart) callbacks.onStart();

    var total = files.length;
    var done = 0;
    var failed = 0;

    function uploadNext(index) {
        if (index >= total) {
            if (failed > 0) {
                if (callbacks.onError) callbacks.onError(failed + ' 个文件上传失败');
            } else {
                if (callbacks.onSuccess) callbacks.onSuccess({ code: 1, msg: 'success' });
            }
            return;
        }

        var file = files[index];
        var relativePath = file.fullPath || file.name;
        var uploadPath = targetPath + relativePath;

        var fd = new FormData();
        fd.append('data', file);

        $.ajax({
            url: baseUrl + '/api/file/upload?path=' + encodeURIComponent(uploadPath),
            type: 'POST',
            data: fd,
            processData: false,
            contentType: false,
            xhr: function() {
                var xhr = new XMLHttpRequest();
                xhr.upload.addEventListener('progress', function(e) {
                    if (e.lengthComputable) {
                        var filePercent = Math.round(e.loaded / e.total * 100);
                        var overallPercent = Math.round((done * 100 + filePercent) / total);
                        if (callbacks.onProgress) callbacks.onProgress(overallPercent);
                    }
                });
                return xhr;
            }
        }).done(function() {
            done++;
            if (callbacks.onProgress) callbacks.onProgress(Math.round(done * 100 / total));
            uploadNext(index + 1);
        }).fail(function() {
            done++;
            failed++;
            uploadNext(index + 1);
        });
    }

    uploadNext(0);
}


function uploadFile(dom,upDir,callback,zipDir) {
    $(dom).trigger('click');
    if (!$(dom).data('hasChangeEvent')) { 
        $(dom).change(function (e) {
            // alert($('#fileupload')[0].files.length)
            if ($(dom)[0].files.length >= 1) {
                var formData = new FormData();
                var fName = $(dom)[0].files[0].name;
                // var fName = new Date().getTime()+".png"
                formData.append("data", e.target.files[0]);
                // formData.append("path", uploadDir+fName);

                if(upDir.endsWith('/')){

                }else{
                    upDir = upDir+"/";
                }

                zipDirStr = "";

                if(zipDir!=undefined && zipDir.length>0){
                    zipDirStr = "&zip="+zipDir+fName.split('.')[0];
                }
                
                $.ajax({
                    url: baseUrl+'/api/file/upload?path='+(upDir+fName)+zipDirStr,
                    type: 'POST',
                    cache: false,
                    data: formData,
                    processData: false,
                    contentType: false
                }).done(function (res) {
                    // $("#upload_pic").text("导入图片");
                    // addPicCacheListItem(fName,false)
                    if(callback){
                        callback();
                    }
                    
                }).fail(function (res) {
                    // getFilesList();
                    // $("#upload_pic").text("导入图片");
                    alert("上传失败")
                });
            }else{
                $("#upload_pic").text("导入图片");
            }

        });
        $(dom).data('hasChangeEvent', true);
    }
}

function upload_zip(dom,upDir,callback,zipDir) {
    $(dom).trigger('click');
    if (!$(dom).data('hasChangeEvent')) { 
        $(dom).change(function (e) {
            // alert($('#fileupload')[0].files.length)
            if ($(dom)[0].files.length >= 1) {
                var formData = new FormData();
                var fName = $(dom)[0].files[0].name;
                // var fName = new Date().getTime()+".png"
                formData.append("data", e.target.files[0]);
                // formData.append("path", uploadDir+fName);

                if(upDir.endsWith('/')){

                }else{
                    upDir = upDir+"/";
                }

                zipDirStr = "";

                if(zipDir!=undefined && zipDir.length>0){
                    zipDirStr = "&zip="+zipDir+fName.split('.')[0];
                }
                
                $.ajax({
                    url: baseUrl+'/api/file/upload?path='+(upDir)+"&zipfile=true",
                    type: 'POST',
                    cache: false,
                    data: formData,
                    processData: false,
                    contentType: false
                }).done(function (res) {
                    // $("#upload_pic").text("导入图片");
                    // addPicCacheListItem(fName,false)
                    if(callback){
                        callback();
                    }
                    
                }).fail(function (res) {
                    // getFilesList();
                    // $("#upload_pic").text("导入图片");
                    alert("上传失败")
                });
            }else{
                $("#upload_pic").text("导入图片");
            }

        });
        $(dom).data('hasChangeEvent', true);
    }
}

function uploadUiFile(dom,upDir,callback,zipDir) {
    $(dom).trigger('click');
    if (!$(dom).data('hasChangeEvent')) { 
        $(dom).change(function (e) {
            // alert($('#fileupload')[0].files.length)
            if ($(dom)[0].files.length >= 1) {
                var formData = new FormData();
                var fName = $(dom)[0].files[0].name;
                // var fName = new Date().getTime()+".png"
                formData.append("data", e.target.files[0]);
                // formData.append("path", uploadDir+fName);

                if(upDir.endsWith('/')){

                }else{
                    upDir = upDir+"/";
                }

                zipDirStr = "";

                if(zipDir!=undefined && zipDir.length>0){
                    zipDirStr = "&zip="+zipDir;
                }
                
                $.ajax({
                    url: baseUrl+'/api/file/upload?path='+(upDir+fName)+zipDirStr,
                    type: 'POST',
                    cache: false,
                    data: formData,
                    processData: false,
                    contentType: false
                }).done(function (res) {
                    // $("#upload_pic").text("导入图片");
                    // addPicCacheListItem(fName,false)
                    if(callback){
                        callback();
                    }
                    
                }).fail(function (res) {
                    // getFilesList();
                    // $("#upload_pic").text("导入图片");
                    alert("上传失败")
                });
            }else{
                $("#upload_pic").text("导入图片");
            }

        });
        $(dom).data('hasChangeEvent', true);
    }
}

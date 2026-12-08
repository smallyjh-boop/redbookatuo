$(document).ready(function () {
    let allModelsData = [];

    function showSuccessModal(title, description, enterCallback) {
        $('#modal_success_title').text(title);
        $('#modal_success_desc').text(description);
        $('#modal_success_enter').off('click').on('click', enterCallback);
        $('#modal_success').modal('show');
    }

    function showToast(title, message, type, duration) {
        type = type || 'success';
        duration = duration || 2000;
        $('.custom-toast').remove();
        var toast = document.createElement('div');
        var bgClass = type === 'success' ? 'bg-gradient-success' : type === 'error' ? 'bg-gradient-danger' : type === 'warning' ? 'bg-gradient-warning' : 'bg-gradient-info';
        toast.className = 'custom-toast ' + bgClass;
        var icon = type === 'success' ? 'bi-check-circle' : type === 'error' ? 'bi-x-circle' : type === 'warning' ? 'bi-exclamation-triangle' : 'bi-info-circle';
        toast.innerHTML = '<span class="toast-icon"><i class="bi ' + icon + '"></i></span><div class="toast-content"><div class="toast-title">' + title + '</div><div class="toast-message">' + message + '</div></div>';
        document.body.appendChild(toast);
        setTimeout(function() { toast.classList.add('show'); }, 10);
        setTimeout(function() {
            toast.classList.remove('show');
            toast.classList.add('hide');
            setTimeout(function() { if (toast.parentNode) toast.parentNode.removeChild(toast); }, 300);
        }, duration);
    }

    function showWarningModal(title, content, description, buttonText, buttonCallback) {
        $('#modal_title_waring').text(title);
        $('#modal_content_waring').text(content);
        $('#modal_des_waring').text(description);
        $('#modal_sure_waring').text(buttonText).off('click').on('click', buttonCallback);
        $('#model_warning').modal('show');
    }

    function showInputModal(title, placeholder, buttonText, buttonCallback) {
        $('#btn_create_model_mksure').off('click');
        $('#create_model_dialog').off('hidden.bs.modal');
        $('#model_input_title').text(title);
        $('#input_model_name').attr('placeholder', placeholder).val('');
        $('#btn_create_model_mksure').text(buttonText);

        var confirmed = false;
        $('#btn_create_model_mksure').on('click', function () {
            confirmed = true;
            var inputValue = $('#input_model_name').val().trim();
            $('#create_model_dialog').modal('hide');
            if (buttonCallback) buttonCallback(inputValue);
        });

        $('#create_model_dialog').on('hidden.bs.modal', function () {
            if (!confirmed) { /* cancelled */ }
        });

        $('#create_model_dialog').modal('show');
    }

    function createModel(name_model) {
        if (!name_model) {
            showWarningModal("创建失败", "工程名称不能为空。", "请输入一个有效的名称。", "重试", function () {
                showInputModal("创建新工程", "工程名称", "确定", createModel);
            });
            return;
        }

        if (name_model.toLowerCase() === "airscript" || /[^a-zA-Z0-9\u4e00-\u9fff\-_]/g.test(name_model)) {
            showWarningModal("创建失败", "工程名称不符合规范。", "名称不能为 'airscript'，且只能包含中文、英文、数字、中划线和下划线。", "重试", function () {
                showInputModal("创建新工程", "工程名称", "确定", createModel);
            });
            return;
        }

        $.get(baseUrl + "/api/model/create", { name: name_model })
            .done(function (data) {
                if (data.code === 1) {
                    showSuccessModal('创建成功', '工程 "' + name_model + '" 已成功创建，快开始编写吧！', function () {
                        window.location.href = "/editor.html?module=" + name_model;
                    });
                    loadModels();
                } else {
                    showWarningModal("创建失败", "发生了一些错误。", data.msg, "重试", function () {
                        showInputModal("创建新工程", "工程名称", "确定", createModel);
                    });
                }
            })
            .fail(function () {
                showWarningModal("创建失败", "服务器连接错误。", "请稍后重试。", "好的", function () { });
            });
    }

    function renderModels(modelsToRender) {
        var $modelsContainer = $("#models");
        $modelsContainer.empty();

        if (modelsToRender.length === 0) {
            $modelsContainer.append('<div class="empty-state"><i class="bi bi-folder2-open"></i><p>找不到匹配的项目</p></div>');
            return;
        }

        var template = $("#model_item_template");

        modelsToRender.forEach(function (e) {
            var $item = template.clone(true);
            $item.removeAttr('id');
            $item.attr("data-name", e.name);

            $item.find("#model_item_name").text(e.name);
            $item.find("#model_item_time").text(e.lastModified_format);
            $item.find("#model_item_length").text(e.length_format);
            $item.find("#module_ico").attr("src", baseUrl + "/api/file/get?path=" + e.ico);

            $item.on('click', function () {
                window.location.href = "/editor.html?module=" + $(this).attr("data-name");
            });

            $item.find("#model_rename").on('click', function (event) {
                event.stopPropagation();
                var currentName = e.name;

                function renameModel(newName) {
                    if (!newName) return;
                    $.get(baseUrl + "/api/model/rename", { name: currentName, rename: newName })
                        .done(function (data) {
                            if (data.code === 1) {
                                showSuccessModal('重命名成功', '工程 "' + currentName + '" 已成功重命名为 "' + newName + '"', loadModels);
                            } else {
                                showWarningModal('重命名失败', '发生了一些错误', data.msg, '重试', function () {
                                    showInputModal('重命名工程', '输入新的名称', '确定', renameModel);
                                });
                            }
                        })
                        .fail(function () {
                            showWarningModal('重命名失败', '服务器错误', '请稍后重试。', '好的', function () { });
                        });
                }

                showInputModal("重命名工程", "输入新的名称", "确定", renameModel);
            });

            $item.find("#model_delect").on('click', function (event) {
                event.stopPropagation();
                var model_name = e.name;
                showWarningModal("操作需要您谨慎", '您确定要删除工程"' + model_name + '"吗?', "删除后该工程将无法恢复。", "删除", function () {
                    $.get(baseUrl + "/api/model/remove", { name: model_name })
                        .done(function (data) {
                            if (data.code === 1) {
                                showToast('删除成功', '工程 "' + model_name + '" 已成功删除。', 'success');
                                loadModels();
                            } else {
                                showWarningModal('删除失败', '发生了一些错误', data.msg, '好的', function () { });
                            }
                        })
                        .fail(function () {
                            showWarningModal('删除失败', '服务器错误', '请稍后重试。', '好的', function () { });
                        });
                });
            });

            $modelsContainer.append($item);
        });
    }

    function loadModels() {
        $.get(baseUrl + "/api/model/getlist")
            .done(function (data) {
                if (data.code === 1) {
                    allModelsData = data.data;
                    if (allModelsData.length === 0) {
                        showInputModal("创建新工程", "工程名称", "确定", createModel);
                    } else {
                        renderModels(allModelsData);
                    }
                } else {
                    showWarningModal('加载失败', '无法加载项目列表', data.msg, '好的', function () { });
                }
            })
            .fail(function () {
                showWarningModal('加载失败', '服务器连接错误', '请检查网络或稍后重试。', '好的', function () { });
            });
    }

    $('#search_input').on('keyup', function () {
        var query = $(this).val().toLowerCase();
        var filteredModels = allModelsData.filter(function(model) { return model.name.toLowerCase().includes(query); });
        renderModels(filteredModels);
    });

    $("#model_create").on('click', function () {
        showInputModal("创建新工程", "工程名称", "确定", createModel);
    });

    $("#model_upload").on('click', function () {
        var fileInput = $("#fileupload")[0];
        fileInput.value = '';
        fileInput.click();
    });

    $("#fileupload").on('change', function () {
        var file = this.files[0];
        if (!file) return;
        var lowerName = file.name.toLowerCase();
        if (!lowerName.endsWith('.ias')) {
            showWarningModal('文件类型错误', '只能上传 .ias 格式的项目包', '请选择正确的文件格式。', '好的', function () { });
            return;
        }
        directUploadFile(file);
    });

    // 上传工程文件（点击和拖拽共用）
    function directUploadFile(file) {
        var $uploadBtn = $('#model_upload');
        var $progressBar = $('#upload_progress_bar');
        var $uploadText = $('#upload_text');
        var $uploadIcon = $('#upload_icon');

        $uploadBtn.prop('disabled', true);
        $uploadText.hide(); $uploadIcon.hide();
        $progressBar.show().css('width', '0%');

        var formData = new FormData();
        formData.append("data", file);

        var targetPath = "~/modules/" + file.name;
        var zipDirStr = "&zip=~/modules/" + file.name.split('.')[0];

        $.ajax({
            url: baseUrl + '/api/file/upload?path=' + targetPath + zipDirStr,
            type: 'POST', cache: false, data: formData,
            processData: false, contentType: false,
            xhr: function () {
                var xhr = new window.XMLHttpRequest();
                xhr.upload.addEventListener('progress', function (evt) {
                    if (evt.lengthComputable) {
                        $progressBar.css('width', Math.round((evt.loaded / evt.total) * 100) + '%');
                    }
                }, false);
                return xhr;
            }
        }).done(function (res) {
            if (res.code === 1) { showToast('上传成功', '项目包已成功导入', 'success'); loadModels(); }
            else { showToast('上传失败', res.msg || '文件上传失败', 'error'); }
        }).fail(function () {
            showWarningModal('上传失败', '文件上传过程中发生错误。', '请检查网络或文件后重试。', '好的', function () { });
        }).always(function () {
            $uploadBtn.prop('disabled', false);
            $progressBar.hide().css('width', '0%');
            $uploadText.show(); $uploadIcon.show();
        });
    }

    // 拖拽上传
    (function initDragAndDropUpload() {
        var dropZone = document.body;

        ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(function(ev) {
            dropZone.addEventListener(ev, function(e) { e.preventDefault(); e.stopPropagation(); }, false);
        });

        ['dragenter', 'dragover'].forEach(function(ev) {
            dropZone.addEventListener(ev, function() {
                var ov = document.getElementById('drag_overlay');
                if (ov) ov.classList.add('active');
            }, false);
        });

        ['dragleave', 'drop'].forEach(function(ev) {
            dropZone.addEventListener(ev, function() {
                var ov = document.getElementById('drag_overlay');
                if (ov) ov.classList.remove('active');
            }, false);
        });

        dropZone.addEventListener('drop', function(e) {
            var files = e.dataTransfer.files;
            if (files.length > 0) {
                var file = files[0];
                var lowerName = file.name.toLowerCase();
                if (!lowerName.endsWith('.ias')) {
                    showWarningModal('文件类型错误', '只能上传 .ias 格式的项目包', '请选择正确的文件格式。', '好的', function () { });
                    return;
                }
                directUploadFile(file);
            }
        }, false);
    })();

    loadModels();
});

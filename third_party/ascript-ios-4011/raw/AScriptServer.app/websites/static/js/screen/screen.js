// screen.js (refactored for transform-based img_view.js)

var image = document.getElementById('img_preview');
var img_deleft_dom;
const uploadDir = "~/data/screenshot/upload/"

var source_path = null;
var gp_path = null;

var gpobj = undefined;
var image_list_res = undefined;
var image_list_max_show = 5;

var is_imgcon_mouse_down = false;
var is_iframecon_mouse_down = false;

function setCaptureLoading(loading) {
    var icon = document.getElementById('capture_icon');
    if (!icon) return;
    if (loading) {
        icon.className = 'spinner-border spinner-border-sm';
        icon.style.cssText = 'width:16px; height:16px; border-width:2px;';
    } else {
        icon.className = 'bi bi-camera';
        icon.style.cssText = '';
    }
}

$(document).ready(function () {
    gpapi.strack.load()
    clearGpImage()
    getImgList(true)
    initImgLogic()
    $('[data-toggle="tooltip"]').tooltip()
    init_as_moduls()
    dragChangeContainer()
});


function dragChangeContainer(){
    var src_posi_Y = 0, src_posi_X = 0, dest_posi_Y = 0, dest_posi_X = 0, move_Y = 0, destHeight = 0, destWidth = 0, moveed = false, right = 0, bottom = 0, consleHeight,height =0;

    $(".touch_slide")
      .mousedown(function (e) {
        is_imgcon_mouse_down = true;
        src_posi_Y = e.pageY;
        src_posi_X = e.pageX;
        right = $(".screen-img-container").width()
    });

    $(".gp_touch_bar")
      .mousedown(function (e) {
        is_iframecon_mouse_down = true;
        src_posi_Y = e.pageY;
        src_posi_X = e.pageX;
        height = $(".coder-iframe").height()
    });

    $(document).bind("click mouseup", function (e) {
      if (is_imgcon_mouse_down) {
        is_imgcon_mouse_down = false;
        moveed = false;
      }

      if (is_iframecon_mouse_down) {
        is_iframecon_mouse_down = false;
        moveed = false;
      }
    })
      .mousemove(function (e) {

        if (is_imgcon_mouse_down) {
          
          dest_posi_Y = e.pageY;
          dest_posi_X = e.pageX;
          move_X = dest_posi_X - src_posi_X;
          move_Y = dest_posi_Y - src_posi_Y;

          if (right + move_X > 20) {
            $(".screen-img-container").width(right + move_X + "px");
          }

          moveed = true;
          e.preventDefault();
        }

        if (is_iframecon_mouse_down) {
          
            dest_posi_Y = e.pageY;
            dest_posi_X = e.pageX;
            move_X = dest_posi_X - src_posi_X;
            move_Y = dest_posi_Y - src_posi_Y;
  
            if (height + move_Y > 20) {
              $(".coder-iframe").height(height + move_Y + "px");
            }
  
            moveed = true;
            e.preventDefault();
          }
      });
}

function clearGpImage() {
    $.ajax({
        url: `${baseUrl}/api/gp/image/clear`,
        type: 'get',
        data: {},
        async: true,
        success: function (res) {},
        error: function (err) {
            setCaptureLoading(false);
            alert(err)
        }
    })
}

function initImgLogic() {
    image = document.getElementById('img_preview');

    // Image load is now handled by img_view.js (img.onload)
    // Just hide loading spinner here as a fallback
    $("#img_preview").on('load', function () {
        setCaptureLoading(false);
    })

    $("#toolbar_img_delall").click(function (e) {
        $("#toolbar_img_delall_loading").show()
        $.ajax({
            url: `${baseUrl}/api/file/remove`,
            type: 'get',
            data: { path: "~/data/screenshot/" },
            async: true,
            success: function (res) {
                $(".screen-img-list").empty();
                $(".imglist_size").text(0);
                $("#toolbar_img_delall_loading").hide()
            },
            error: function (err) {
                alert('删除异常')
            }
        })
    });

    $("#toolbar_img_capture").click(function (e) {
        getImgList(true);
    });

    $("#toolbar_img_upload").click(function (e) {
        uploadFile(uploadDir);
    });

    $("#coder-board-reset").click(function () {
        gpapi.strack.clear()
        setCaptureLoading(true);
        gp_path = source_path
        showImg(source_path)
    })

    $("#coder-board-result").click(function () {
        if (gpapi.strack.result) {
            alert(JSON.stringify(gpapi.strack.result, null, 2))
        } else {
            alert("没有结果,是否有任务处理?")
        }
    })

    $("#toolbar_mask_clear").click(function () {
        gpapi.marks.point.clear()
        gpapi.marks.rect.clear()
    })

    $("#btn_strack_reset").click(function () {
        gpapi.strack.clear()
        gpapi.marks.point.clear()
        gpapi.marks.rect.clear()
    })

    // header_color_current click to copy
    $("#header_color_current").click(function () {
        var text = $(this).text();
        if (text) api_sys_copy(text);
    })

    $("#gp_export_name").on("input", function (e) {
        var name = $("#gp_export_name").val().trim()
        api_strack_genor_code(name)
    })

    $("#btn_strack_export").click(function () {
        $("#gp_export_name").val(gpapi.strack.info.gpname)
        api_strack_genor_code(gpapi.strack.info.gpname)
        $('#gp_export').modal('show')

        var init_file_path = gpapi.strack.info.path + "/__init__.py"
        gpapi.file.read(init_file_path, function (res) {
            $("#gp_module_code").val(res)
        })
    })

    $("#gp_export_submitf").click(function () {
        var activeTab_id = $('.nav-item .active').attr("id");
        if (activeTab_id === "e_pg") {
            var path = gpapi.module.current.path;
            var name = $("#gp_export_name").val().trim()
            $("#gp_export").modal("hide")
            api_sys_copy_form($("#gp_export_code").val(), "gp_export_code")
            gpapi.strack.export(path, name)
        } else {
            var path = gpapi.module.current.path+"/res";
            var s_path = gpapi.strack.info.path+"/res"
            api_sys_copy_form($("#gp_module_code").val(), "gp_module_code")
            $("#gp_export_submitf_loading").show()
            gpapi.file.copy(s_path,path,function(e){
                $("#gp_export_submitf_loading").hide()
                $("#gp_export").modal("hide")
            })
        }
    })

    $("#as_alert_close").click(function () {
        $("#as_alert").hide()
    })

    // header_color_current is now plain text, click-to-copy handled above

    $("#gp_test").click(function () {
        $("#gp_test_modal").modal("show")
    })

    $("#gp_test_submit").click(function () {
        var m_name = $("#gp_test_name").val()
        if (m_name.length < 1) {
            alert("请填写文件名")
            return
        }
        $.ajax({
            url: `${baseUrl}/api/gp/test`,
            type: 'post',
            data: { name: m_name },
            async: true,
            success: function (res) {
                if (res.code == 1) {
                    get_gpplug_list()
                    $("#gp_test_modal").modal("hide")
                } else {
                    alert(res.msg)
                }
            },
            error: function (err) {
                alert(err)
            }
        })
    })

    $("#toolbar_eraser_wipe").click(function () {
        var path = gp_path;
        var rect = JSON.stringify(api_get_rect())
        $.ajax({
            url: `${baseUrl}/api/gp/img/wipe`,
            type: 'post',
            data: { path: path, rect: rect },
            async: true,
            success: function (res) {
                if (res.code == 1) {
                    showImg(path)
                    if (gpframe && gpframe.contentWindow && gpframe.contentWindow.on_wipe) {
                        gpframe.contentWindow.on_wipe()
                    }
                }
            },
            error: function (err) {
                setCaptureLoading(false);
                alert(err)
            }
        })
    });

    // Key focus hint removed - new system handles keyboard natively
}

function getImgList(cap) {
    $(".screen-img-list").empty();
    setCaptureLoading(true);
    $.ajax({
        url: `${baseUrl}/api/tool/screen/capturelist?capture=${cap}`,
        type: 'get',
        data: {},
        async: true,
        success: function (res) {
            image_list_res = res;
            if (res.data.length > 0) {
                var item = res.data[0]
                source_path = item.path;
                gpapi.strack.run(on_strack_run_result);
            }
            fill_imagelist_items(res)
            $(".imglist_size").text(res.data.length);
        },
        error: function (err) {
            setCaptureLoading(false);
            alert(err)
        }
    })
}

// Lazy load observer for gallery thumbnails
var galleryObserver = null;

function initGalleryObserver() {
    if (galleryObserver) galleryObserver.disconnect();
    galleryObserver = new IntersectionObserver(function(entries) {
        entries.forEach(function(entry) {
            if (entry.isIntersecting) {
                var img = entry.target;
                var src = img.getAttribute('data-src');
                if (src) {
                    img.src = src;
                    img.removeAttribute('data-src');
                }
                galleryObserver.unobserve(img);
            }
        });
    }, {
        root: document.querySelector('.screen-img-list'),
        rootMargin: '200px'
    });
}

function fill_imagelist_items(res) {
    $(".screen-img-list").empty();
    initGalleryObserver();
    if (res.data.length > 0) {
        for (var i = 0; i < res.data.length; i++) {
            (function(item) {
                var wrapper = $('<div class="screen-img-item-wrapper"></div>');
                var card = $('<div class="img-card"></div>');
                var imgEl = $('<img class="img-content">');
                // Don't load immediately — store URL in data-src for lazy loading
                imgEl.attr("data-src", api_file_picture_url(item.path, { maxheight: 200 }));
                var nameDiv = $('<div class="img-name"></div>').text(item.name);
                var delBtn = $('<button class="btn-del" title="删除"></button>');
                delBtn.html('<i class="bi bi-trash3"></i>');
                delBtn.click(function(e) {
                    e.stopPropagation();
                    $.ajax({
                        url: `${baseUrl}/api/file/remove`,
                        type: 'get',
                        data: { path: item.path },
                        success: function() {
                            wrapper.remove();
                            $(".imglist_size").text($(".screen-img-list").children().length);
                        }
                    });
                });
                card.append(imgEl, nameDiv, delBtn);
                card.click(function() {
                    source_path = item.path;
                    gpapi.strack.run(on_strack_run_result);
                    closeGallery();
                });
                wrapper.append(card);
                $(".screen-img-list").append(wrapper);
                galleryObserver.observe(imgEl[0]);
            })(res.data[i]);
        }
    }
    $(".imglist_size").text(res.data.length);
}

function openGallery() {
    var $gallery = $('#imageGallery');
    if (!$gallery.hasClass('d-none')) {
        closeGallery();
        return;
    }
    $gallery.removeClass('d-none');
}

function closeGallery() {
    $('#imageGallery').addClass('d-none');
}

// Close gallery on outside click
$(document).on('mousedown', function(e) {
    var $gallery = $('#imageGallery');
    if (!$gallery.hasClass('d-none')) {
        if (!$gallery.is(e.target) && $gallery.has(e.target).length === 0) {
            var $triggerBtn = $('.vsc-tab-action');
            if (!$triggerBtn.is(e.target) && $triggerBtn.has(e.target).length === 0) {
                closeGallery();
            }
        }
    }
});

// Esc toggle gallery
$(document).on('keydown', function(e) {
    if (e.key === 'Escape') {
        if (!$('#imageGallery').hasClass('d-none')) {
            closeGallery();
        } else {
            openGallery();
        }
    }
});

// showImg is now in img_view.js

// Old image list logic removed - gallery panel replaces it

function uploadFile(p) {
    var $fileInput = $("#fileupload");
    $fileInput.off('change.screenUpload').on('change.screenUpload', function (e) {
        setCaptureLoading(true);
        if (this.files.length >= 1) {
            var formData = new FormData();
            var file = this.files[0];
            var fName = file.name;
            var targetPath = uploadDir + fName;
            formData.append("data", file);
            $.ajax({
                url: baseUrl + '/api/file/upload?path=' + encodeURIComponent(targetPath),
                type: 'POST',
                cache: false,
                data: formData,
                processData: false,
                contentType: false
            }).done(function (res) {
                showImg(targetPath);
                setCaptureLoading(false);
            }).fail(function (res) {
                alert("上传失败")
                setCaptureLoading(false);
            });
        } else {
            setCaptureLoading(false);
        }
    });
    $fileInput.val('');
    $fileInput.trigger('click');
}

// Keyboard color pick is now in img_view.js

function init_as_moduls() {
    gpapi.module.get_all(function (data) {
        $(".as_modules").empty();
        data.data.forEach(function (e, index) {
            if (index == 0) {
                gpapi.module.current = e
            }
            var item = $(`<option value="${index}">${e.name}</option>`);
            $(".as_modules").append(item);
        });
        gpapi.module.all = data.data;
    })

    $(".as_modules").change(function () {
        gpapi.module.current = gpapi.module.all[Number($(this).val())];
    })
}

// ==================== 拖拽上传图片 ====================

(function() {
    var container = document.querySelector('.screen-img-container');
    if (!container) return;

    var overlay = document.getElementById('drop_overlay');
    var progressWrap = document.getElementById('upload_progress');
    var progressBarInner = document.getElementById('upload_progress_bar');
    var progressText = document.getElementById('upload_progress_text');
    var dragCounter = 0;

    container.addEventListener('dragenter', function(e) {
        e.preventDefault();
        e.stopPropagation();
        dragCounter++;
        if (overlay) overlay.style.display = 'flex';
    });

    container.addEventListener('dragover', function(e) {
        e.preventDefault();
        e.stopPropagation();
    });

    container.addEventListener('dragleave', function(e) {
        e.preventDefault();
        e.stopPropagation();
        dragCounter--;
        if (dragCounter <= 0) {
            dragCounter = 0;
            if (overlay) overlay.style.display = 'none';
        }
    });

    container.addEventListener('drop', function(e) {
        e.preventDefault();
        e.stopPropagation();
        dragCounter = 0;
        if (overlay) overlay.style.display = 'none';

        var files = e.dataTransfer.files;
        if (!files || files.length === 0) return;

        var imageFiles = [];
        for (var i = 0; i < files.length; i++) {
            if (files[i].type.startsWith('image/')) {
                imageFiles.push(files[i]);
            }
        }
        if (imageFiles.length === 0) return;

        // 显示进度
        if (progressWrap) progressWrap.style.display = '';
        if (progressBarInner) progressBarInner.style.width = '0%';
        if (progressText) progressText.textContent = '上传中 0/' + imageFiles.length;

        var uploaded = 0;
        var total = imageFiles.length;

        for (var i = 0; i < imageFiles.length; i++) {
            (function(file) {
                var formData = new FormData();
                formData.append('data', file);
                var targetPath = uploadDir + file.name;

                $.ajax({
                    url: baseUrl + '/api/file/upload?path=' + encodeURIComponent(targetPath),
                    type: 'POST',
                    data: formData,
                    processData: false,
                    contentType: false,
                    success: function() {
                        uploaded++;
                        if (progressBarInner) progressBarInner.style.width = Math.round(uploaded / total * 100) + '%';
                        if (progressText) progressText.textContent = '上传中 ' + uploaded + '/' + total;
                        showImg(targetPath);
                        if (uploaded >= total) {
                            if (progressText) progressText.textContent = '完成 ' + total + ' 张';
                            setTimeout(function() { if (progressWrap) progressWrap.style.display = 'none'; }, 1500);
                        }
                    },
                    error: function() {
                        uploaded++;
                        if (progressText) progressText.textContent = uploaded + '/' + total + ' (有失败)';
                        if (uploaded >= total) {
                            setTimeout(function() { if (progressWrap) progressWrap.style.display = 'none'; }, 2000);
                        }
                    }
                });
            })(imageFiles[i]);
        }
    });
})();

function delect_gptest_module(m_name) {
    $.ajax({
        url: `${baseUrl}/api/gp/test/remove`,
        type: 'post',
        data: { name: m_name },
        async: true,
        success: function (res) {
            if (res.code == 1) {} else {
                alert(res.msg)
            }
        },
        error: function (err) {
            alert(err)
        }
    })
}

/**
 * 递归遍历文件树 (这是一个辅助函数，需要放在你的脚本中)
 * @param {FileSystemEntry} entry - 文件或目录条目
 * @param {string} path - 当前的相对路径
 * @returns {Promise<Array<File>>} - 一个解析为文件对象数组的Promise
 */
function traverseFileTree(entry, path) {
    return new Promise(resolve => {
        if (entry.isFile) {
            // 如果是文件
            entry.file(file => {
                // 给文件对象添加一个自定义的 fullPath 属性
                file.fullPath = path + file.name;
                resolve([file]); // 以数组形式返回这个文件
            });
        } else if (entry.isDirectory) {
            // 如果是目录
            const dirReader = entry.createReader();
            let allEntries = [];

            const readEntries = () => {
                dirReader.readEntries(entries => {
                    if (entries.length === 0) {
                        // 目录读取完毕，现在递归处理所有子条目
                        Promise.all(
                            allEntries.map(e => traverseFileTree(e, path + entry.name + '/'))
                        ).then(fileLists => {
                            // 将所有子目录返回的文件列表展平成一个数组
                            resolve([].concat.apply([], fileLists));
                        });
                    } else {
                        // 还有条目，继续读取
                        allEntries.push(...entries);
                        readEntries();
                    }
                });
            };
            readEntries();
        } else {
            // 既不是文件也不是目录（如符号链接等），直接返回空数组
            resolve([]);
        }
    });
}

// $(document).ready(function () {
//     const fileContainer = $('#module_files');
//     let dragCounter = 0;
//     let currentDragTargetLi = null; // 用于存储当前高亮的目标LI

//     // 函数：根据一个元素，查找它代表的文件夹LI
//     function findTargetFolderLi(element) {
//         const startElement = $(element);
//         const closestLi = startElement.closest('li.collapsable, li.file');

//         if (closestLi.length > 0) {
//             if (closestLi.hasClass('collapsable')) {
//                 return closestLi;
//             } else if (closestLi.hasClass('file')) {
//                 return closestLi.parent('ul').parent('li.collapsable');
//             }
//         }
        
//         if (startElement.hasClass('folder')) {
//             return startElement.closest('li.collapsable');
//         }

//         return null;
//     }

//     // 1. 拖拽进入
//     fileContainer.on('dragenter', function (e) {
//         e.preventDefault();
//         e.stopPropagation();
//         dragCounter++;
//     });

//     // 2. 拖拽悬停 (处理LI高亮)
//     fileContainer.on('dragover', function (e) {
//         e.preventDefault();
//         e.stopPropagation();

//         const targetLi = findTargetFolderLi(e.target);

//         if (targetLi && (!currentDragTargetLi || targetLi[0] !== currentDragTargetLi[0])) {
//             if (currentDragTargetLi) {
//                 currentDragTargetLi.removeClass('drag-target-hover');
//             }
//             targetLi.addClass('drag-target-hover');
//             currentDragTargetLi = targetLi;
//         } else if (!targetLi && currentDragTargetLi) {
//             currentDragTargetLi.removeClass('drag-target-hover');
//             currentDragTargetLi = null;
//         }
//     });

//     // 3. 拖拽离开
//     fileContainer.on('dragleave', function (e) {
//         e.preventDefault();
//         e.stopPropagation();
//         dragCounter--;
//         if (dragCounter === 0) {
//             if (currentDragTargetLi) {
//                 currentDragTargetLi.removeClass('drag-target-hover');
//                 currentDragTargetLi = null;
//             }
//         }
//     });

//     // 4. 放置（Drop）- 结合了特定目录和根目录回退逻辑
//     fileContainer.on('drop', function (e) {
//         e.preventDefault();
//         e.stopPropagation();
        
//         // --- 清理工作 ---
//         dragCounter = 0;
//         if (currentDragTargetLi) {
//             currentDragTargetLi.removeClass('drag-target-hover');
//         }
        
//         let targetPath = null;
        
//         // --- 核心逻辑：判断上传路径 ---
//         if (currentDragTargetLi) {
//             // Case 1: 用户拖拽到了一个明确的文件夹上
//             targetPath = currentDragTargetLi.find('span.folder').attr('path');
//             console.log(`检测到明确目标，将上传到: ${targetPath}`);
//         } else {
//             // Case 2 (Fallback): 用户拖拽到了空白区域，回退到根目录
//             console.log("未拖拽到具体目录，尝试上传到根目录...");
            
//             // 查找树中的第一个文件夹作为参考点来确定根目录
//             const firstFolderSpan = fileContainer.find('li.collapsable:first span.folder[path]');
            
//             if (firstFolderSpan.length > 0) {
//                 const anyFolderPath = firstFolderSpan.attr('path');
//                 // 这是一个基于你路径结构（/a/b/c/）的推断，获取其父目录作为根
//                 // 例如从 "/storage/emulated/0/airscript/model/res/img/" 得到 "/storage/emulated/0/airscript/model/res/"
//                 // 你可以根据你的实际根目录结构调整这里的逻辑
//                 const pathParts = anyFolderPath.replace(/\/$/, '').split('/'); // 移除末尾斜杠再分割
//                 pathParts.pop(); // 移除最后一部分 (e.g., 'img')
//                 targetPath = pathParts.join('/') + '/';
                
//                 // 如果根目录就是'/'，上面的逻辑可能会出错，可以加个判断
//                 if (targetPath === '//') targetPath = '/';

//                 console.log(`根目录被确定为: ${targetPath}`);
//             }
//         }
        
//         // --- 重置状态 ---
//         currentDragTargetLi = null; 
        
//         // --- 后续上传逻辑 ---
//         if (targetPath !== null) { // 检查是否为null，因为空字符串''也可能是有效路径
//             const files = e.originalEvent.dataTransfer.files;
//             if (files.length > 0) {
//                 const formData = new FormData();
//                 formData.append('targetPath', targetPath);
//                 for (let i = 0; i < files.length; i++) {
//                     formData.append(files[i].name, files[i]);
//                 }
//                 // uploadFiles(formData);


//                 uploadFileProgress(formData, {
//                     onStart: function() {
//                         console.log("上传开始...");
//                         $("#upload_progress").show();
//                         $("#upload_progress").text("开始上传");
//                         // progressBarFill.css('width', '0%').removeClass('bg-success bg-danger').addClass('bg-primary'); // 使用Bootstrap颜色类举例
//                         // progressText.text('开始上传: ' + fName);
//                         // progressContainer.show();
//                     },
                
//                     onProgress: function(percent) {
//                         console.log(`上传进度: ${percent}%`);
//                         $("#upload_progress").text(`${percent}%`);
//                         // progressBarFill.css('width', percent + '%');
//                         // progressText.text(`上传中... ${percent}%`);
//                     },
                
//                     onSuccess: function(response) {
//                         console.log("上传成功!", response);
//                         if(response.code !== 1) {
//                             alert("上传失败: " + response.msg);
//                             return;
//                         }else{
//                             $("#upload_progress").text(`上传完成`);
//                             init_module_filelist(getUrlParam("module"));
//                         }



//                         // progressBarFill.css('width', '100%').removeClass('bg-primary').addClass('bg-success'); // 变绿色
//                         // progressText.text('上传完成!');
                        
//                         // 1.5秒后隐藏进度条
//                         setTimeout(function() {
//                             $("#upload_progress").fadeOut();
//                         }, 1000);
                
//                         // 在这里执行你原来的成功回调逻辑，比如刷新文件列表
//                         // if(callback) { callback(); }
//                     },
                
//                     onError: function(error) {
//                         console.error("上传失败:", error);
//                         // progressBarFill.css('width', '100%').removeClass('bg-primary').addClass('bg-danger'); // 变红色
//                         // progressText.text('上传失败: ' + error);
                        
//                         // // 3秒后隐藏进度条
//                         // setTimeout(function() {
//                         //     progressContainer.fadeOut();
//                         // }, 3000);
                
//                         alert("上传失败: " + error);
//                     }
//                 });

//                 // uploadFile($("#fileupload"),targetPath,function(){
//                 //     init_module_filelist(modelObj.name);
//                 // })
//             }
//         } else {
//             alert('上传失败：无法确定目标目录，也未能找到根目录。');
//             console.error('无法确定上传路径');
//         }
//     });
// })

$(document).ready(function () {
    const fileContainer = $('#con_moudule_files');
    let dragCounter = 0;
    let currentDragTargetLi = null; // 用于存储当前高亮的目标LI

    // 函数：根据一个元素，查找它代表的文件夹LI
    function findTargetFolderLi(element) {
        const startElement = $(element);
        const closestLi = startElement.closest('li.collapsable, li.file');

        if (closestLi.length > 0) {
            if (closestLi.hasClass('collapsable')) {
                return closestLi;
            } else if (closestLi.hasClass('file')) {
                return closestLi.parent('ul').parent('li.collapsable');
            }
        }
        
        if (startElement.hasClass('folder')) {
            return startElement.closest('li.collapsable');
        }

        return null;
    }

    // 1. 拖拽进入
    fileContainer.on('dragenter', function (e) {
        e.preventDefault();
        e.stopPropagation();
        dragCounter++;
        fileContainer.addClass('drag-over');
    });

    // 2. 拖拽悬停 (处理LI高亮)
    fileContainer.on('dragover', function (e) {
        e.preventDefault();
        e.stopPropagation();

        const targetLi = findTargetFolderLi(e.target);

        if (targetLi && (!currentDragTargetLi || targetLi[0] !== currentDragTargetLi[0])) {
            if (currentDragTargetLi) {
                currentDragTargetLi.removeClass('drag-target-hover');
            }
            targetLi.addClass('drag-target-hover');
            currentDragTargetLi = targetLi;
        } else if (!targetLi && currentDragTargetLi) {
            currentDragTargetLi.removeClass('drag-target-hover');
            currentDragTargetLi = null;
        }
    });

    // 3. 拖拽离开
    fileContainer.on('dragleave', function (e) {
        e.preventDefault();
        e.stopPropagation();
        dragCounter--;
        if (dragCounter === 0) {
            fileContainer.removeClass('drag-over');
            if (currentDragTargetLi) {
                currentDragTargetLi.removeClass('drag-target-hover');
                currentDragTargetLi = null;
            }
        }
    });

    // 4. 放置（Drop）- 结合了特定目录和根目录回退逻辑
    fileContainer.on('drop', function (e) {
        e.preventDefault();
        e.stopPropagation();
        
        // --- 清理工作 ---
        dragCounter = 0;
        fileContainer.removeClass('drag-over');
        if (currentDragTargetLi) {
            currentDragTargetLi.removeClass('drag-target-hover');
        }
        
        let targetPath = null;
        
        // --- 核心逻辑：判断上传路径 ---
        if (currentDragTargetLi) {
            // Case 1: 用户拖拽到了一个明确的文件夹上
            targetPath = currentDragTargetLi.find('span.folder').attr('path');
            // path 属性不带末尾 /，补上
            if (targetPath && !targetPath.endsWith('/')) targetPath += '/';
            console.log(`检测到明确目标，将上传到: ${targetPath}`);
        } else {
            // Case 2 (Fallback): 用户拖拽到了空白区域，回退到项目根目录
            // modelObj.path 是 Java 端返回的项目根绝对路径，最可靠
            if (typeof modelObj !== 'undefined' && modelObj && modelObj.path) {
                targetPath = modelObj.path;
                if (!targetPath.endsWith('/')) targetPath += '/';
                console.log(`上传到项目根目录: ${targetPath}`);
            } else {
                console.log("未拖拽到具体目录，尝试从文件树推断根目录...");
                const firstFolderSpan = fileContainer.find('li.collapsable:first span.folder[path]');
                if (firstFolderSpan.length > 0) {
                    const anyFolderPath = firstFolderSpan.attr('path');
                    const pathParts = anyFolderPath.replace(/\/$/, '').split('/');
                    pathParts.pop();
                    targetPath = pathParts.join('/') + '/';
                    if (targetPath === '//') targetPath = '/';
                    console.log(`根目录被确定为: ${targetPath}`);
                }
            }
        }
        
        // --- 重置状态 ---
        currentDragTargetLi = null; 
        
        // --- 后续上传逻辑 ---
        if (targetPath !== null) {
            // ------------------- 开始新的文件夹处理逻辑 -------------------
        
            console.log("检测到拖放操作，开始处理...");
            const items = e.originalEvent.dataTransfer.items;
            
            // 创建一个Promise数组，用于异步处理所有拖入的条目
            const promises = [];
        
            for (let i = 0; i < items.length; i++) {
                const entry = items[i].webkitGetAsEntry();
                if (entry) {
                    // 对每个拖入的条目（文件或文件夹）启动递归遍历
                    promises.push(traverseFileTree(entry, ''));
                }
            }
        
            // 等待所有的文件和文件夹都被异步遍历完毕
            Promise.all(promises).then(fileLists => {
                // fileLists 是一个二维数组，如 [[file1, file2], [file3]]，需要展平
                const allFiles = [].concat.apply([], fileLists);
        
                if (allFiles.length > 0) {
                    console.log(`遍历完成，共找到 ${allFiles.length} 个文件。`);
                    console.log("文件列表:", allFiles);
        
                    // --- 文件收集完毕，现在构建 FormData 并上传 ---
                    const formData = new FormData();

                    // 将目标基础目录添加到 FormData
                    // 不要 encodeURIComponent：multipart form 不是 URL，后端直接读取原始值
                    formData.append('targetPath', targetPath);

                    // 遍历所有找到的文件，添加到 FormData
                    allFiles.forEach(file => {
                        // 第一个参数 'files' 是固定的字段名
                        // 第二个参数 file 是文件本身
                        // 第三个参数 file.fullPath 是相对路径，后端用它创建目录结构
                        formData.append('files', file, file.fullPath);
                    });
        
                    // --- 调用你现有的带进度的上传函数 ---
                    uploadFileProgress(formData, {
                        onStart: function() {
                            console.log("上传开始...");
                            $("#upload_progress").show().text("开始上传...");
                        },
                        onProgress: function(percent) {
                            console.log(`上传进度: ${percent}%`);
                            $("#upload_progress").text(`上传中... ${percent}%`);
                        },
                        onSuccess: function(response) {
                            console.log("上传成功!", response);
                            
                            // 假设你的后端返回 { code: 1, msg: '...' } 格式
                            if(response && response.code === 1) {
                                $("#upload_progress").text(`上传完成`);
                                // 刷新文件列表
                                init_module_filelist(getUrlParam("module"));
                            } else {
                                const errorMessage = response ? response.msg : "未知错误";
                                $("#upload_progress").text(`上传失败: ${errorMessage}`);
                                alert("上传失败: " + errorMessage);
                            }
        
                            setTimeout(function() {
                                $("#upload_progress").fadeOut();
                            }, 2000); // 留出时间给用户看结果
                        },
                        onError: function(error) {
                            console.error("上传失败:", error);
                            $("#upload_progress").text(`上传失败: ${error}`);
                            alert("上传失败: " + error);
                            setTimeout(function() {
                                $("#upload_progress").fadeOut();
                            }, 2000);
                        }
                    });
        
                } else {
                    alert('拖拽的项目中没有找到任何可上传的文件。');
                }
            });
        
        } else {
            alert('上传失败：无法确定目标目录，也未能找到根目录。');
            console.error('无法确定上传路径');
        }
    });
})
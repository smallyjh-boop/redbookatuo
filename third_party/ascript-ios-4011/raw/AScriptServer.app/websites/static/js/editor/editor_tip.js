// function editor_tip(editor) {

//     // ... 你的 onKeyDown 快捷键逻辑保持不变 ...

//     /**
//      * 注册代码补全提示服务 (Completion Provider)
//      */
//     monaco.languages.registerCompletionItemProvider('python', {
//         triggerCharacters: ['.'],

//         /**
//          * 提供补全项的核心函数
//          * @param {monaco.editor.ITextModel} model - 当前文本模型
//          * @param {monaco.Position} position - 当前光标位置
//          * @returns {Promise<monaco.languages.CompletionList>}
//          */
//         provideCompletionItems: async function(model, position) {
            
//             // ==================【关键修复】==================
//             // 获取当前光标位置前的 "单词" 信息。
//             // 例如，如果文本是 "import o", 光标在 o 后面, word 会是 { word: 'o', startColumn: 8, endColumn: 9 }
//             const word = model.getWordUntilPosition(position);

//             // 根据单词信息创建一个替换范围 (Range)。
//             // 这个 range 会告诉 Monaco，当用户接受建议时，应该用 insertText 替换掉这个范围内的文本。
//             const range = {
//                 startLineNumber: position.lineNumber,
//                 endLineNumber: position.lineNumber,
//                 startColumn: word.startColumn,
//                 endColumn: word.endColumn,
//             };
//             // ===============================================

//             const source = model.getValue();
//             const line = position.lineNumber;
//             const column = position.column;

//             try {
//                 const response = await $.post(`${baseUrl}/api/code/smart`, {
//                     source: source,
//                     line: line,
//                     column: column - 1 
//                 });

//                 // alert(JSON.stringify(response));

//                 if (!response.completes || response.completes.length === 0) {
//                     return { suggestions: [] };
//                 }

//                 // alert(JSON.stringify(response));

//                 // 映射 API 返回的字符串到 Monaco 的 CompletionItem 结构
//                 const suggestions = response.completes.map(item => {
//                     // 建议后端返回更丰富的类型信息，这里先用 Text
//                     let kind = monaco.languages.CompletionItemKind.Text; 
//                     // 简单的判断一下，如果是函数调用，可以给一个不同的图标
//                     // if (item_str.includes('(')) {
//                     //     kind = monaco.languages.CompletionItemKind.Function;
//                     // }

//                     return {
//                         label: item.name,
//                         kind: kind,
//                         insertText: item.insert_text || item.name, // 如果后端没有提供 insert_text，就用 name
//                         // 【重要】应用我们上面计算好的 range
//                         range: range 
//                     };
//                 });

//                 return {
//                     suggestions: suggestions
//                 };

//             } catch (error) {
//                 console.error("Error fetching completions:", error);
//                 return { suggestions: [] };
//             }
//         }
//     });

//     // ... 你的 registerSignatureHelpProvider 逻辑保持不变 ...
//     monaco.languages.registerSignatureHelpProvider('python', {
//         /* ... */
//     });
// }



function editor_tip(editor) {

    // (你的 onKeyDown 快捷键逻辑保持不变)
    editor.onKeyDown(function (e) {
        // ...
    });

    /**
     * 辅助对象：将后端返回的类型字符串映射到 Monaco 编辑器的图标种类
     */
    const kindMap = {
        'function': monaco.languages.CompletionItemKind.Function,
        'class': monaco.languages.CompletionItemKind.Class,
        'variable': monaco.languages.CompletionItemKind.Variable,
        'module': monaco.languages.CompletionItemKind.Module,
        'property': monaco.languages.CompletionItemKind.Property,
        'keyword': monaco.languages.CompletionItemKind.Keyword,
        // 如果后端返回其他类型，可以在这里添加映射
        'default': monaco.languages.CompletionItemKind.Text // 默认图标
    };

    /**
     * 注册代码补全提示服务 (Completion Provider)
     */
    monaco.languages.registerCompletionItemProvider('python', {
        // 当用户输入'.'时，自动触发补全。
        // 用户也可以随时按 Ctrl+Space 手动触发。
        triggerCharacters: ['.'],

        /**
         * 提供补全项的核心函数
         */
        provideCompletionItems: async function(model, position) {
            
            const word = model.getWordUntilPosition(position);
            const range = {
                startLineNumber: position.lineNumber,
                endLineNumber: position.lineNumber,
                startColumn: word.startColumn,
                endColumn: word.endColumn,
            };

            const source = model.getValue();
            const line = position.lineNumber;
            const column = position.column;

            try {
                // 使用 jQuery 的 post 方法，并等待其返回。
                // 注意：由于后端返回的是JSON字符串，我们需要手动解析。
                const response = await $.post(`${baseUrl}/api/code/smart`, {
                    source: source,
                    line: line,
                    column: column -1
                });

                if(response.errors && response.errors.length > 0) {
                    const model = editor.getModel(); 
                    const sourceCode = model.getValue(); // 获取当前编辑器的完整代码
                    const lines = sourceCode.split('\n'); // 将代码分割成行，用于获取行长度

                    // 检查后端响应是否有效
                    if (response.errors && Array.isArray(response.errors) && response.errors.length > 0) {
                        
                        // 使用 .map() 遍历并修复每一个错误对象
                        var mark_errors = response.errors.map(err => {
                            
                            // 从原始错误对象中解构出所有属性
                            let { startLineNumber, startColumn, endLineNumber, endColumn, message, severity } = err;

                            // --- 【核心修复逻辑】 ---
                            // 检查结束列是否无效 (例如为0，或小于等于起始列)
                            // 我们只修复在同一行内的问题，这是最常见的情况
                            if (endLineNumber === startLineNumber && endColumn <= startColumn) {
                                
                                // 获取错误所在行的索引 (数组索引从0开始)
                                const lineIndex = startLineNumber - 1;
                                
                                // 确保行索引在有效范围内
                                if (lineIndex < lines.length) {
                                    // 策略：将结束列设置为该行的末尾
                                    // Monaco 的 endColumn 是包含性的，所以是该行长度 + 1
                                    endColumn = lines[lineIndex].length + 1;
                                } else {
                                    // 备用策略：如果行号越界，就只标记一个字符的宽度
                                    endColumn = startColumn + 1;
                                }
                            }
                            
                            // --- 返回修正后的新对象 ---
                            // 这个新对象将用于构建最终的 markers 数组
                            return {
                                startLineNumber: startLineNumber,
                                startColumn: startColumn,
                                endLineNumber: endLineNumber,
                                endColumn: endColumn, // 这里使用的是可能已被修正的 endColumn
                                message: message || "An unknown error occurred.", // 确保 message 不为空
                                severity: monaco.MarkerSeverity.Error
                            };
                        });

                        // 调试用的 alert，现在它会显示修复后的数据
                        // alert("修正后的错误信息：" + JSON.stringify(mark_errors));

                        // 使用修复后的 mark_errors 数组来设置标记
                        monaco.editor.setModelMarkers(model, "aserror", mark_errors);

                    }
                } else {
                    // 如果没有错误，或者 response.errors 无效，确保清空旧的标记
                    monaco.editor.setModelMarkers(model, "aserror", []);
                }

                // const testMarkers = [
                //     {
                //         startLineNumber: 1,  // 标记第一行
                //         startColumn: 1,      // 从第一个字符开始
                //         endLineNumber: 1,    // 在第一行结束
                //         endColumn: 6,        // 到第六个字符结束 (选中 "hello")
                //         message: "这是一个硬编码的测试错误",
                //         severity: monaco.MarkerSeverity.Error
                //     }
                // ];
            
                // // 3. 直接调用 setModelMarkers
                // monaco.editor.setModelMarkers(model, "122", testMarkers);

        
                
                // 将后端返回的JSON字符串解析为JavaScript对象
                // const response = JSON.parse(responseStr);

                if (!response.completes || response.completes.length === 0) {
                    return { suggestions: [] };
                }



                // 将后端返回的补全项数组，映射为 Monaco 需要的格式
                const suggestions = response.completes.map(item => {
                    
                    // 创建一个基本的建议对象

                    const suggestion = {
                        label: item.name,
                        // 使用 kindMap 将后端类型映射为 Monaco 图标
                        kind: kindMap[item.type] || kindMap['default'],
                        insertText: item.insert_text || item.name,
                        // 使用 sortText 控制排序，'0' 会排在 '1' 前面
                        sortText: item.sort_text, 
                        // 【重要】应用我们计算好的替换范围，解决 prprint 问题
                        range: range 
                    };

                    // =======================【导包逻辑核心】=======================
                    // 如果后端返回了 'required_import' 字段...
                    if (item.required_import) {
                        element = item.required_import;
                        suggestion.additionalTextEdits = [{
                            // 范围：在文件的第一行第一列（即文件顶部）
                            range: new monaco.Range(1, 1, 1, 1),
                            // 文本：插入导入语句和换行符
                            text:"from "+ element.replace(/\.(?!.*\.)/, ' import ') + '\n'
                        }];

                        // (可选，但强烈推荐) 增强用户体验
                        suggestion.detail = `自动导包`; // 在补全项右侧显示的简短提示
                        suggestion.documentation = { // 鼠标悬浮或选中时显示的详细信息
                            value: "添加导包 from "+ element.replace(/\.(?!.*\.)/, ' import ') + '\n'
                        };
                    }
                    // ==============================================================

                    

                    return suggestion;
                });

                return {
                    // inComplete: true 可以在用户继续输入时重新触发补全，对动态提示很有用
                    incomplete: true, 
                    suggestions: suggestions
                };

            } catch (error) {
                console.error("Error fetching or parsing completions:", error);
                return { suggestions: [] };
            }
        }
    });

    // ... 你的 registerSignatureHelpProvider 逻辑应该也使用同样的方式处理JSON ...
    // ... 这里省略，保持不变 ...


    // 假设 baseUrl 已经定义
// const baseUrl = "http://your-backend-server.com";

monaco.languages.registerSignatureHelpProvider('python', {
    signatureHelpTriggerCharacters: ['(', ','],
    signatureHelpRetriggerCharacters: [','],

    provideSignatureHelp: async function(model, position, token, context) {
        const source = model.getValue();
        const line = position.lineNumber;
        const column = position.column;

        try {
            const responseStr = await $.post(`${baseUrl}/api/code/fun/params`, {
                source: source,
                line: line,
                column: column - 1
            });


            // alert(JSON.stringify(responseStr));
            
            const responseData = typeof responseStr === 'string' ? JSON.parse(responseStr) : responseStr;

            if (!responseData || !responseData.name) {
                return null;
            }

            // --- 数据映射部分（与之前相同） ---
            const parameters = responseData.parameters.map(p => {
                let paramLabel = p.name;
                if (p.annotation) {
                    paramLabel += `: ${p.annotation}`;
                }
                if (p.default !== null && p.default !== undefined) {
                    paramLabel += ` = ${p.default}`;
                }
                return {
                    label: paramLabel,
                    documentation: p.description || ''
                };
            });

            const signatureLabel = `${responseData.name}(${parameters.map(p => p.label).join(', ')})`;

            const signatureInfo = {
                label: signatureLabel,
                documentation: responseData.docstring || 'No documentation available.',
                parameters: parameters,
            };

            // --- 【关键修正】计算 activeParameter ---
            let activeParameter = 0;
            // 检查这是否是一次重新触发（例如输入了逗号）
            if (context.isRetrigger && context.activeSignatureHelp) {
                // 如果是，我们以上一次的激活参数为基础
                activeParameter = context.activeSignatureHelp.activeParameter;
                // 如果触发字符是逗号，意味着用户正在输入下一个参数，所以索引+1
                if (context.triggerCharacter === ',') {
                    activeParameter++;
                }
            }
            
            // 安全检查：确保 activeParameter 不会超出参数列表的范围
            if (activeParameter >= parameters.length && parameters.length > 0) {
                activeParameter = parameters.length - 1;
            }


            // 返回最终的 SignatureHelpResult 对象
            return {
                dispose: () => {},
                value: {
                    signatures: [signatureInfo],
                    activeSignature: 0,
                    // 使用我们计算出的新的 activeParameter
                    activeParameter: activeParameter
                }
            };

        } catch (error) {
            console.error("Error fetching signature help:", error);
            return null;
        }
    }
});
}


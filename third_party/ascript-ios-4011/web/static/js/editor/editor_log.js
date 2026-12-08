// ==================== 日志系统 ====================

var _logFilter = { text: '', regex: false, type: 'all' }; // all | i | e
var _logTypeLabels = { all: '全部', i: 'Info', e: 'Error' };
var _logTypeCycle = ['all', 'i', 'e'];

// ---- 日志缓冲：合并 print 多参数产生的碎片消息 ----
var _logBuf = null;   // { type, time, msg, module }
var _logBufTimer = null;
var _pendingNewlines = 0; // 记录待输出的额外空行数
var _LOG_BUF_DELAY = 150; // ms，Android WebView 上消息到达间隔可能较大

function _bufferLog(nstr) {
    var m = JSON.parse(nstr);

    // 如果 msg 包含 '\n' 且不是纯换行，说明 Python 端合并了多次 write
    // 拆开逐段处理，确保换行逻辑正确
    if (m.msg.indexOf('\n') >= 0 && m.msg !== '\n' && m.msg !== '\r\n') {
        var parts = m.msg.split('\n');
        for (var i = 0; i < parts.length; i++) {
            if (parts[i].length > 0) {
                _bufferLog(JSON.stringify({ type: m.type, time: m.time, msg: parts[i], module: m.module || '' }));
            }
            // 每段之后补一个 '\n'（最后一段除外，因为 split 尾部是空字符串）
            if (i < parts.length - 1) {
                _bufferLog(JSON.stringify({ type: m.type, time: m.time, msg: '\n', module: m.module || '' }));
            }
        }
        return;
    }

    // msg 仅为 "\n"：有缓冲则 flush，无缓冲则记录待输出空行
    if (m.msg === '\n' || m.msg === '\r\n') {
        if (_logBuf) {
            _flushLogBuf();
        } else {
            _pendingNewlines++;
        }
        return;
    }
    // 有待输出的空行，先补上
    var prefix = '';
    if (_pendingNewlines > 0) {
        prefix = '\n'.repeat(_pendingNewlines);
        _pendingNewlines = 0;
    }

    if (_logBuf && _logBuf.type === m.type) {
        // 同类型，追加内容
        _logBuf.msg += prefix + m.msg;
    } else {
        // 类型变化或首条，先刷出旧的
        if (_logBuf) _flushLogBuf();
        _logBuf = { type: m.type, time: m.time, msg: prefix + m.msg, module: m.module || '' };
    }
    clearTimeout(_logBufTimer);
    _logBufTimer = setTimeout(_flushLogBuf, _LOG_BUF_DELAY);
}

function _flushLogBuf() {
    clearTimeout(_logBufTimer);
    if (!_logBuf) return;
    var merged = JSON.stringify(_logBuf);
    _logBuf = null;
    addLog(merged);
}

function addLog(nstr) {
    window.clearTimeout(timeoutId);

    // 内存管理：最多保留 500 行
    var container = $("#logcontains");
    var lines = container.children(".log-line");
    if (lines.length > 500) {
        lines.slice(0, lines.length - 400).remove();
    }

    var m = JSON.parse(nstr);
    var msgLines = m.msg.split('\n');

    var hasContent = false;
    for (var i = 0; i < msgLines.length; i++) {
        var text = msgLines[i];
        // 最后一个空元素是 split 产生的尾部，跳过
        if (text.length === 0 && i === msgLines.length - 1) continue;

        // 空行（用户的额外换行）：只输出一个空 div 作为间距，不消耗时间戳
        if (text.length === 0) {
            var emptyLine = $('<div class="log-line log-empty-line"></div>');
            emptyLine.attr('data-type', m.type);
            emptyLine.css('height', '1.2em');
            container.append(emptyLine);
            continue;
        }

        var line = $('<div class="log-line"></div>');
        line.attr('data-type', m.type);
        line.attr('data-text', text);

        // 只在每条消息第一个有内容的行加时间戳
        if (!hasContent) {
            var timeSpan = $('<span class="log-time"></span>');
            timeSpan.text(m.time + ': ');
            line.append(timeSpan);
            hasContent = true;
        }

        // 内容
        var msgSpan = $('<span></span>');
        msgSpan.addClass('log_item_' + m.type);
        msgSpan.text(text);
        line.append(msgSpan);

        container.append(line);
        _applyFilterToLine(line);
    }

    // 处理没有导包的提示
    if (m.msg && m.msg.length > 0) {
        var zz = "^NameError: name '(.*)' is not defined\n$";
        var res = m.msg.match(zz);
        if (res && res.length == 2) {
            importTips.forEach(function(item) {
                if (item.endsWith(res[1])) {
                    var tipMsg = "您是否忘记导包了?  from " + item.replace("." + res[1], "") + " import " + res[1];
                    var tipLine = $('<div class="log-line" data-type="s"></div>');
                    tipLine.attr('data-text', tipMsg);
                    tipLine.append($('<span class="log-time"></span>').text(m.time + ': '));
                    tipLine.append($('<span class="log_item_s"></span>').text(tipMsg));
                    container.append(tipLine);
                    _applyFilterToLine(tipLine);
                }
            });
        }
    }

    // 滚动到底部
    var timestamp = new Date().getTime();
    if (timestamp - lastlogupdateTime > 300) {
        container.scrollTop(container[0].scrollHeight);
        lastlogupdateTime = timestamp;
    } else {
        timeoutId = window.setTimeout(function () {
            container.scrollTop(container[0].scrollHeight);
            lastlogupdateTime = timestamp;
        }, 300);
    }
}

// 对单行应用筛选
function _applyFilterToLine(line) {
    var type = line.attr('data-type');
    var text = line.attr('data-text') || '';

    // 类型筛选
    if (_logFilter.type !== 'all' && type !== _logFilter.type) {
        line.addClass('log-line-hidden');
        return;
    }

    // 文本筛选
    if (_logFilter.text.length > 0) {
        var matched = false;
        if (_logFilter.regex) {
            try {
                var re = new RegExp(_logFilter.text, 'i');
                matched = re.test(text);
            } catch (e) {
                matched = false;
            }
        } else {
            matched = text.toLowerCase().indexOf(_logFilter.text.toLowerCase()) >= 0;
        }

        if (!matched) {
            line.addClass('log-line-hidden');
        } else {
            line.removeClass('log-line-hidden');
            _highlightLine(line);
        }
    } else {
        line.removeClass('log-line-hidden');
    }
}

// 高亮匹配文本
function _highlightLine(line) {
    if (_logFilter.text.length === 0) return;

    var msgSpan = line.children('.log_item_i, .log_item_e, .log_item_s').last();
    if (msgSpan.length === 0) return;

    var origText = line.attr('data-text') || '';
    var pattern;
    try {
        if (_logFilter.regex) {
            pattern = new RegExp('(' + _logFilter.text + ')', 'gi');
        } else {
            var escaped = _logFilter.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            pattern = new RegExp('(' + escaped + ')', 'gi');
        }
    } catch (e) { return; }

    var html = origText.replace(/[&<>"']/g, function(c) {
        return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];
    });
    html = html.replace(pattern, '<span class="log-filter-highlight">$1</span>');
    msgSpan.html(html);
}

// 全量重新筛选
function filterLog() {
    var container = $("#logcontains");
    var lines = container.children(".log-line");
    var visibleCount = 0;
    var totalCount = lines.length;

    lines.each(function () {
        var line = $(this);
        var type = line.attr('data-type');
        var text = line.attr('data-text') || '';

        // 先清除高亮，恢复原文
        var msgSpan = line.children('.log_item_i, .log_item_e, .log_item_s').last();
        if (msgSpan.length > 0) {
            msgSpan.text(line.attr('data-text') || '');
        }

        var show = true;

        // 类型筛选
        if (_logFilter.type !== 'all' && type !== _logFilter.type) {
            show = false;
        }

        // 文本筛选
        if (show && _logFilter.text.length > 0) {
            if (_logFilter.regex) {
                try {
                    var re = new RegExp(_logFilter.text, 'i');
                    show = re.test(text);
                } catch (e) {
                    show = false;
                }
            } else {
                show = text.toLowerCase().indexOf(_logFilter.text.toLowerCase()) >= 0;
            }
        }

        if (show) {
            line.removeClass('log-line-hidden');
            if (_logFilter.text.length > 0) _highlightLine(line);
            visibleCount++;
        } else {
            line.addClass('log-line-hidden');
        }
    });

    // 更新计数
    if (_logFilter.text.length > 0 || _logFilter.type !== 'all') {
        $("#log_filter_count").text(visibleCount + '/' + totalCount);
    } else {
        $("#log_filter_count").text('');
    }
}

// 初始化筛选交互
function initLogFilter() {
    // 文本输入
    $("#input_log_filter").on('input', function () {
        _logFilter.text = $(this).val();
        filterLog();
    });

    // 正则切换
    $("#log_filter_regex").click(function () {
        $(this).toggleClass('active');
        _logFilter.regex = $(this).hasClass('active');
        if (_logFilter.text.length > 0) filterLog();
    });

    // 类型下拉选择
    $("#log_filter_type").on('change', function () {
        _logFilter.type = $(this).val();
        filterLog();
    });

    // 清除筛选
    $("#log_filter_clear").click(function () {
        _logFilter.text = '';
        _logFilter.type = 'all';
        _logFilter.regex = false;
        $("#input_log_filter").val('');
        $("#log_filter_regex").removeClass('active');
        $("#log_filter_type").val('all');
        filterLog();
    });
}

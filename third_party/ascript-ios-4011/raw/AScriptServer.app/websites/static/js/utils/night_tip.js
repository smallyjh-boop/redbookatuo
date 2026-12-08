/**
 * 夜间护眼提醒 — 各页面共用
 * 依赖：页面已有 screen_theme localStorage 主题机制
 *
 * 用法：在页面主题初始化完成后调用 nightTip()
 */
function nightTip() {
    var hour = new Date().getHours();
    if (!(hour >= 20 || hour < 6)) return;

    // 已永久关闭
    if (localStorage.getItem('night_theme_never_ask') === '1') return;

    // 当前已是深色，无需提醒
    var theme = localStorage.getItem('screen_theme') || 'auto';
    var resolved = theme;
    if (theme === 'auto') {
        resolved = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    if (resolved === 'dark') return;

    // 弹窗
    setTimeout(function () {
        _showNightTipDialog();
    }, 800);
}

function _showNightTipDialog() {
    // 避免重复创建
    if (document.getElementById('night-tip-overlay')) return;

    var overlay = document.createElement('div');
    overlay.id = 'night-tip-overlay';
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.45);z-index:10000;display:flex;align-items:center;justify-content:center;';

    var dialog = document.createElement('div');
    dialog.style.cssText = 'background:var(--background-color-highlight,#252526);border:1px solid var(--divider-color,#3c3c3c);border-radius:8px;padding:24px 28px;max-width:340px;width:90%;color:var(--normal-text-color,#ccc);font-size:13px;box-shadow:0 8px 32px rgba(0,0,0,0.4);';

    dialog.innerHTML =
        '<div style="font-size:14px;font-weight:600;margin-bottom:12px;">夜间护眼提醒</div>' +
        '<div style="line-height:1.6;opacity:0.85;">当前处于夜间时段（20:00~06:00），深色主题更护眼，是否切换？</div>' +
        '<label id="night-tip-never" style="display:flex;align-items:center;gap:6px;margin-top:14px;cursor:pointer;font-size:12px;opacity:0.6;">' +
            '<input type="checkbox" style="margin:0;cursor:pointer;"> 不再提示' +
        '</label>' +
        '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:18px;">' +
            '<button id="night-tip-cancel" style="padding:5px 16px;font-size:12px;border:1px solid var(--divider-color,#555);background:transparent;color:var(--normal-text-color,#ccc);border-radius:4px;cursor:pointer;">取消</button>' +
            '<button id="night-tip-ok" style="padding:5px 16px;font-size:12px;border:none;background:#007acc;color:#fff;border-radius:4px;cursor:pointer;">切换深色</button>' +
        '</div>';

    overlay.appendChild(dialog);
    document.body.appendChild(overlay);

    document.getElementById('night-tip-ok').addEventListener('click', function () {
        localStorage.setItem('screen_theme', 'dark');
        document.documentElement.setAttribute('data-theme', 'dark');
        if (typeof applyTheme === 'function') applyTheme('dark');
        if (typeof change_editor_theme === 'function') change_editor_theme('dark');
        _nightTipClose(overlay);
    });

    document.getElementById('night-tip-cancel').addEventListener('click', function () {
        _nightTipClose(overlay);
    });

    overlay.addEventListener('click', function (e) {
        if (e.target === overlay) _nightTipClose(overlay);
    });
}

function _nightTipClose(overlay) {
    var cb = overlay.querySelector('#night-tip-never input');
    if (cb && cb.checked) {
        localStorage.setItem('night_theme_never_ask', '1');
    }
    overlay.remove();
}

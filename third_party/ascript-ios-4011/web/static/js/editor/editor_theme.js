// 读取主题（和 screen.html 统一用 screen_theme key）
function _getThemeMode() {
    return localStorage.getItem('screen_theme') || 'auto';
}

function _resolveTheme(mode) {
    if (mode === 'light' || mode === 'dark') return mode;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function change_editor_theme(mode) {
    var theme = _resolveTheme(mode);

    document.documentElement.setAttribute('data-theme', theme);

    var ico = document.getElementById('theme_change_ico');
    if (ico) {
        var iconMap = { auto: 'bi bi-circle-half', light: 'bi bi-sun', dark: 'bi bi-moon-stars' };
        ico.className = iconMap[mode] || 'bi bi-circle-half';
        ico.style.fontSize = '18px';
    }

    if (theme === 'dark') {
        try { monaco.editor.setTheme("vs-dark"); } catch(e) {}
    } else {
        try { monaco.editor.setTheme("vs"); } catch(e) {}
    }

    try { feather.replace(); } catch(e) {}

    localStorage.setItem('screen_theme', mode);
    localStorage.setItem('theme', theme);
}

// 设置初始主题,防闪屏
change_editor_theme(_getThemeMode());

// 监听系统主题变化（auto 模式时）
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function () {
    if (_getThemeMode() === 'auto') change_editor_theme('auto');
});

$(document).ready(function () {
    change_editor_theme(_getThemeMode());
    nightTip();
});

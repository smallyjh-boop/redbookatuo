/* ============================================================================
 * vtree-v2.js — 节点树工具
 *
 * 设计:
 *   - 树永远全展开,但是用虚拟滚动只渲染可见 + buffer 行,1000+ 节点流畅
 *   - mode 切换 / 排除系统控件 切换都走 ajax 重 dump, 不刷页
 *   - 选择器、xpath、属性编辑、查找、复制、复位 全部继承 v1
 *   - 依赖: jQuery (其他都自己实现)
 * ============================================================================ */

(function () {
  'use strict';

  // ===== 配置常量 =====
  // 集中各处时间/尺寸魔数, 调一个地方就行, 不用全文 grep。
  var CONFIG = {
    ROW_HEIGHT: 26,                   // 树行高 (px, 用于虚拟滚动定位)
    ROW_BUFFER: 10,                   // 虚拟滚动上下各预渲染的行数
    PHONE_HOVER_DELAY_MS: 700,        // 截图 box hover 多久后才滚动树到对应行
    SEARCH_DEBOUNCE_MS: 100,          // 树搜索输入防抖
    RESIZE_DEBOUNCE_MS: 180,          // 窗口 resize 重 fit 防抖
    BUTTON_FLASH_MS: 220,             // + 按钮点击瞬时 flash 反馈时长
    TOAST_DURATION_MS: 1800           // toast 自动消失时长
  };

  // 后端 dump 返回的 mode 反映射 UI tab 选中态:
  //   mode 2 = MODE_NORMAL + MODE_ACTIVITY, UI 上等价于 tab "无障碍·简单 (0)"
  //   mode 3 = MODE_IMPORTANT + MODE_ACTIVITY, UI 上等价于 tab "无障碍·完整 (1)"
  //   其他直接透传
  var CMODE_TO_TAB = {};   // iOS:后端 mode 0/1/2 直接 = tab 0/1/2,无需重映射

  // 后端 cMode → Python 代码字符串。
  // 直接用数字, 因为 Python Selector 只暴露 MODE_ACC_SIMPLE/MODE_ACC_ALL/MODE_ACC_FILTERED/
  // MODE_ASS/MODE_ROOT 五个常量 — Selector.MODE_NORMAL / MODE_IMPORTANT 不存在,
  // 复合 "MODE_X + MODE_ACTIVITY" 表达式也没现成常量。直接 Selector(0) / Selector(3) 最稳。
  // iOS:mode int → .mode("...") 字符串。0=smart 1=point 2=full
  function cmodeToSelectorParam(m) {
    return ({0: 'smart', 1: 'point', 2: 'full'})[m] || 'smart';
  }
  // iOS:生成 Selector 代码头(构造参数风格)。SIMPLE 默认 Selector();COMPLEX/POINT 带常量,POINT 带 xy。
  // 查找方式:等待查找(ms)。>0 → .find(ms);空/0 → .find()
  function findWaitMs() {
    return parseInt((($$('#p_i_findwait') || {}).value || ''), 10) || 0;
  }
  // 生成 find 尾巴:fn = 'find' | 'find_all'。带等待 ms 则 .find(3000)
  function findTail(fn) {
    var ms = findWaitMs();
    return ms > 0 ? ('.' + fn + '(' + ms + ')') : ('.' + fn + '()');
  }

  // 读 adv 框的 深度/子项(>0 才算);返回 [深度, 子项],0=未设
  function advParams() {
    var dep = parseInt((($$('#vt_adv_depth') || {}).value || ''), 10) || 0;
    var chi = parseInt((($$('#vt_adv_children') || {}).value || ''), 10) || 0;
    return [dep, chi];
  }

  function selectorHead() {
    if (cMode === 3) return 'Selector(Selector.VISIBLE)';   // 可见:step 单独,不带深度/子项
    var args = [];
    if (cMode === 2) args.push('Selector.COMPLEX');
    else if (cMode === 1) {   // 点模式:坐标
      var px = pointXY || [0, 0];
      args.push('Selector.POINT'); args.push('xy=(' + px[0] + ',' + px[1] + ')');
    }
    // 深度/子项:maxDepth 默认0,>0 才写;maxChildren 默认30,只在 ≠30 时写(改了/清成0=∞ 才写,30 省略)
    var ap = advParams();
    if (ap[0] > 0) args.push('maxDepth=' + ap[0]);
    if (ap[1] !== 30) args.push('maxChildren=' + ap[1]);
    return 'Selector(' + args.join(', ') + ')';
  }

  // iOS:把选择器序列化成后端 api_selector 要的 {sel:[{key,params}], find}
  // 动作(click/scroll/input)也带上 → 测试时真执行(点击=坐标点控件中心);后端 best-effort,出错不影响查找。
  function selectorBackendJson() {
    var sel = [];
    selector.sels.forEach(function (seq) {
      seq.link.forEach(function (it) {
        var v = it.value.length ? it.value[0] : '';
        var mode = it.mode || 0;
        // mode>0(包含/正则):params 传 [值, mode] → 后端 find_with_dict 调 self.key(值, mode);精确则只传值
        sel.push({ key: it.key, params: mode > 0 ? [v, mode] : v });
      });
    });
    var out = { sel: sel, find: find_type };
    if (cMode !== 3) {   // 简单/复杂/点模式:带上 深度/子项,测试与生成代码一致
      var ap = advParams();
      if (ap[0] > 0) out.depth = ap[0];
      if (ap[1] !== 30) out.children = ap[1];   // 默认30不传(后端默认也30);≠30(含0=∞)才传
    }
    var wait = findWaitMs();   // 等待查找(ms):测试也按它轮询,跟生成代码 .find(ms) 一致
    if (wait > 0) out.wait = wait;
    return JSON.stringify(out);
  }

  // ===== 全局状态 =====
  var ALL_NODES = [];           // 扁平化所有节点 (按 DFS 顺序, 自带 depth)
  var FILTERED_INDICES = null;  // 搜索过滤后的索引列表; null = 不过滤
  var COLLAPSED = Object.create(null);  // nodeId → true 即被折叠 (子树隐藏)
  var SELECTED_NODE_ID = null;
  var HOVER_NODE_ID = null;
  var nodeIdCount = 1;
  var modelConfig = null;
  var cAppname, cActivity, cPackageName, cMode;
  var xDpi = 1, yDpi = 1;
  var currentMode = 0;
  var currentActivity = 0;
  var phoneBoxesByNodeId = {};  // nodeId -> .vt-box DOM
  var rowDomByNodeId = {};      // nodeId -> 当前可见的 .vt-row DOM (虚拟滚动可能没有)
  var find_type = 1;            // 1=找一个, 99999=找全部
  var attrEditingId = null;

  // 选择器结构 (沿用 v1 协议, 给后端用)
  var selector = { sels: [], xpath: "", find: 0 };
  var cScale = 1;   // ★ pt→px 比例(@3x=3),来自 dump config.scale
  var pointXY = null;   // ★ 点模式:用户在截图上点的坐标(px),null=未选点
  // 选择器内每个 attr item 的 id 必须是整数: 后端 Gson 反序列化到 long, 浮点
  // 会抛异常被 catch 吞掉 → selector=null → 返回全树 (测试无效的根因)。
  var _selAttrIdSeq = 1;

  // ★ iOS:key 必须对应 node.py Selector 的方法名,保证生成的代码有效。
  //   去掉了 Android 专属属性(clickable/checkable/checked/editable/longClickable/focusable/
  //   packageName/path/page/childCount/inputType/drawingOrder/maxTextLength)。
  //   title/selected/focused/placeholderValue 无 Selector 方法 → 不入"建选择器"面板(在属性辅助弹窗里可看)。
  var BASIC_ATTRS = [
    { key: 'name',  label: '标识 name', tip: 'identifier 标识', str: true },
    { key: 'label', label: '标签 label', tip: '无障碍 label', str: true },
    { key: 'value', label: '值 value', tip: '控件值/文本', str: true },
    { key: 'title', label: '标题 title', tip: 'title 标题', str: true },
    { key: 'type',  label: '类型 type', tip: 'XCUIElementType 类型', str: true },
    { key: 'index', label: '序号 index', tip: '同级序号', str: false }
  ];

  var EVENT_ATTRS = [
    { key: 'visible',  label: '可见 visible' },
    { key: 'enabled',  label: '可用 enabled' },
    { key: 'selected', label: '已选中 selected' },
    { key: 'focused',  label: '已聚焦 focused' }
  ];

  var RELATION_ATTRS = [
    { key: 'child', label: '获取孩子', placeholder: '例如 1 / 1.3 / -1', str: false },
    { key: 'brother', label: '获取兄弟', placeholder: '例如 1 / 0.1', str: false },
    { key: 'parent', label: '获取父辈', placeholder: '例如 1 / (1,2)', str: false }
  ];

  var ACTION_ATTRS = [
    { key: 'click', label: '点击', placeholder: '', str: false },
    { key: 'scroll', label: '滑动', placeholder: 'visible/up/down/left/right', str: true },
    { key: 'input', label: '输入', placeholder: '', str: true },
    { key: 'clear_text', label: '清空', placeholder: '', str: false }
  ];

  // 关系类属性允许同 key 重复出现, 走另一种 link 组织
  var REPEAT_KEYS = ['parent', 'child', 'brother'];

  // 哪些属性序列化时值要带引号 (字符串类型)
  var STR_KEYS = (function () {
    var s = {};
    BASIC_ATTRS.concat(ACTION_ATTRS).forEach(function (a) { if (a.str) s[a.key] = true; });
    s['trait'] = true;   // .trait("button") 用名字,要带引号
    return s;
  })();

  // ★ 这几个字符串属性支持匹配模式切换(默认精确;可切包含/正则)。其余属性只精确。
  //   对应 node.py Selector.MODE_EQUAL=0 / MODE_CONTAINS=1 / MODE_MATCHES=2。
  var MATCH_KEYS = { name: 1, label: 1, value: 1, title: 1, type: 1 };
  var MODE_EQUAL = 0, MODE_CONTAINS = 1, MODE_MATCHES = 2;
  var MODE_SYM = { 0: '=', 1: '~', 2: '.*' };               // 切换按钮显示符号
  var MODE_TIP = { 0: '精确匹配', 1: '包含匹配', 2: '正则匹配' };

  // 生成单个属性的代码片段:STR_KEYS 值带引号;mode>0 追加 , Selector.MODE_CONTAINS / MODE_MATCHES
  function attrCode(k, v, mode) {
    if (v === undefined) v = '';
    var inner = STR_KEYS[k] ? '"' + v + '"' : '' + v;
    if (mode === MODE_CONTAINS) inner += ', Selector.MODE_CONTAINS';
    else if (mode === MODE_MATCHES) inner += ', Selector.MODE_MATCHES';
    return '.' + k + '(' + inner + ')';
  }

  // 折叠 / 展开 三角图标 (SVG, 比 unicode ▾ ▸ 大且方向辨识度更高)
  var CHEVRON_EXPAND   = '<svg viewBox="0 0 24 24" fill="currentColor"><polygon points="5,8 19,8 12,17"/></svg>';
  var CHEVRON_COLLAPSE = '<svg viewBox="0 0 24 24" fill="currentColor"><polygon points="8,5 8,19 17,12"/></svg>';

  // 容器节点的文件夹图标: 跟着展开/折叠状态切换, 视觉双保险 (三角+文件夹都能看出状态)
  var FOLDER_CLOSED = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"/></svg>';
  var FOLDER_OPEN   = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v1.5H3V7z"/><path d="M2 11h20l-2 7.5a1 1 0 0 1-1 .5H5a1 1 0 0 1-1-.5L2 11z"/></svg>';

  // ===== 控件类型图标 =====
  // 24×24 viewBox 的 stroke 图标内容 (path / circle / line / rect / polygon)。
  // 命中规则按特化 → 通用顺序匹配, 匹配不到走 · 占位 (同尺寸)。
  var TYPE_ICONS = {
    text:      '<path d="M5 5h14M9 5v14M6 19h6"/>',
    edit:      '<rect x="2" y="9" width="20" height="6" rx="1"/><line x1="6" y1="12" x2="9" y2="12"/>',
    button:    '<rect x="3" y="8" width="18" height="8" rx="4"/>',
    imageBtn:  '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="9" cy="10" r="1.5"/><polyline points="20 16 16 12 8 18"/>',
    fab:       '<circle cx="12" cy="12" r="9"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/>',
    image:     '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><polyline points="21 15 16 10 5 21"/>',
    checkbox:  '<rect x="3" y="3" width="18" height="18" rx="2"/><polyline points="8 12 11 15 16 9"/>',
    radio:     '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.5" fill="currentColor"/>',
    'switch':  '<rect x="1" y="6" width="22" height="12" rx="6"/><circle cx="17" cy="12" r="3.5" fill="currentColor"/>',
    search:    '<circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.5" y2="16.5"/>',
    spinner:   '<polygon points="6 9 12 15 18 9" fill="currentColor"/>',
    progress:  '<rect x="2" y="9" width="20" height="6" rx="2"/><rect x="2" y="9" width="11" height="6" rx="2" fill="currentColor"/>',
    star:      '<polygon points="12 2 15 9 22 9 17 14 19 22 12 17 5 22 7 14 2 9 9 9"/>',
    web:       '<circle cx="12" cy="12" r="9"/><line x1="3" y1="12" x2="21" y2="12"/><path d="M12 3a14 14 0 0 1 4 9 14 14 0 0 1-4 9 14 14 0 0 1-4-9 14 14 0 0 1 4-9z"/>',
    list:      '<line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><circle cx="4" cy="6" r="1" fill="currentColor"/><circle cx="4" cy="12" r="1" fill="currentColor"/><circle cx="4" cy="18" r="1" fill="currentColor"/>',
    scroll:    '<polyline points="8 7 12 3 16 7"/><polyline points="16 17 12 21 8 17"/><line x1="12" y1="3" x2="12" y2="21"/>',
    grid:      '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
    layout:    '<rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="10" y1="9" x2="10" y2="21"/>',
    toolbar:   '<rect x="2" y="3" width="20" height="6" rx="1"/><line x1="6" y1="6" x2="14" y2="6"/>',
    tab:       '<rect x="3" y="6" width="6" height="6" rx="1"/><rect x="11" y="6" width="6" height="6" rx="1" fill="currentColor"/><line x1="3" y1="16" x2="21" y2="16"/>',
    bottomNav: '<rect x="2" y="15" width="20" height="6" rx="1"/><circle cx="6" cy="18" r="1" fill="currentColor"/><circle cx="12" cy="18" r="1" fill="currentColor"/><circle cx="18" cy="18" r="1" fill="currentColor"/>',
    page:      '<rect x="3" y="3" width="18" height="18" rx="2"/><polyline points="9 10 12 7 15 10"/><polyline points="9 14 12 17 15 14"/>',
    menu:      '<line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/>',
    card:      '<rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/>',
    view:      '<rect x="3" y="3" width="18" height="18" rx="2"/>'
  };

  // 类型 → 图标 SVG 内容 (无外层 svg 标签)。匹配按特化优先, 不命中返回 null 走 · 占位。
  function pickTypeIcon(type) {
    if (!type) return null;
    var t = type.replace(/^XCUIElementType/, '');   // 去前缀,iOS/Android 类名统一匹配
    if (/^Switch$|Toggle/i.test(t)) return TYPE_ICONS.switch;
    if (/CheckBox/i.test(t)) return TYPE_ICONS.checkbox;
    if (/RadioButton|RadioGroup/i.test(t)) return TYPE_ICONS.radio;
    if (/SearchField|SearchView/i.test(t)) return TYPE_ICONS.search;
    if (/FloatingActionButton/i.test(t)) return TYPE_ICONS.fab;
    if (/ImageButton/i.test(t)) return TYPE_ICONS.imageBtn;
    if (/SecureTextField|TextField|TextView|EditText|TextInput|AutoComplete/i.test(t)) return TYPE_ICONS.edit;
    if (/StaticText/i.test(t)) return TYPE_ICONS.text;
    if (/Link/i.test(t)) return TYPE_ICONS.text;
    if (/Button|MenuButton|PopUpButton|Btn/i.test(t)) return TYPE_ICONS.button;
    if (/Image|Icon/i.test(t)) return TYPE_ICONS.image;
    if (/Picker|Spinner|Dropdown|ComboBox/i.test(t)) return TYPE_ICONS.spinner;
    if (/RatingIndicator|RatingBar/i.test(t)) return TYPE_ICONS.star;
    if (/Slider|ProgressIndicator|ActivityIndicator|ProgressBar|SeekBar/i.test(t)) return TYPE_ICONS.progress;
    if (/WebView/i.test(t)) return TYPE_ICONS.web;
    if (/Table|CollectionView|Outline|RecyclerView|ListView/i.test(t)) return TYPE_ICONS.list;
    if (/ScrollView/i.test(t)) return TYPE_ICONS.scroll;
    if (/Grid/i.test(t)) return TYPE_ICONS.grid;
    if (/NavigationBar|Toolbar|ActionBar|AppBar/i.test(t)) return TYPE_ICONS.toolbar;
    if (/StatusBar/i.test(t)) return TYPE_ICONS.toolbar;
    if (/TabBar|TabGroup|SegmentedControl|TabLayout|TabHost|TabWidget/i.test(t)) return TYPE_ICONS.tab;
    if (/Cell|CardView/i.test(t)) return TYPE_ICONS.card;
    if (/Key$|Keyboard/i.test(t)) return TYPE_ICONS.menu;
    if (/Alert|Sheet|Dialog|Popover|Menu/i.test(t)) return TYPE_ICONS.card;
    if (/Map/i.test(t)) return TYPE_ICONS.grid;
    // Other/Group/Window/Application/Any 等容器 → 默认 · 占位
    return null;
  }

  // 树视口当前 paint 函数 (renderTreeVirtual 每次重建闭包) + nodeId→visibleIndex 映射
  // (scrollRowIntoView 高频调用, 用 map 比 findIndex 快 O(N))
  var _repaintTree = null;
  var _visibleIndexByNodeId = {};

  // escapeHtml 用的常量映射, 别每次 makeXml 重建一个 object literal
  var HTML_ESCAPE_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

  // ===== Utilities =====
  function $$ (sel, root) { return (root || document).querySelector(sel); }
  function $$$(sel, root) { return Array.from((root || document).querySelectorAll(sel)); }

  function qs(name) {
    var reg = new RegExp('(^|&)' + name + '=([^&]*)(&|$)', 'i');
    var r = window.location.search.substr(1).match(reg);
    return r ? decodeURIComponent(r[2]) : null;
  }

  function getmode() {
    var s = qs('mode');
    return (s === null || s === '0' || s === '') ? 0 : parseInt(s, 10) || 0;
  }
  function getactivity() {
    var s = qs('activity');
    return (s === null || s === '0' || s === '') ? 0 : parseInt(s, 10) || 0;
  }

  function clipboardCopy(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text);
        return;
      }
    } catch (e) {}
    // fallback
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed'; ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
  }

  function toast(msg, type) {
    var el = $$('#vt_toast');
    el.textContent = msg;
    el.className = 'vt-toast show' + (type === 'error' ? ' error' : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.className = 'vt-toast'; }, CONFIG.TOAST_DURATION_MS);
  }

  // ===== 主入口 =====
  document.addEventListener('DOMContentLoaded', function () {
    currentMode = getmode();
    currentActivity = getactivity();

    initAttrPanelDom();
    bindTopNavbar();
    bindTreeSearch();
    bindTreeRowsDelegation();   // 树行事件 delegation, 一次性挂载, 之后 paint 不重建
    bindPhoneStageDelegation(); // 截图 box 事件 delegation, 给 N 个 box 省 3N 个 listener
    bindResizer();
    bindGlobalShortcuts();
    bindXmlPopup();
    bindAttrEditor();
    bindAttrPanelEvents();
    bindFooterActions();

    // 直接以 ?mode=X 打开:同步右侧面板可见性
    syncModePanels(currentMode);

    if (currentMode === 1) {   // 点模式直接打开:显示提示,等点击
      clearPointResult();
      loadScreen();
      updateTabsActive([0, 1, 2, 3]);   // 不 dump → 手动同步 tab 高亮
    } else {
      refreshDump('');
    }
  });

  // ===== 顶部 nav 绑定 =====
  function bindTopNavbar() {
    var tip = $$('#vt_floating_tip');
    $$$('.vt-tab').forEach(function (t) {
      t.addEventListener('click', function (e) {
        e.preventDefault();
        if (t.classList.contains('disabled') || t.classList.contains('vt-loading')) return;
        var m = parseInt(t.getAttribute('data-mode'), 10);
        switchMode(m, t);
      });
      // 禁用 tab 悬停时浮动 tip 告诉用户怎么启用 (body 级 position: fixed, 不会被 grid 遮挡)
      t.addEventListener('mouseenter', function () {
        if (!t.classList.contains('disabled')) return;
        var msg = t.getAttribute('data-tip-disabled');
        if (!msg) return;
        tip.textContent = msg;
        // 先显示一帧测尺寸再定位, 否则 offsetWidth 为 0
        tip.classList.add('show');
        var tr = t.getBoundingClientRect();
        var tw = tip.offsetWidth;
        var left = tr.left + tr.width / 2 - tw / 2;
        // 防止超出视口左右边
        if (left < 8) left = 8;
        if (left + tw > window.innerWidth - 8) left = window.innerWidth - tw - 8;
        tip.style.left = left + 'px';
        tip.style.top = (tr.bottom + 8) + 'px';
      });
      t.addEventListener('mouseleave', function () {
        tip.classList.remove('show');
      });
    });

    var filter = $$('#vt_filter_system');
    var filterWrap = $$('#vt_filter_wrap');
    if (filter) filter.addEventListener('change', function () {
      currentActivity = filter.checked ? 2 : 0;
      pushUrl();
      refreshDump('', { trigger: filterWrap });
    });

    // 点探测:确认坐标 → 用该点重新探测
    var pgo = $$('#vt_point_go');
    if (pgo) pgo.addEventListener('click', function () {
      refreshDump('', { trigger: pgo });
    });

    // 可见模式:改步长 → 回车 / 失焦应用并用新步长重新探测
    var stepInput = $$('#vt_step_input');
    if (stepInput) {
      var applyStep = function () {
        if (currentMode !== 3) return;
        refreshDump('', { trigger: stepInput });
      };
      stepInput.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); stepInput.blur(); }
      });
      stepInput.addEventListener('change', applyStep);
    }

    // 点模式:清除按钮 → 回到提示语,重新点选
    var pclr = $$('#vt_point_clear');
    if (pclr) pclr.addEventListener('click', function () { clearPointResult(); });

    // 简单/复杂模式:高级快照参数(数组/深度/子项)改值 → 回车 / 失焦应用并重新 dump
    var advIds = ['#vt_adv_depth', '#vt_adv_children'];
    advIds.forEach(function (sel) {
      var el = $$(sel);
      if (!el) return;
      el.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); el.blur(); }
      });
      el.addEventListener('change', function () {
        if (currentMode === 0 || currentMode === 2) refreshDump('', { trigger: el });
      });
    });

    $$('#vt_btn_theme').addEventListener('click', function () {
      var cur = localStorage.getItem('screen_theme') || 'auto';
      var cycle = ['auto', 'light', 'dark'];
      var next = cycle[(cycle.indexOf(cur) + 1) % cycle.length];
      if (window.change_editor_theme) {
        window.change_editor_theme(next);
      } else {
        localStorage.setItem('screen_theme', next);
        var resolved = next;
        if (next === 'auto') {
          resolved = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
        }
        document.documentElement.setAttribute('data-theme', resolved);
      }
      updateThemeIcon();
    });

    var refreshBtn = $$('#vt_btn_refresh');
    refreshBtn.addEventListener('click', function () {
      refreshDump('', { trigger: refreshBtn });
    });

    updateThemeIcon();
  }

  function updateThemeIcon() {
    var cur = localStorage.getItem('screen_theme') || 'auto';
    var ico = $$('#vt_theme_icon');
    if (!ico) return;
    var svgs = {
      auto: '<circle cx="12" cy="12" r="9"/><path d="M12 3v18"/>',
      light: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
      dark: '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>'
    };
    ico.innerHTML = svgs[cur] || svgs.auto;
  }

  // 按当前模式同步右侧两个面板的可见性:
  //   可见模式(3)→ 步长框;简单(0)/复杂(2)→ 高级快照参数框(数组/深度/子项)。
  function syncModePanels(m) {
    var sbox = $$('#vt_step_box');
    if (sbox) sbox.style.display = (m === 3) ? 'inline-flex' : 'none';
    var abox = $$('#vt_adv_box');
    // 深度/子项:简单(0)/点模式(1)/复杂(2)都显示(可见模式 3 显示步长)
    if (abox) abox.style.display = (m === 0 || m === 1 || m === 2) ? 'inline-flex' : 'none';
    updatePointUI();
  }

  // 点模式 UI:未选点→显示提示语、隐藏清除;已选点→隐藏提示、显示清除。非点模式都隐藏。
  function updatePointUI() {
    var isPoint = (currentMode === 1);
    var hint = $$('#vt_point_hint');
    if (hint) hint.style.display = (isPoint && !pointXY) ? 'flex' : 'none';
    var clr = $$('#vt_point_clear');
    if (clr) clr.style.display = (isPoint && pointXY) ? 'inline-flex' : 'none';
  }

  // 点模式:清空当前结果 → 回到提示语,等用户重新点截图
  function clearPointResult() {
    pointXY = null;
    nodeIdCount = 1; ALL_NODES = []; FILTERED_INDICES = null; COLLAPSED = Object.create(null);
    closeAttrPanel();
    var stage = $$('#vt_phone_stage');
    if (stage) $$$('.vt-box', stage).forEach(function (b) { b.remove(); });
    phoneBoxesByNodeId = {};
    renderTreeVirtual();
    updateStats();
    updatePointUI();
  }

  function switchMode(m, trigger) {
    currentMode = m;
    currentActivity = 0;
    var f = $$('#vt_filter_system'); if (f) f.checked = false;
    syncModePanels(m);   // 可见模式→步长框;简单/复杂→高级快照参数框;点模式→提示/清除
    pushUrl();
    if (m === 1) {
      // ★ 点模式:不自动 dump,清空结果显示提示语,加载截图供点击
      clearPointResult();
      loadScreen();
      updateTabsActive([0, 1, 2, 3]);   // 不 dump → 手动同步 tab 高亮(否则停留在上个 tab)
    } else {
      refreshDump('', { trigger: trigger });
    }
  }

  function pushUrl() {
    var q = '?mode=' + currentMode;
    if (currentActivity) q += '&activity=' + currentActivity;
    history.replaceState(null, '', window.location.pathname + q);
  }

  // ===== Dump 拉取 =====
  function refreshDump(selStr, opts) {
    opts = opts || {};
    showLoading(true);
    // 单飞: 新请求一来, 把其他还挂着 spinner 的按钮先清掉, 避免老请求晚回时多按钮转圈
    $$$('.vt-loading').forEach(function (b) { b.classList.remove('vt-loading'); });
    if (opts.trigger) opts.trigger.classList.add('vt-loading');
    if (!opts.keepPanel) closeAttrPanel();
    // 耗时不再用前端往返/渲染时间,改用后端返回的 res.data.cost(= 检索代码层真耗时,贴近脚本)
    var done = function () {
      showLoading(false);
      if (opts.trigger) opts.trigger.classList.remove('vt-loading');
    };
    var modeParam = Number(currentMode) + Number(currentActivity);
    $.ajax({
      url: baseUrl + '/api/tool/view/dump',
      type: 'get',
      data: (function () {
        var d = { selector: selStr || '', mode: modeParam };
        if (currentMode === 1 && pointXY) {   // 点模式:带上点选坐标 x,y(px)
          d.x = pointXY[0];
          d.y = pointXY[1];
        }
        if (currentMode === 3) {   // 可见模式:带上网格探测步长 step
          var sv = parseFloat((($$('#vt_step_input') || {}).value || '')) || 0;
          if (sv > 0) d.step = sv;
        }
        if (currentMode === 0 || currentMode === 2) {   // 简单/复杂:高级整树快照参数(空=不限)
          // 注:maxArrayCount 实测无效已从 UI 移除;保留深度/子项(有效)
          var dep = parseInt((($$('#vt_adv_depth') || {}).value || ''), 10) || 0;
          var chi = parseInt((($$('#vt_adv_children') || {}).value || ''), 10) || 0;
          if (dep > 0) d.maxDepth = dep;
          if (chi > 0) d.maxChildren = chi;
        }
        return d;
      })(),
      async: true,
      success: function (res) {
        done();
        if (!res || !res.data) {
          // 后端没返回 data — 当前模式不可用
          $$$('.vt-tab').forEach(function (t) {
            if (parseInt(t.getAttribute('data-mode'), 10) === currentMode) {
              t.classList.add('disabled');
            }
          });
          toast('当前模式不可用,请检查权限', 'error');
          return;
        }
        // ★ 耗时 = 后端检索代码层真耗时(res.data.cost,秒),不含网络往返/前端渲染,贴近脚本执行
        var costEl = $$('#vt_cost');
        if (costEl && res.data.cost != null) costEl.textContent = Number(res.data.cost).toFixed(2) + ' s';
        modelConfig = res.data.config.display;
        cScale = res.data.config.scale || 1;   // ★ pt→px 比例
        cAppname = res.data.config.appName;
        cActivity = res.data.config.currentPage;
        cPackageName = res.data.config.packageName;
        cMode = res.data.config.mode;

        // 同步 mode tab (后端会 fallback 到可用的 mode, 比如传 9 但没 root 时返 0)
        currentMode = (cMode in CMODE_TO_TAB) ? CMODE_TO_TAB[cMode] : cMode;
        currentActivity = 0;   // iOS 无"排除系统"概念,modeParam 就等于 currentMode
        $$('#vt_filter_system').checked = false;
        updateTabsActive(res.data.config.modes || []);

        // 后端可能 fallback 到别的 mode → 跟随同步右侧面板可见性
        syncModePanels(currentMode);

        // iOS:无"排除系统"概念,始终隐藏(之前 else 分支会把它显示出来 → 露在聪明前面)
        var filterWrap = $$('#vt_filter_wrap');
        if (filterWrap) filterWrap.style.display = 'none';

        $$('#vt_app_name').textContent = cAppname || '-';
        $$('#vt_view').textContent = cActivity || '-';

        // 扁平化 (重置树相关状态: nodeId 从 1 重新发, COLLAPSED 不能用旧 id)
        nodeIdCount = 1;
        ALL_NODES = [];
        var roots = res.data.views || [];
        flatten(roots, 0);
        FILTERED_INDICES = null;
        COLLAPSED = Object.create(null);
        updateStats();

        // 新 dump → 滚动条复位顶部 (用户期望从头看新树/筛选结果)。
        // 先解绑旧 onscroll, 避免下面 scrollTop=0 触发旧闭包的 paintNow 把 stale list 画到屏上;
        // renderTreeVirtual 内部会重新 attach 新 onscroll。
        var vp = $$('#vt_tree_viewport');
        vp.onscroll = null;
        vp.scrollTop = 0;
        vp.scrollLeft = 0;

        // 渲染树
        renderTreeVirtual();

        // 加截图:点选模式截图已在切模式时载好,点击只重画框(不重拉图,避免闪+保证框对齐点击的那张图)
        if (currentMode === 1 && $$('#vt_screen').naturalWidth) {
          $$$('.vt-box', $$('#vt_phone_stage')).forEach(function (b) { b.remove(); });
          phoneBoxesByNodeId = {};
          fitScreen();
          buildBoxes();
        } else {
          loadScreen();
        }

        // 筛选态: 更新顶部 toolbar 的命中计数; 非筛选时关闭 filtering 类
        var hadSel = selStr && selStr.length > 0;
        if (hadSel) {
          $$('#vt_filter_count').textContent = ALL_NODES.length + ' 命中';
        } else {
          exitFilterMode();
        }

        // ★ 点选模式:取到控件后自动选中它 → 打开属性选择器(本来就是要看这一个控件)
        if (currentMode === 1 && !hadSel && ALL_NODES.length > 0) {
          selectNode(ALL_NODES[0]);
        }
      },
      error: function () {
        done();
        toast('请求失败,请重试', 'error');
      }
    });
  }

  function updateTabsActive(availableModes) {
    $$$('.vt-tab').forEach(function (t) {
      var m = parseInt(t.getAttribute('data-mode'), 10);
      t.classList.remove('active', 'disabled');
      if (availableModes.indexOf(m) === -1 && m !== currentMode) {
        t.classList.add('disabled');
        // 禁用时清掉原生 title 避免和 CSS tooltip 双重弹窗;
        // 首次清前先备份, 还原时再用
        if (!t.hasAttribute('data-title-backup')) {
          t.setAttribute('data-title-backup', t.title || '');
        }
        t.removeAttribute('title');
      } else if (t.hasAttribute('data-title-backup')) {
        // 还原原 title
        t.title = t.getAttribute('data-title-backup');
        t.removeAttribute('data-title-backup');
      }
      if (m === currentMode) {
        t.classList.add('active');
      }
    });
  }

  function flatten(nodes, depth) {
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      n.depth = depth;
      n.nodeId = nodeIdCount++;
      // 类型图标 SVG 内容一次性算好缓存到节点上, 避免每次 paint 跑 25 个正则 (虚拟滚动期间被反复调用)
      n._iconSvg = pickTypeIcon(n.type);
      ALL_NODES.push(n);
      if (n.childs && n.childs.length) flatten(n.childs, depth + 1);
    }
  }

  function updateStats() {
    $$('#vt_total').textContent = ALL_NODES.length;
    $$('#vt_tree_stats').textContent = (FILTERED_INDICES === null ? ALL_NODES.length : FILTERED_INDICES.length) + ' 节点';
    $$('#vt_pixels').textContent = modelConfig ? (modelConfig.widthPixels + ' × ' + modelConfig.heightPixels) : '-';
  }

  function showLoading(on) {
    var el = $$('#vt_loading');
    if (on) el.classList.add('show');
    else el.classList.remove('show');
  }

  // ===== 虚拟滚动树 =====
  // 计算当前可见节点列表: 搜索过滤优先 (平铺); 否则按 COLLAPSED 收起子树。
  // DFS 顺序遍历, 遇到 collapsed 节点时记 hideFromDepth, 跳过所有 depth > 它的后续节点
  // (这些是它的后代), 直到 depth <= 它 (退出该子树)。
  function visibleNodesList() {
    if (FILTERED_INDICES !== null) {
      return FILTERED_INDICES.map(function (i) { return ALL_NODES[i]; });
    }
    var hasAnyCollapse = false;
    for (var k in COLLAPSED) { hasAnyCollapse = true; break; }
    if (!hasAnyCollapse) return ALL_NODES;
    var out = [];
    var hideFromDepth = Infinity;
    for (var i = 0; i < ALL_NODES.length; i++) {
      var n = ALL_NODES[i];
      if (n.depth > hideFromDepth) continue;
      hideFromDepth = Infinity;
      out.push(n);
      if (COLLAPSED[n.nodeId]) hideFromDepth = n.depth;
    }
    return out;
  }

  function toggleCollapse(nodeId) {
    if (COLLAPSED[nodeId]) delete COLLAPSED[nodeId];
    else COLLAPSED[nodeId] = true;
    renderTreeVirtual();
  }

  // 大树重渲染可能阻塞 100ms+, 用 double rAF 让 spinner 先画上去再干活,
  // 否则用户感觉点了"卡一会"没反应。
  function runWithSpinner(btn, fn) {
    btn.classList.add('vt-loading');
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        try { fn(); } finally { btn.classList.remove('vt-loading'); }
      });
    });
  }

  function expandAll() {
    runWithSpinner($$('#vt_tree_expand_all'), function () {
      COLLAPSED = Object.create(null);
      renderTreeVirtual();
    });
  }

  function collapseAll() {
    runWithSpinner($$('#vt_tree_collapse_all'), function () {
      COLLAPSED = Object.create(null);
      for (var i = 0; i < ALL_NODES.length; i++) {
        var n = ALL_NODES[i];
        if (n.childs && n.childs.length) COLLAPSED[n.nodeId] = true;
      }
      renderTreeVirtual();
    });
  }

  function renderTreeVirtual() {
    var viewport = $$('#vt_tree_viewport');
    var sizer = $$('#vt_tree_sizer');
    var rows = $$('#vt_tree_rows');

    var list = visibleNodesList();
    sizer.style.height = (list.length * CONFIG.ROW_HEIGHT) + 'px';
    // 重置横向滚动撑高度: 新的树最大行宽未知, 从 0 重新累计
    _maxSeenRowWidth = 0;
    sizer.style.minWidth = '';

    // 重建 nodeId → visibleIndex 映射: scrollRowIntoView / 高频 hover 用它跳过 O(N) 扫描
    _visibleIndexByNodeId = {};
    for (var k = 0; k < list.length; k++) {
      _visibleIndexByNodeId[list[k].nodeId] = k;
    }

    // paint 内部用 lastStart/lastEnd 跳过同窗口重绘 (1px 滚不重画)。
    // 外层用 rAF 合帧, 快速滚动期间多次 scroll 事件只产 1 次 DOM 操作。
    var lastStart = -1, lastEnd = -1;
    var rafId = null;

    function paintNow() {
      rafId = null;
      // 已被新一轮 renderTreeVirtual 替换 → 当前闭包持的是旧 list, 不要再写 DOM
      if (_repaintTree !== schedulePaint) return;
      var st = viewport.scrollTop;
      var vh = viewport.clientHeight;
      var start = Math.max(0, Math.floor(st / CONFIG.ROW_HEIGHT) - CONFIG.ROW_BUFFER);
      var end = Math.min(list.length, Math.ceil((st + vh) / CONFIG.ROW_HEIGHT) + CONFIG.ROW_BUFFER);
      if (start === lastStart && end === lastEnd) return;
      lastStart = start; lastEnd = end;
      rows.style.transform = 'translateY(' + (start * CONFIG.ROW_HEIGHT) + 'px)';
      var frag = document.createDocumentFragment();
      var nextMap = {};
      for (var i = start; i < end; i++) {
        var node = list[i];
        var row = createRowDom(node);
        nextMap[node.nodeId] = row;
        frag.appendChild(row);
      }
      rows.innerHTML = '';
      rows.appendChild(frag);
      rowDomByNodeId = nextMap;
      // 测量当前可见行最大宽度, 撑开 sizer 让长 label / 深嵌套行能横向滚
      for (var k2 = 0; k2 < rows.children.length; k2++) {
        var rw = rows.children[k2].scrollWidth;
        if (rw > _maxSeenRowWidth) _maxSeenRowWidth = rw;
      }
      if (_maxSeenRowWidth > 0) sizer.style.minWidth = _maxSeenRowWidth + 'px';
      applySelectionAndHover();
    }

    function schedulePaint() {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(paintNow);
    }

    // 哨兵必须先注册再 paintNow, 否则首次 paint 的 stale-guard 直接 return → 树空白,
    // 用户滚一下才触发下一次 schedulePaint 时哨兵已生效, 这时才画出来。
    _repaintTree = schedulePaint;
    viewport.onscroll = schedulePaint;
    paintNow();
  }

  // 跟踪所有已渲染过的行的最大宽度, 用来撑出树的横向滚动空间。
  // 只增不减: 滚动时新行可能更宽, 但 sizer 不需要每次缩 (体验差),
  // 切换树时由 renderTreeVirtual 重置为 0。
  var _maxSeenRowWidth = 0;

  // phone-box 悬停到树滚动定位的延时句柄: 鼠标快划过的瞬时 hover 不该触发树滚动,
  // 跟 v1 体验保持一致, 停留 CONFIG.PHONE_HOVER_DELAY_MS 才定位。新 hover 会取消上一次。
  var _phoneBoxHoverTimer = null;

  function createRowDom(node) {
    var row = document.createElement('div');
    row.className = 'vt-row';
    if (node.depth > 0) row.classList.add('has-parent');
    row.setAttribute('data-node-id', node.nodeId);
    row.style.setProperty('--depth', node.depth);
    row.style.height = CONFIG.ROW_HEIGHT + "px";

    // 折叠三角 (有子节点时可点; 叶子留空位保持对齐)。
    // 不绑事件 — 树容器上的 delegation 通过 .vt-tick.clickable 类区分点 tick 还是点行。
    var tick = document.createElement('span');
    tick.className = 'vt-tick';
    var hasChildren = !!(node.childs && node.childs.length);
    if (hasChildren) {
      tick.innerHTML = COLLAPSED[node.nodeId] ? CHEVRON_COLLAPSE : CHEVRON_EXPAND;
      tick.classList.add('clickable');
    } else {
      tick.classList.add('leaf');
    }
    row.appendChild(tick);

    // 控件类型图标:
    //   - 有子节点 (容器) → 文件夹图标 + 子控件数徽章 (无视具体 type)
    //   - 无子节点 → 按 type 取图标; 都不匹配用 · 占位
    //   所有图标都 14×14 等宽, 保证文字纵向对齐。
    var iconEl = document.createElement('span');
    iconEl.className = 'vt-type-icon';
    if (hasChildren) {
      iconEl.classList.add('folder');
      // 折叠 → 闭合文件夹; 展开 → 敞口文件夹 (前后双面板, 像 VSCode 资源管理器)
      iconEl.innerHTML = COLLAPSED[node.nodeId] ? FOLDER_CLOSED : FOLDER_OPEN;
    } else if (node._iconSvg) {
      iconEl.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + node._iconSvg + '</svg>';
    } else {
      iconEl.classList.add('placeholder');
      iconEl.textContent = '·';
    }
    row.appendChild(iconEl);

    // 类型名
    var type = document.createElement('span');
    type.className = 'vt-type' + (node.clickable ? ' clickable' : '');
    // 树里去掉冗余的 XCUIElementType 前缀(node.type 本身不变,属性面板/选择器仍用全名)
    type.textContent = (node.type || '?').replace(/^XCUIElementType/, '');
    row.appendChild(type);

    // 标签 (text 或 desc)
    var label = node.text || node.desc;
    if (label) {
      if (label.length > 60) label = label.slice(0, 60) + '…';
      var l = document.createElement('span');
      l.className = 'vt-label';
      l.textContent = label;
      row.appendChild(l);
    }

    // 搜索高亮
    if (FILTERED_INDICES !== null) row.classList.add('match');

    // 事件: 不挂 listener, 走 vt_tree_rows 上的 delegation (bindTreeRowsDelegation)。
    // 虚拟滚动每次 paint 重建 ~30-50 行, 之前要 ×4 个 addEventListener; 改用 delegation
    // 后总共 3 个 listener, 一次性挂在 rows 容器上, 永不重建。
    return row;
  }

  // 用 nodeId 反查节点: ALL_NODES 是 1-indexed dense 数组 (flatten 顺序赋的 id)
  function nodeById(nodeId) { return ALL_NODES[nodeId - 1] || null; }

  // 清掉所有 hover 痕迹: 鼠标完全离开 rows / stage 时调用,
  // 也用于虚拟滚动把被 hover 行从 DOM 移除时手动重置。
  function clearHoverState() {
    if (HOVER_NODE_ID !== null) {
      var oldBox = phoneBoxesByNodeId[HOVER_NODE_ID];
      if (oldBox) oldBox.classList.remove('hover');
      HOVER_NODE_ID = null;
      applySelectionAndHover();
    }
    clearTimeout(_phoneBoxHoverTimer);
  }

  // 一次性挂在 #vt_tree_rows 上的事件 delegation。
  // 关键: mouseenter/mouseleave 不冒泡, 改用 mouseover/mouseout + relatedTarget 检查
  // (避免在 row 内部元素间移动时重复 fire)。再加 mouseleave 兜底处理虚拟滚动 / 边界
  // 跳出等 mouseout 可能 miss 的场景。
  function bindTreeRowsDelegation() {
    var rows = $$('#vt_tree_rows');

    rows.addEventListener('mouseover', function (e) {
      var row = e.target.closest('.vt-row');
      if (!row) return;
      if (e.relatedTarget && row.contains(e.relatedTarget)) return;   // 同行内部移动, 忽略
      var node = nodeById(+row.getAttribute('data-node-id'));
      if (!node) return;
      // 切换 hover 节点时, 上一个 phone-box 的 .hover 也得清, 否则会留多个高亮
      if (HOVER_NODE_ID !== null && HOVER_NODE_ID !== node.nodeId) {
        var prevBox = phoneBoxesByNodeId[HOVER_NODE_ID];
        if (prevBox) prevBox.classList.remove('hover');
      }
      HOVER_NODE_ID = node.nodeId;
      applySelectionAndHover();
      var box = phoneBoxesByNodeId[node.nodeId];
      if (box) box.classList.add('hover');
      $$('#vt_viewcenter').textContent = nodeCenterStr(node);
    });

    // 鼠标完全离开树区域 (无论从哪边出去, 包括虚拟滚动让 hover 行消失的边界场景) → 清状态。
    // mouseleave 不冒泡, 但绑在 rows 上时鼠标完全离开 rows 一定 fire, 比 mouseout 可靠。
    rows.addEventListener('mouseleave', clearHoverState);

    rows.addEventListener('click', function (e) {
      var row = e.target.closest('.vt-row');
      if (!row) return;
      var node = nodeById(+row.getAttribute('data-node-id'));
      if (!node) return;
      // 点 tick (折叠三角) 只切折叠不选中; 点行内其他位置选中 + (有子节点的话)切折叠
      var tickHit = e.target.closest('.vt-tick.clickable');
      if (tickHit && row.contains(tickHit)) {
        toggleCollapse(node.nodeId);
        return;
      }
      selectNode(node);
      if (node.childs && node.childs.length) toggleCollapse(node.nodeId);
    });
  }

  function nodeCenterStr(node) {
    if (!node.rect) return '';
    var x = Math.round((node.rect.left + node.rect.right) / 2);
    var y = Math.round((node.rect.top + node.rect.bottom) / 2);
    return x + ', ' + y;
  }

  function applySelectionAndHover() {
    Object.keys(rowDomByNodeId).forEach(function (id) {
      var row = rowDomByNodeId[id];
      row.classList.remove('selected', 'hover-from-box');
      if (parseInt(id, 10) === SELECTED_NODE_ID) row.classList.add('selected');
      if (parseInt(id, 10) === HOVER_NODE_ID && HOVER_NODE_ID !== SELECTED_NODE_ID) row.classList.add('hover-from-box');
    });
  }

  function scrollRowIntoView(nodeId) {
    var idx = _visibleIndexByNodeId[nodeId];
    if (idx === undefined) return;
    var viewport = $$('#vt_tree_viewport');
    var targetTop = idx * CONFIG.ROW_HEIGHT;
    if (targetTop < viewport.scrollTop || targetTop + CONFIG.ROW_HEIGHT > viewport.scrollTop + viewport.clientHeight) {
      viewport.scrollTop = targetTop - viewport.clientHeight / 2 + CONFIG.ROW_HEIGHT;
    }
  }

  // ===== 搜索 + 全部展开/折叠 =====
  function bindTreeSearch() {
    var inp = $$('#vt_tree_search');
    var t;
    inp.addEventListener('input', function () {
      clearTimeout(t);
      t = setTimeout(function () { applyTreeSearch(inp.value); }, CONFIG.SEARCH_DEBOUNCE_MS);
    });
    inp.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { inp.value = ''; applyTreeSearch(''); }
    });
    $$('#vt_tree_expand_all').addEventListener('click', expandAll);
    $$('#vt_tree_collapse_all').addEventListener('click', collapseAll);
  }

  function applyTreeSearch(q) {
    q = (q || '').trim().toLowerCase();
    if (!q) {
      FILTERED_INDICES = null;
    } else {
      FILTERED_INDICES = [];
      for (var i = 0; i < ALL_NODES.length; i++) {
        var n = ALL_NODES[i];
        var hay = ((n.text || '') + ' ' + (n.desc || '') + ' ' + (n.id || '') + ' ' + (n.type || '')).toLowerCase();
        if (hay.indexOf(q) !== -1) FILTERED_INDICES.push(i);
      }
    }
    updateStats();
    renderTreeVirtual();
  }

  // ===== 手机预览 / phone-box overlay =====
  function loadScreen() {
    var img = $$('#vt_screen');
    var stage = $$('#vt_phone_stage');
    // 清旧的 box
    $$$('.vt-box', stage).forEach(function (b) { b.remove(); });
    phoneBoxesByNodeId = {};

    img.onload = function () {
      fitScreen();
      buildBoxes();
    };
    // 每次加 query 防缓存
    img.src = baseUrl + '/api/screen/capture?t=' + Date.now();
  }

  function fitScreen() {
    var img = $$('#vt_screen');
    var phone = $$('#vt_phone');
    var stage = $$('#vt_phone_stage');
    var maxW = phone.clientWidth - 20;
    var maxH = phone.clientHeight - 20;
    // ★ 显示比例:优先用截图自身 natural 尺寸(权威,绝不变形);没截图再退 modelConfig。
    var dispW, dispH;
    if (img.naturalWidth) { dispW = img.naturalWidth; dispH = img.naturalHeight; }
    else if (modelConfig) {
      dispW = modelConfig.noncompatWidthPixels || modelConfig.widthPixels;
      dispH = modelConfig.noncompatHeightPixels || modelConfig.heightPixels;
    } else { return; }
    var bl = (dispH > dispW) ? (dispH / maxH) : (dispW / maxW);
    var w = Math.round(dispW / bl);
    var h = Math.round(dispH / bl);
    img.style.width = w + 'px';
    img.style.height = h + 'px';
    stage.style.width = w + 'px';
    stage.style.height = h + 'px';
    // ★ box 映射用 pt 屏宽:modelConfig 有就用;没有(点模式 first)用 natural/scale 反推 pt。
    var ptW = (modelConfig && (modelConfig.noncompatWidthPixels || modelConfig.widthPixels)) || (img.naturalWidth / (cScale || 1));
    var ptH = (modelConfig && (modelConfig.noncompatHeightPixels || modelConfig.heightPixels)) || (img.naturalHeight / (cScale || 1));
    xDpi = ptW / w;
    yDpi = ptH / h;
  }

  function buildBoxes() {
    var stage = $$('#vt_phone_stage');
    var frag = document.createDocumentFragment();
    var items = [];
    for (var i = 0; i < ALL_NODES.length; i++) {
      var n = ALL_NODES[i];
      if (!n.rect) continue;
      var b = document.createElement('div');
      b.className = 'vt-box';
      b.style.left = (n.rect.left / xDpi) + 'px';
      b.style.top = (n.rect.top / yDpi) + 'px';
      var w = (n.rect.right - n.rect.left) / xDpi;
      var h = (n.rect.bottom - n.rect.top) / yDpi;
      b.style.width = w + 'px';
      b.style.height = h + 'px';
      b.setAttribute('data-node-id', n.nodeId);
      // 不挂 listener: stage 上的 delegation 接管 (bindPhoneStageDelegation), 给 2000+ 个 box 省 6000+ 个 listener
      phoneBoxesByNodeId[n.nodeId] = b;
      items.push({ box: b, area: w * h });
      frag.appendChild(b);
    }
    stage.appendChild(frag);
    // z-index 按面积排序 (小面积在上)
    items.sort(function (a, b) { return b.area - a.area; });
    items.forEach(function (it, idx) { it.box.style.zIndex = idx + 1; });
  }

  // 一次性挂在 #vt_phone_stage 上的事件 delegation。
  // box 数量随 dump 变化, 但 stage 节点稳定; listener 永不重建。
  function bindPhoneStageDelegation() {
    var stage = $$('#vt_phone_stage');

    stage.addEventListener('mouseover', function (e) {
      var box = e.target.closest('.vt-box');
      if (!box || box.parentElement !== stage) return;
      if (e.relatedTarget && box.contains(e.relatedTarget)) return;
      var node = nodeById(+box.getAttribute('data-node-id'));
      if (!node) return;
      // 切到新 box 时, 上一个 box 的 .hover 要清
      if (HOVER_NODE_ID !== null && HOVER_NODE_ID !== node.nodeId) {
        var prevBox = phoneBoxesByNodeId[HOVER_NODE_ID];
        if (prevBox) prevBox.classList.remove('hover');
      }
      HOVER_NODE_ID = node.nodeId;
      box.classList.add('hover');
      applySelectionAndHover();
      $$('#vt_viewcenter').textContent = nodeCenterStr(node);
      clearTimeout(_phoneBoxHoverTimer);
      _phoneBoxHoverTimer = setTimeout(function () {
        scrollRowIntoView(node.nodeId);
      }, CONFIG.PHONE_HOVER_DELAY_MS);
    });

    // 鼠标完全离开截图区域 → 清所有 hover 痕迹, 跟 rows 同思路
    stage.addEventListener('mouseleave', clearHoverState);

    stage.addEventListener('click', function (e) {
      // ★ 点模式:点击截图任意位置 → 取该点 px → 拉该点控件(点新点直接替换)
      if (currentMode === 1) {
        var img = $$('#vt_screen');
        var ir = img.getBoundingClientRect();
        var dx = e.clientX - ir.left, dy = e.clientY - ir.top;
        if (dx < 0 || dy < 0 || dx > ir.width || dy > ir.height) return;
        if (!img.naturalWidth || !ir.width) return;   // 截图没加载好
        // 显示偏移 → 设备 px:截图自然尺寸=设备 px,直接按比例映射(与 Node.at/tap 同 px 约定)
        pointXY = [Math.round(dx / ir.width * img.naturalWidth),
                   Math.round(dy / ir.height * img.naturalHeight)];
        updatePointUI();   // 选了点 → 隐藏提示
        refreshDump('');   // 带 mode=1 + x,y(px)→ 后端直取该点控件
        return;
      }
      var box = e.target.closest('.vt-box');
      if (!box || box.parentElement !== stage) return;
      var node = nodeById(+box.getAttribute('data-node-id'));
      if (!node) return;
      e.stopPropagation();
      clearTimeout(_phoneBoxHoverTimer);
      selectNode(node);
      scrollRowIntoView(node.nodeId);   // 点击是明确意图立即定位
    });
  }

  // ===== 节点选中 → 填属性面板 =====
  function selectNode(node) {
    SELECTED_NODE_ID = node.nodeId;
    openAttrPanel();
    fillAttrPanel(node);
    makeXml(node);
    applySelectionAndHover();
    // box selected 视觉
    $$$('.vt-box.selected').forEach(function (b) { b.classList.remove('selected'); });
    var box = phoneBoxesByNodeId[node.nodeId];
    if (box) box.classList.add('selected');
    $$('#vt_viewcenter').textContent = nodeCenterStr(node);
  }

  function openAttrPanel() {
    var grid = $$('.vt-grid');
    grid.classList.add('attr-open');
    // 恢复用户拖过的宽度 (在打开时设, 不影响关闭后的 0 默认)
    var saved = localStorage.getItem('vtree_attr_w');
    if (saved) grid.style.setProperty('--attr-w', saved);
    $$('#vt_attr').hidden = false;
    $$('#vt_esc_hint').style.display = '';
  }

  function closeAttrPanel() {
    var grid = $$('.vt-grid');
    grid.classList.remove('attr-open');
    grid.style.removeProperty('--attr-w');  // 让 CSS 默认 0px 接管, 释放空间给树
    $$('#vt_attr').hidden = true;
    $$('#vt_esc_hint').style.display = 'none';
    $$('#vt_xml_popup').style.display = 'none';
    hideAttrEditor();
    SELECTED_NODE_ID = null;
    $$$('.vt-box.selected').forEach(function (b) { b.classList.remove('selected'); });
    applySelectionAndHover();
  }

  // ===== 属性面板 DOM 初始化 =====
  function initAttrPanelDom() {
    // 基础属性 grid
    var basic = $$('#vt_basic_grid');
    BASIC_ATTRS.forEach(function (a) {
      basic.appendChild(makeAttrRow(a, true));
    });
    // traits 行:AX 特征位掩码(button/link/header...);只读显示名字 + 带 + 可加入选择器(.trait)。放范围上面。
    basic.appendChild(makeAttrRow({ key: 'trait', label: 'traits', tip: '控件的 AX 角色特征(按钮/文字/标题/选中…);点 + 按特征匹配 .trait("button");无特征显示 —', str: false, readonly: true }, true));
    // childCount 行:直接子节点数;+ 加入 .childCount(N) 条件(放范围上面)
    basic.appendChild(makeAttrRow({ key: 'childCount', label: '子项数', tip: '直接子节点数;+ 加入 .childCount(N)。容器多、叶子=0', str: false, readonly: true }, true));
    // 增加 rect 只读行(点查找已移到顶部「点模式」tab,这里不再放)
    basic.appendChild(makeAttrRow({ key: 'rect', label: '范围', tip: '在屏幕中的范围', str: false, readonly: true }, false));
    // 深度只读行:控件在树中的层级深度
    basic.appendChild(makeAttrRow({ key: 'depth', label: '深度', tip: '控件在树中的层级深度', str: false, readonly: true }, false));

    // 事件属性: 跟基础属性同款 attr-row, 用户可以改 True/False
    var ev = $$('#vt_event_grid');
    EVENT_ATTRS.forEach(function (a) {
      ev.appendChild(makeAttrRow(a, true));
    });

    // 关系
    var rel = $$('#vt_relation_grid');
    RELATION_ATTRS.forEach(function (a) { rel.appendChild(makeAttrRow(a, true)); });

    // 动作
    var act = $$('#vt_action_grid');
    ACTION_ATTRS.forEach(function (a) { act.appendChild(makeAttrRow(a, true)); });

    // 查找方式:等待查找(ms)改值 → 实时更新生成代码的 .find(ms) 尾巴
    var fw = $$('#p_i_findwait');
    if (fw) fw.addEventListener('input', function () { renderSelectorCode(); });
  }

  function makeAttrRow(a, hasAdd) {
    var row = document.createElement('div');
    row.className = 'vt-attr-row';
    row.title = a.tip || '';

    // 中文 label + 英文方法名并排: 老版只显示中文, 用户对不上脚本里 .text() / .click() 等 a.key,
    // 反馈"属性面板少了"。中文为主走父 span 默认色, 英文小一号 monospace 灰字辅助。
    var k = document.createElement('span');
    k.className = 'vt-attr-key';
    k.appendChild(document.createTextNode(a.label));
    var en = document.createElement('span');
    en.className = 'vt-attr-key-en';
    en.textContent = a.key;
    k.appendChild(en);
    row.appendChild(k);

    var inp = document.createElement('input');
    inp.className = 'vt-attr-input';
    inp.type = 'text';
    inp.id = 'p_i_' + a.key;
    inp.placeholder = a.placeholder || '';
    if (a.readonly) inp.readOnly = true;
    row.appendChild(inp);

    if (hasAdd) {
      // 字符串属性(name/label/value/title/type):+ 左侧加匹配模式切换 = ~ .*(默认精确)
      var modeBtn = null;
      if (MATCH_KEYS[a.key]) {
        modeBtn = document.createElement('button');
        modeBtn.className = 'vt-attr-mode';
        modeBtn.setAttribute('data-mode', '0');
        modeBtn.textContent = MODE_SYM[0];
        modeBtn.title = '匹配模式:精确(=)→ 包含(~)→ 正则(.*),点击循环';
        modeBtn.addEventListener('click', function () {
          var m = (parseInt(modeBtn.getAttribute('data-mode'), 10) + 1) % 3;
          modeBtn.setAttribute('data-mode', String(m));
          modeBtn.textContent = MODE_SYM[m];
          modeBtn.title = '匹配模式:' + MODE_TIP[m] + '(点击循环 = ~ .*)';
        });
        row.appendChild(modeBtn);
      }

      var btn = document.createElement('button');
      btn.className = 'vt-attr-add';
      btn.id = 'p_add_' + a.key;
      btn.textContent = '+';
      btn.title = '加入选择器 (可重复点击叠加多个条件; 删除走代码区的属性 chip)';
      // v1 协议: + 永远是追加, 不 toggle 不去重。同 key 可重复加 (例 .child(1).child(2)
      // 这种关系链, 或多次 .text() OR 匹配)。要移除某条 → 点底部代码区里的 chip → 编辑器 → 删除。
      btn.addEventListener('click', function () {
        // 按当前匹配模式加入(无切换钮的属性 = 精确 0)
        var m = modeBtn ? parseInt(modeBtn.getAttribute('data-mode'), 10) : 0;
        if (a.key === 'trait') {
          // traits:按识别出的特征名字逐个加 .trait("button");没有可识别特征就提示,不静默
          var ns = (inp.dataset.names || '').split(',').filter(Boolean);
          if (!ns.length) { toast('该控件没有可识别的特征(button/staticText 等),用 label/type 筛吧'); return; }
          ns.forEach(function (n) { appendSelectorAttr('trait', n, 0); });
        } else {
          appendSelectorAttr(a.key, inp.value, m);
        }
        // 加完轻闪一下 + 反馈, 不留任何持久态
        btn.classList.add('flash');
        setTimeout(function () { btn.classList.remove('flash'); }, CONFIG.BUTTON_FLASH_MS);
      });
      row.appendChild(btn);
    }

    return row;
  }

  function fillAttrPanel(node) {
    BASIC_ATTRS.forEach(function (a) {
      var v = node[a.key];
      if (a.key === 'page') v = cActivity;
      var el = $$('#p_i_' + a.key);
      if (el) el.value = (v === null || v === undefined) ? '' : v;
    });
    // 事件属性: 节点实际值填到 input, 用户可编辑后再 + 加入选择器
    EVENT_ATTRS.forEach(function (a) {
      var v = node[a.key];
      var disp = (v === true || v === 'true') ? 'True'
              : (v === false || v === 'false') ? 'False' : '';
      var el = $$('#p_i_' + a.key);
      if (el) el.value = disp;
    });
    if (node.rect) {
      var _r = function (n) { return Math.round(n || 0); };   // 范围取整
      $$('#p_i_rect').value = _r(node.rect.left) + ',' + _r(node.rect.top) + ',' + _r(node.rect.right) + ',' + _r(node.rect.bottom);
    }
    var de = $$('#p_i_depth');   // 深度:树层级
    if (de) de.value = (node.depth == null ? '' : node.depth);
    var te = $$('#p_i_trait');   // traits:显示能识别的特征名字;dataset.names 供 + 生成 .trait("名")
    if (te) { var _ns = traitNames(node.traits); te.value = _ns.length ? _ns.join(', ') : '—'; te.dataset.names = _ns.join(','); }
    var ce = $$('#p_i_childCount');   // 子项数
    if (ce) ce.value = (node.childCount == null ? '' : node.childCount);
    // ★ 2026-06-23:选中节点即组装显示当前选择器(点模式→Selector(Selector.POINT,xy=...).find();
    //   其它模式→显示骨架/已加属性)。之前只有"加属性"才渲染,点模式不加属性 → #vt_code 一直空。
    renderSelectorCode();
  }

  // AX traits 位 → 名字(只认 UIAccessibilityTraits 标准位;1<<33 等内部标记忽略)。
  var TRAIT_BITS = [[1, 'button'], [2, 'link'], [4, 'image'], [8, 'selected'],
    [16, 'playsSound'], [32, 'keyboardKey'], [64, 'staticText'], [128, 'summary'],
    [256, 'disabled'], [512, 'updatesFreq'], [1024, 'mediaSession'], [2048, 'adjustable'],
    [4096, 'directInteraction'], [8192, 'pageTurn'], [65536, 'header']];
  // 控件 traits 里能识别出来的特征名字数组(过滤掉内部高位)
  function traitNames(t) {
    t = Number(t) || 0;
    var names = [];
    TRAIT_BITS.forEach(function (p) { if (t & p[0]) names.push(p[1]); });
    return names;
  }
  // 显示:只给名字(看得懂),没有就 "—"(不再露那串内部大数字)
  function traitsStr(t) {
    var names = traitNames(t);
    return names.length ? names.join(', ') : '—';
  }

  // ===== 选择器构建 =====
  function appendSelectorAttr(key, val, mode) {
    var no = { key: key, value: val ? [val] : [], id: _selAttrIdSeq++, mode: mode || 0 };
    if (REPEAT_KEYS.indexOf(key) !== -1) {
      selector.sels.push({ type: 1, link: [no] });
    } else {
      // 不重复 key 可以并列
      if (selector.sels.length && selector.sels[selector.sels.length - 1].type === 0) {
        selector.sels[selector.sels.length - 1].link.push(no);
      } else {
        selector.sels.push({ type: 0, link: [no] });
      }
    }
    renderSelectorCode();
  }

  function renderSelectorCode() {
    var box = $$('#vt_code');
    box.innerHTML = '';
    var head = document.createElement('a');
    head.textContent = selectorHead();
    box.appendChild(head);

    selector.sels.forEach(function (seq) {
      seq.link.forEach(function (it) {
        var k = it.key;
        var v = it.value[0];
        if (v === undefined) v = '';
        var s = attrCode(k, v, it.mode || 0);
        var chip = document.createElement('a');
        chip.className = 'attr-chip';
        chip.textContent = s;
        chip.setAttribute('data-id', it.id);
        chip.setAttribute('data-key', k);
        chip.setAttribute('data-value', v);
        chip.setAttribute('data-mode', it.mode || 0);
        chip.addEventListener('click', openAttrEditor);
        box.appendChild(chip);
      });
    });

    var findstr = (find_type === 1) ? findTail('find') : findTail('find_all');
    selector.find = find_type;
    var tail = document.createElement('a');
    tail.textContent = findstr;
    box.appendChild(tail);
  }

  function selectorString() {
    var s = selectorHead();
    selector.sels.forEach(function (seq) {
      seq.link.forEach(function (it) {
        var k = it.key;
        var v = it.value[0];
        if (v === undefined) v = '';
        s += attrCode(k, v, it.mode || 0);
      });
    });
    s += (find_type === 1) ? findTail('find') : findTail('find_all');
    return s;
  }

  // ===== 属性面板事件 =====
  function bindAttrPanelEvents() {
    $$('#vt_attr_close').addEventListener('click', closeAttrPanel);

    // xpath 行: 跟普通 attr-row 一致, + 按钮 toggle active 切换是否加入选择器
    var xp = $$('#p_i_xpath');
    var xpAdd = $$('#p_add_xpath');
    xp.addEventListener('focus', function () {
      if (SELECTED_NODE_ID) showXmlPopup();
    });
    xpAdd.addEventListener('click', function () {
      if (xpAdd.classList.contains('active')) {
        selector.xpath = '';
        xpAdd.classList.remove('active');
      } else {
        selector.xpath = xp.value;
        xpAdd.classList.add('active');
      }
      renderSelectorCode();
    });
    xp.addEventListener('input', function () {
      if (xpAdd.classList.contains('active')) {
        selector.xpath = xp.value;
        renderSelectorCode();
      }
    });
  }

  function bindFooterActions() {
    // 查找模式 segmented control: 一个=1, 全部=99999 (沿用 v1 协议)
    var findOne = $$('#vt_find_one');
    var findAll = $$('#vt_find_all');
    findOne.addEventListener('click', function () {
      find_type = 1;
      findOne.classList.add('active');
      findAll.classList.remove('active');
      renderSelectorCode();
    });
    findAll.addEventListener('click', function () {
      find_type = 99999;
      findAll.classList.add('active');
      findOne.classList.remove('active');
      renderSelectorCode();
    });

    var tryBtn = $$('#vt_btn_try');
    tryBtn.addEventListener('click', function () {
      if (selector.sels.length === 0 && !selector.xpath && !(currentMode === 1 && pointXY)) {
        toast('请先加入至少一个属性条件', 'error');
        return;
      }
      var s = selectorBackendJson();   // iOS {sel:[{key,params}],find} 格式
      enterFilterMode(selectorString());
      refreshDump(s, { keepPanel: true, trigger: tryBtn });
    });

    $$('#vt_btn_copy').addEventListener('click', function () {
      clipboardCopy(selectorString());
      toast('已复制选择器代码');
    });

    $$('#vt_btn_reset').addEventListener('click', function () {
      selector = { sels: [], xpath: '', find: 0 };
      find_type = 1;
      $$('#p_i_xpath').value = '';
      $$('#p_add_xpath').classList.remove('active');   // xpath 是单值, 仍然是 toggle, 需重置
      $$('#vt_find_one').classList.add('active');
      $$('#vt_find_all').classList.remove('active');
      renderSelectorCode();
    });

    // 顶部筛选 toolbar: 清除 / 复制
    var filterClear = $$('#vt_filter_clear');
    filterClear.addEventListener('click', function () {
      exitFilterMode();
      refreshDump('', { trigger: filterClear });
    });
    $$('#vt_filter_copy').addEventListener('click', function () {
      clipboardCopy($$('#vt_filter_code').textContent);
      toast('已复制选择器');
    });
  }

  // ===== Tree toolbar 筛选态切换 =====
  function enterFilterMode(selStr) {
    $$('#vt_tree_toolbar').classList.add('filtering');
    $$('#vt_filter_code').textContent = selStr;
    $$('#vt_filter_code').title = selStr;
    $$('#vt_filter_count').textContent = '...';   // 数据回来后由 refreshDump 更新
    // 关掉树搜索过滤, 用筛选结果当全集
    $$('#vt_tree_search').value = '';
    FILTERED_INDICES = null;
  }

  function exitFilterMode() {
    $$('#vt_tree_toolbar').classList.remove('filtering');
  }

  // ===== XML 辅助弹窗 =====
  function bindXmlPopup() {
    $$('#vt_xml_close').addEventListener('click', function () {
      $$('#vt_xml_popup').style.display = 'none';
    });
  }

  function makeXml(node) {
    // 列出所有 xpath 可用属性, 即使值为空也保留 — 用户经常需要 @text='' 这种空匹配
    var keys = ['id', 'text', 'desc', 'type', 'packageName', 'path', 'hintText',
      'childCount', 'inputType', 'drawingOrder', 'depth', 'maxTextLength',
      'clickable', 'checkable', 'checked', 'editable', 'longClickable',
      'focusable', 'focused', 'visible'];
    var typeName = node.type || 'View';

    // 顶部标签头标题更新
    var titleType = $$('#vt_xml_node_type');
    if (titleType) titleType.textContent = typeName;

    var body = $$('#vt_xml_body');
    body.innerHTML = '';

    // <Type
    var tagLine = document.createElement('div');
    tagLine.className = 'vt-xml-tag-line';
    tagLine.setAttribute('data-copy', typeName);
    tagLine.innerHTML = '&lt;' + escapeHtml(typeName)
      + '<span class="copy-hint">点击复制标签名</span>';
    body.appendChild(tagLine);

    function appendAttr(k, v) {
      var line = document.createElement('div');
      line.className = 'vt-xml-line';
      var isEmpty = (v === null || v === undefined || v === '');
      if (isEmpty) line.classList.add('empty');
      var vstr = isEmpty ? '' : String(v);
      // 点击整行复制 xpath 片段
      line.setAttribute('data-attr', k);
      line.setAttribute('data-val', vstr);
      line.innerHTML =
        '<span class="indent">  </span>' +
        '<span class="vt-xml-attr">' + k + '</span>' +
        '<span class="vt-xml-eq">=</span>' +
        '"<span class="vt-xml-val">' + escapeHtml(vstr) + '</span>"' +
        '<span class="copy-hint">复制 @' + k + "='" + (vstr.length > 20 ? vstr.slice(0, 20) + '…' : vstr) + "'</span>";
      body.appendChild(line);
    }

    keys.forEach(function (k) { appendAttr(k, node[k]); });
    if (node.rect) {
      var r = node.rect.left + ',' + node.rect.top + ',' + node.rect.right + ',' + node.rect.bottom;
      appendAttr('rect', r);
    }

    // />
    var closeLine = document.createElement('div');
    closeLine.className = 'vt-xml-close-line';
    closeLine.textContent = '/>';
    body.appendChild(closeLine);

    // 单一事件委托代替每行一个 listener
    body.onclick = function (e) {
      var tagEl = e.target.closest && e.target.closest('.vt-xml-tag-line');
      if (tagEl) {
        clipboardCopy(tagEl.getAttribute('data-copy'));
        toast('已复制标签 ' + tagEl.getAttribute('data-copy'));
        return;
      }
      var lineEl = e.target.closest && e.target.closest('.vt-xml-line');
      if (lineEl) {
        var a = lineEl.getAttribute('data-attr');
        var v = lineEl.getAttribute('data-val') || '';
        clipboardCopy("@" + a + "='" + v + "'");
        toast("已复制 @" + a + (v ? '' : ' (空值)'));
      }
    };
  }

  // 弹窗显示前根据 attr panel 状态算 right, 避免被挡住
  function showXmlPopup() {
    var popup = $$('#vt_xml_popup');
    var grid = $$('.vt-grid');
    if (grid.classList.contains('attr-open')) {
      var attrW = parseInt(getComputedStyle(grid).getPropertyValue('--attr-w'), 10) || 480;
      popup.style.right = (attrW + 12) + 'px';
    } else {
      popup.style.right = '12px';
    }
    popup.style.display = 'flex';
  }

  function escapeHtml(s) {
    if (s === null || s === undefined) return '';
    return String(s).replace(/[&<>"']/g, function (m) { return HTML_ESCAPE_MAP[m]; });
  }

  // ===== 属性 chip 编辑器 =====
  function openAttrEditor(e) {
    var el = e.currentTarget;
    var rect = el.getBoundingClientRect();
    attrEditingId = el.getAttribute('data-id');
    var k = el.getAttribute('data-key');
    var v = el.getAttribute('data-value');
    $$('#vt_editor_title').textContent = k;
    $$('#vt_editor_input').value = v || '';
    var editor = $$('#vt_editor');
    editor.style.display = 'block';
    editor.style.left = Math.min(window.innerWidth - 280, rect.left) + 'px';
    editor.style.top = (rect.top - 60) + 'px';
    $$('#vt_editor_input').focus();
  }

  function hideAttrEditor() {
    $$('#vt_editor').style.display = 'none';
    attrEditingId = null;
  }

  function bindAttrEditor() {
    $$('#vt_editor_close').addEventListener('click', hideAttrEditor);
    $$('#vt_editor_del').addEventListener('click', function () {
      if (attrEditingId === null) return;
      selector.sels = selector.sels.map(function (seq) {
        seq.link = seq.link.filter(function (it) { return String(it.id) !== String(attrEditingId); });
        return seq;
      }).filter(function (seq) { return seq.link.length > 0; });
      hideAttrEditor();
      renderSelectorCode();
    });
    $$('#vt_editor_submit').addEventListener('click', function () {
      if (attrEditingId === null) return;
      var nv = $$('#vt_editor_input').value;
      selector.sels.forEach(function (seq) {
        seq.link.forEach(function (it) {
          if (String(it.id) === String(attrEditingId)) {
            it.value = nv ? [nv] : [];
          }
        });
      });
      hideAttrEditor();
      renderSelectorCode();
    });
    $$('#vt_editor_input').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') $$('#vt_editor_submit').click();
      if (e.key === 'Escape') hideAttrEditor();
    });
  }

  // ===== 分隔条拖拽 (左侧 = 手机栏宽; 右侧 = 属性栏宽) =====
  function bindResizer() {
    var grid = $$('.vt-grid');

    // ---- 左分隔条: 调手机预览宽度 ----
    setupDrag($$('.vt-resizer-1'), {
      cssVar: '--phone-w',
      storageKey: 'vtree_phone_w',
      defaultPx: 320,
      min: 180,
      maxFromRight: 300,
      // 拖拽中实时跑 fitScreen 让图片按比例同步缩 (CSS 没 max-width 兜底, 否则会变形),
      // box 重建是 O(N) 太贵, 只在 onEnd 跑一次
      onMove: fitScreen,
      onEnd: function () {
        fitScreen();
        $$$('.vt-box', $$('#vt_phone_stage')).forEach(function (b) { b.remove(); });
        phoneBoxesByNodeId = {};
        buildBoxes();
      }
    });

    // ---- 右分隔条: 调属性面板宽度 ----
    setupDrag($$('.vt-resizer-2'), {
      cssVar: '--attr-w',
      storageKey: 'vtree_attr_w',
      defaultPx: 480,
      min: 320,
      maxFromRight: 0,
      invert: true,  // 向左拖增宽
      maxAbs: 800
    });

    // 恢复手机栏宽度 (attr-w 在 openAttrPanel 里恢复, 因为关闭时要让出空间走 CSS 默认 0)
    var savedPhone = localStorage.getItem('vtree_phone_w');
    if (savedPhone) grid.style.setProperty('--phone-w', savedPhone);
  }

  function setupDrag(rsz, opts) {
    if (!rsz) return;
    var grid = $$('.vt-grid');
    var startX, startW;
    var dragging = false;
    rsz.addEventListener('mousedown', function (e) {
      dragging = true;
      rsz.classList.add('dragging');
      startX = e.pageX;
      startW = parseInt(grid.style.getPropertyValue(opts.cssVar) || getComputedStyle(grid).getPropertyValue(opts.cssVar), 10) || opts.defaultPx;
      e.preventDefault();
    });
    document.addEventListener('mousemove', function (e) {
      if (!dragging) return;
      var delta = e.pageX - startX;
      if (opts.invert) delta = -delta;
      var max = opts.maxAbs || (window.innerWidth - opts.maxFromRight);
      var nw = Math.max(opts.min, Math.min(max, startW + delta));
      grid.style.setProperty(opts.cssVar, nw + 'px');
      // 拖拽过程中实时跑轻量回调 (例如 fitScreen 让图片保比例跟着缩),
      // 重活 (rebuild boxes) 留到 onEnd 跑一次
      if (opts.onMove) opts.onMove();
    });
    document.addEventListener('mouseup', function () {
      if (!dragging) return;
      dragging = false;
      rsz.classList.remove('dragging');
      var w = grid.style.getPropertyValue(opts.cssVar);
      if (w && opts.storageKey) localStorage.setItem(opts.storageKey, w);
      if (opts.onEnd) opts.onEnd();
    });
  }

  // ===== 全局快捷键 =====
  function bindGlobalShortcuts() {
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        if ($$('#vt_editor').style.display === 'block') {
          hideAttrEditor();
          return;
        }
        if ($$('#vt_xml_popup').style.display === 'flex') {
          $$('#vt_xml_popup').style.display = 'none';
          return;
        }
        closeAttrPanel();
        return;
      }
      // Ctrl+F / Cmd+F → 聚焦树搜索
      if ((e.ctrlKey || e.metaKey) && e.key === 'f') {
        e.preventDefault();
        $$('#vt_tree_search').focus();
      }
      // 数字 1/2/3/4 切模式 (没在输入框时)
      var ae = document.activeElement;
      if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA')) return;
      if (e.key === '1') switchMode(0);
      else if (e.key === '2') switchMode(1);
      else if (e.key === '3') switchMode(6);
      else if (e.key === '4') switchMode(9);
    });

    // 点击空白关属性面板
    $$('#vt_phone').addEventListener('click', function (e) {
      if (e.target === $$('#vt_phone') || e.target === $$('#vt_phone_stage') || e.target === $$('#vt_screen')) {
        closeAttrPanel();
      }
    });
  }

  // ===== 窗口大小变化 -> 重 fit (debounce 防 drag 期间反复重建 box) =====
  var _resizeTimer = null;
  window.addEventListener('resize', function () {
    if (_repaintTree) _repaintTree();
    if (!modelConfig) return;
    clearTimeout(_resizeTimer);
    _resizeTimer = setTimeout(function () {
      fitScreen();
      $$$('.vt-box', $$('#vt_phone_stage')).forEach(function (b) { b.remove(); });
      phoneBoxesByNodeId = {};
      buildBoxes();
    }, CONFIG.RESIZE_DEBOUNCE_MS);
  });

  // ===== 预加载淡出 =====
  window.addEventListener('load', function () {
    setTimeout(function () {
      var pl = $$('#vt_preloader');
      if (pl) pl.classList.add('hide');
    }, 150);
  });

})();

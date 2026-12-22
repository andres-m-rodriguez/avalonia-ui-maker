/* Avalonia UI Maker designer UI. Plain JS, no dependencies.
 * The backend owns all parsing, editing and Avalonia knowledge; this script renders what it receives and sends
 * intents back through window.DesignerHost (ui/host.js), the only link to the outside (see intentions.md). */
(function () {
  'use strict';

  const bridge = window.DesignerHost;

  // ------------------------------------------------------------------ state
  const S = {
    dctx: [],
    drawerPeek: new Set(), // DrawerPage paths opened in the designer only, to edit the drawer
    drawerShut: new Set(), // DrawerPage paths open in the file (IsOpen) but closed in the designer, to see the page
    treeClosed: new Set(), // collapsed rows of the Controls tree
    treeFor: null,
    treeClosedKey: '',
    ctlTrees: {},
    catalog: null,
    bindables: null,
    pages: null,
    resources: [],
    template: null,
    tree: null,
    errors: [],
    fileKind: 'Window',
    tplWidth: 360,
    selection: [], // paths, last is primary
    zoom: 1,
    showSpacing: true,
    gridSize: 8,
    theme: 'light',
    sortAlpha: false,
    propsAlpha: false,
    trackText: false,
    tab: 'props',
    toolboxFilter: '',
    collapsed: { toolbox: false, props: false },
    propsSig: '',
    drag: null,
    clipboardHasData: false,
    comp: null, // the component this file is (Create component), or null
    compRec: null, // the pseudo-class of the state being recorded, or null for Normal
    compView: 'design',
  };
  const saved = bridge.getState() || {};
  if (saved.zoom) S.zoom = saved.zoom;
  if (saved.showSpacing === false) S.showSpacing = false;
  if (saved.theme) S.theme = saved.theme;
  if (saved.propsAlpha) S.propsAlpha = saved.propsAlpha;
  if (saved.trackText) S.trackText = true;
  if (saved.sortAlpha) S.sortAlpha = saved.sortAlpha;
  if (saved.collapsed) S.collapsed = saved.collapsed;
  if (saved.studioThemes) S.studioThemes = saved.studioThemes;
  S.gridLines = saved.gridLines === undefined ? true : !!saved.gridLines;
  // Where the preview window sits on the canvas, in canvas pixels (top left of the frame).
  const FRAME_HOME = { x: 40, y: 40 };
  S.framePos = saved.framePos && Number.isFinite(saved.framePos.x) && Number.isFinite(saved.framePos.y) ? saved.framePos : { ...FRAME_HOME };
  /** Scroll room panning has made past the preview, so the canvas does not shrink under the pointer. */
  S.panRoom = { w: 0, h: 0 };
  /** Sizes the size bar offers. The preview takes them on; the file keeps its own Width and Height. */
  const PREVIEW_SIZES = {
    phone: { label: 'Phone', w: 390, h: 844 },
    tablet: { label: 'Tablet', w: 768, h: 1024 },
    desktop: { label: 'Desktop', w: 1280, h: 800 },
  };
  const PREVIEW_MIN = 100, PREVIEW_MAX = 4000;
  /** The preview size: null for the size of the file, a preset, or a custom width (height from the file). */
  S.preview = saved.preview && (PREVIEW_SIZES[saved.preview.kind] || (saved.preview.kind === 'custom' && Number.isFinite(saved.preview.w))) ? saved.preview : null;
  /** Widths the user dragged the sidebars to: l (left panels), r (Properties), csNav and csPanel (Class studio). */
  S.sideW = saved.sideW && typeof saved.sideW === 'object' ? saved.sideW : {};
  const persist = () => bridge.setState({ sideW: S.sideW, studioThemes: S.studioThemes, zoom: S.zoom, showSpacing: S.showSpacing, theme: S.theme, propsAlpha: S.propsAlpha, trackText: S.trackText, sortAlpha: S.sortAlpha, collapsed: S.collapsed, gridLines: S.gridLines, framePos: S.framePos, preview: S.preview });

  const $ = (sel, root) => (root || document).querySelector(sel);
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };

  // ------------------------------------------------------------------ tree helpers
  function walk(node, fn, parent) {
    fn(node, parent);
    node.children.forEach((c) => walk(c, fn, node));
    if (node.paneChildren) node.paneChildren.forEach((c) => walk(c, fn, node));
  }
  const pathIndex = new Map();
  function reindex() {
    pathIndex.clear();
    if (!S.tree) return;
    walk(S.tree, (n, p) => pathIndex.set(n.path, { node: n, parent: p }));
    // items of a list resource (ItemsSource="{StaticResource K}"): selectable, their parent the list showing them
    walk(S.tree, (n) => { if (n.resourceItems) for (const c of n.resourceItems.items) if (!pathIndex.has(c.path)) pathIndex.set(c.path, { node: c, parent: n }); });
  }
  /** The items a list holds: its own children, or the items of the list resource its ItemsSource names. */
  function listItemsOf(list) {
    return list.resourceItems ? list.resourceItems.items : list.children;
  }
  function findByPath(_t, path) {
    const e = pathIndex.get(path);
    return e ? e.node : null;
  }
  function parentOf(path) {
    const e = pathIndex.get(path);
    return e ? e.parent : null;
  }
  function typeInfo(local) {
    return (S.catalog && S.catalog.types[local]) || null;
  }
  function kindOf(node) {
    const t = typeInfo(node.local);
    if (t && t.container === 'items' && node.attrs && node.attrs.ItemsSource) return 'none';
    return t ? t.container : 'none';
  }
  /** The item type a list holds as fixed items: ListBoxItem in a ListBox, ComboBoxItem in a ComboBox (from the backend). */
  let LIST_ITEM_TAG = {};
  /** The class a list's items are, when its ItemTemplate names one of the project (x:DataType): name, ns and members. */
  function listDataType(list) {
    const t = list && list.itemTemplateType;
    if (!t || /^(String|Int32|Int64|Double|Boolean|Object)$/.test(t)) return null;
    return (S.itemTypes && S.itemTypes[t]) || null;
  }
  /** The class of an item written as data in its list (<local:NavItem .../> in a ListBox whose template shows NavItem). */
  function dataItemType(n) {
    if (!n || typeInfo(n.local)) return null;
    const p = parentOf(n.path);
    return p && p.itemTemplateType === n.local ? (listDataType(p) || { name: n.local, ns: '', members: [], missing: true }) : null;
  }
  /** Adds one fixed item to a ListBox or ComboBox (at index, else at the end), named Item N after the ones it has. */
  function addListItem(list, index) {
    const tag = LIST_ITEM_TAG[list.local];
    if (!tag) return;
    const res = list.resourceItems;
    if (list.attrs.ItemsSource && !res) { toast('This list takes its items from ItemsSource. Clear ItemsSource to give it fixed items.'); return; }
    const label = 'Item ' + (listItemsOf(list).length + 1);
    const dt = listDataType(list);
    let op;
    if (dt) {
      // an item of the template's class, its first text property named so it shows
      const texts = dt.members.filter((m) => m.kind === 'string');
      const first = ['Title', 'Name', 'Header', 'Text', 'Label', 'Content'].map((k) => texts.find((m) => m.name === k)).find(Boolean) || texts[0];
      op = { type: 'insert', parent: list.path, tag: dt.name, ns: dt.ns, attrs: first ? { [first.name]: label } : {} };
    } else op = { type: 'insert', parent: list.path, tag, attrs: { Content: label } };
    if (res) op.parent = res.path;
    if (index !== undefined) op.index = index;
    sendOps([op]);
  }
  /** Avalonia 12 pages that arrange other pages: as the root of a file they are drawn as themselves. */
  const PAGE_HOSTS = new Set(['TabbedPage', 'CarouselPage', 'DrawerPage']);
  /** Controls with a second slot beside their content (SplitView.Pane, DrawerPage.Drawer). */
  const PANE_HOSTS = new Set(['SplitView', 'DrawerPage']);
  /** How the root of the file takes children: a page host as itself, anything else as one content. */
  function rootKind(node) {
    return PAGE_HOSTS.has(node.local) ? kindOf(node) : 'single';
  }
  /** The child page a TabbedPage or CarouselPage shows: SelectedIndex, else the first. */
  function selectedPageIndex(n) {
    const idx = parseNum(n.attrs.SelectedIndex);
    return Math.max(0, Math.min(n.children.length - 1, idx !== null ? idx : 0));
  }
  function indexIn(parent, node) {
    return parent.children.indexOf(node);
  }

  // ------------------------------------------------------------------ value parsing
  /**
   * A value as the app would see it: {DynamicResource Key} and {StaticResource Key} are looked up in the project's
   * resources and the Fluent theme, following a resource that points at another one. Anything else is returned as is.
   */
  /** A resource as the canvas theme sees it: the Light or Dark value when it has them, else its own. */
  function themedRes(r) {
    if (!r || !r.themes) return r;
    return r.themes[S.theme === 'dark' ? 'Dark' : 'Light'] || r.themes.Default || r.themes[S.theme === 'dark' ? 'Light' : 'Dark'] || r;
  }
  function resolveValue(v, depth) {
    let s = v === undefined || v === null ? v : String(v).trim();
    for (let i = 0; i < (depth || 6) && typeof s === 'string'; i++) {
      const m = /^\{\s*(?:Dynamic|Static)Resource\s+(?:ResourceKey=)?([\w.]+)\s*\}$/.exec(s);
      if (!m) break;
      const r = themedRes((S.resources || []).find((x) => x.key === m[1] && x.kind !== 'style'));
      if (r && r.gradient) { const css = gradientCss(r.gradient); return css ? 'css:' + css : null; }
      if (!r || r.value === undefined || r.value === '') return null;
      s = String(r.value).trim();
    }
    return s;
  }
  function colorToCss(v) {
    if (v === undefined || v === null) return null;
    v = resolveValue(v);
    if (typeof v === 'string' && v.startsWith('css:')) return v.slice(4);
    if (!v || v.startsWith('{')) return null;
    if (v[0] === '#') {
      const h = v.slice(1);
      if (/^[0-9a-fA-F]{8}$/.test(h)) {
        const a = parseInt(h.slice(0, 2), 16) / 255;
        return `rgba(${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4, 6), 16)},${parseInt(h.slice(6, 8), 16)},${+a.toFixed(3)})`;
      }
      if (/^[0-9a-fA-F]{6}$/.test(h)) return '#' + h;
      if (/^[0-9a-fA-F]{4}$/.test(h)) {
        const a = parseInt(h[0] + h[0], 16) / 255;
        return `rgba(${parseInt(h[1] + h[1], 16)},${parseInt(h[2] + h[2], 16)},${parseInt(h[3] + h[3], 16)},${+a.toFixed(3)})`;
      }
      if (/^[0-9a-fA-F]{3}$/.test(h)) return '#' + h;
      return null;
    }
    if (/^[A-Za-z]+$/.test(v)) return v.toLowerCase();
    return null;
  }
  function parseNum(v) {
    if (v === undefined || v === null) return null;
    const s = String(resolveValue(v) ?? '').trim();
    if (s === '' || /^(nan|auto|infinity)$/i.test(s)) return null;
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  }
  function parseThickness(v) {
    v = resolveValue(v);
    if (v === undefined || v === null || String(v).trim() === '') return [0, 0, 0, 0];
    const p = String(v).split(/[ ,]+/).filter(Boolean).map(Number);
    if (p.some((n) => !Number.isFinite(n))) return [0, 0, 0, 0];
    if (p.length === 1) return [p[0], p[0], p[0], p[0]];
    if (p.length === 2) return [p[0], p[1], p[0], p[1]];
    if (p.length === 4) return p;
    return [0, 0, 0, 0];
  }
  const fmt = (n) => String(Math.round(n * 100) / 100);
  function thicknessToString(t) {
    const [l, tp, r, b] = t.map(fmt);
    if (l === tp && tp === r && r === b) return l;
    if (l === r && tp === b) return `${l},${tp}`;
    return `${l},${tp},${r},${b}`;
  }
  function parseDefs(v) {
    if (!v) return null;
    return String(v).split(',').map((s) => s.trim()).filter((s) => s !== '');
  }
  /** Tracks with limits as CSS: a limited track is clamped between its Min and Max; others as defsToCss. */
  function tracksToCss(tracks) {
    return tracks.map((t) => {
      const base = defsToCss([t.size]);
      if (t.min === undefined && t.max === undefined) return base;
      const lo = t.min !== undefined ? t.min + 'px' : (/^\d/.test(t.size) && !/\*$/.test(t.size) ? t.size + 'px' : base === 'auto' ? 'auto' : '0');
      const fixed = /^\d+(\.\d+)?$/.test(t.size) ? Math.max(Number(t.min ?? 0), Math.min(Number(t.size), Number(t.max ?? Infinity))) + 'px' : null;
      if (fixed) return fixed;
      const hi = t.max !== undefined ? t.max + 'px' : (/\*$/.test(t.size) ? (base.match(/,(.*)\)$/) || [])[1] || '1fr' : 'auto');
      return 'minmax(' + lo + ',' + hi + ')';
    }).join(' ');
  }
  function defsToCss(defs) {
    return defs
      .map((d) => {
        if (/^auto$/i.test(d)) return 'auto';
        let m = /^(\d*\.?\d*)\*$/.exec(d);
        if (m) return `minmax(0,${m[1] === '' ? 1 : m[1]}fr)`;
        m = /^\d+(\.\d+)?$/.exec(d);
        if (m) return d + 'px';
        return 'auto';
      })
      .join(' ');
  }
  const ALIGN_CSS = { Left: 'start', Top: 'start', Center: 'center', Right: 'end', Bottom: 'end', Stretch: 'stretch' };
  const snap = (v, ev) => (ev && ev.altKey ? Math.round(v) : Math.round(v / S.gridSize) * S.gridSize);

  // ------------------------------------------------------------------ rendering
  let surfaceInner, windowFrame, overlay, canvasWrap;

  /** A small square showing the colour a value stands for (resources resolved), or nothing for a value that is no colour. */
  function valueSwatch(value) {
    const sw = el('span', 'val-swatch');
    const css = colorToCss(value);
    if (css) { sw.style.background = css; sw.title = String(value) === css ? css : String(value) + ' = ' + String(resolveValue(value)); }
    else sw.classList.add('empty');
    return sw;
  }

  function applyBrush(e, prop, v) {
    const c = colorToCss(v);
    if (c) e.style[prop] = c;
  }

  function applyCommon(e, node, parentKind, info) {
    const a = node.attrs;
    const w = parseNum(a.Width);
    const h = parseNum(a.Height);
    if (w !== null) e.style.width = w + 'px';
    if (h !== null) e.style.height = h + 'px';
    const mw = parseNum(a.MinWidth), mh = parseNum(a.MinHeight), xw = parseNum(a.MaxWidth), xh = parseNum(a.MaxHeight);
    if (mw !== null) e.style.minWidth = mw + 'px';
    if (mh !== null) e.style.minHeight = mh + 'px';
    if (xw !== null) e.style.maxWidth = xw + 'px';
    if (xh !== null) e.style.maxHeight = xh + 'px';
    if (a.Margin !== undefined) {
      const m = parseThickness(a.Margin);
      e.style.margin = `${m[1]}px ${m[2]}px ${m[3]}px ${m[0]}px`;
    }
    if (a.Opacity !== undefined && parseNum(a.Opacity) !== null) e.style.opacity = String(parseNum(a.Opacity));
    if (/^false$/i.test(a.IsVisible || '') || (dpOpenCtx === false && String(a.IsVisible || '').replace(/\s/g, '') === WHEN_OPEN.replace(/\s/g, ''))) e.classList.add('hidden-ctl');
    if (/^false$/i.test(a.IsEnabled || '')) e.classList.add('disabled-ctl');
    if (a.ZIndex !== undefined && parseNum(a.ZIndex) !== null) {
      e.style.zIndex = String(parseNum(a.ZIndex));
      e.style.position = e.style.position || 'relative';
    }
    // alignment, by parent layout
    let ha = a.HorizontalAlignment || (info && info.hAlign) || 'Stretch';
    let va = a.VerticalAlignment || (info && info.vAlign) || 'Stretch';
    // Avalonia cannot stretch a control past its Width or MaxWidth, so it centers it in the space instead. With only a
    // maximum it still fills the space up to that size (capW / capH: fill the cross axis, clamped by max-width).
    if (ha === 'Stretch' && (w !== null || xw !== null)) { ha = 'Center'; if (w === null) e.dataset.capW = '1'; }
    if (va === 'Stretch' && (h !== null || xh !== null)) { va = 'Center'; if (h === null) e.dataset.capH = '1'; }
    // an explicit size beats the minimum the designer gives empty panels
    if (w !== null) e.dataset.w = '1';
    if (h !== null) e.dataset.h = '1';
    switch (parentKind) {
      case 'grid':
      case 'single':
      case 'tab':
      case 'split':
      case 'uniform': {
        e.style.justifySelf = ALIGN_CSS[ha] || 'stretch';
        e.style.alignSelf = ALIGN_CSS[va] || 'stretch';
        capFill(e, a, true);
        capFill(e, a, false);
        break;
      }
      case 'stack':
      case 'dock':
      case 'wrap':
      case 'items':
      case 'relative':
      case 'none':
        // cross-axis handled by container; both set for flexible fallback
        e.dataset.ha = ha;
        e.dataset.va = va;
        break;
      case 'canvas': {
        e.style.position = 'absolute';
        // Left wins over Right and Top over Bottom, as in Avalonia; neither set pins the child to the top left
        const cl = parseNum(a['Canvas.Left']), cr = parseNum(a['Canvas.Right']);
        const ct = parseNum(a['Canvas.Top']), cb = parseNum(a['Canvas.Bottom']);
        if (cl === null && cr !== null) e.style.right = cr + 'px';
        else e.style.left = (cl || 0) + 'px';
        if (ct === null && cb !== null) e.style.bottom = cb + 'px';
        else e.style.top = (ct || 0) + 'px';
        break;
      }
    }
    // font and brushes
    applyBrush(e, 'color', a.Foreground);
    if (a.FontSize && parseNum(a.FontSize) !== null) e.style.fontSize = parseNum(a.FontSize) + 'px';
    if (a.FontFamily) { const fc = fontCss(a.FontFamily); if (fc) e.style.fontFamily = fc; }
    if (a.FontWeight) {
      const map = { Thin: 100, ExtraLight: 200, Light: 300, SemiLight: 350, Normal: 400, Medium: 500, SemiBold: 600, Bold: 700, ExtraBold: 800, Black: 900, ExtraBlack: 950 };
      if (map[a.FontWeight]) e.style.fontWeight = String(map[a.FontWeight]);
    }
    if (a.FontStyle) e.style.fontStyle = a.FontStyle.toLowerCase();
    if (a.FontStretch && FONT_STRETCH[a.FontStretch]) e.style.fontStretch = FONT_STRETCH[a.FontStretch];
    if (a.LetterSpacing !== undefined && parseNum(a.LetterSpacing) !== null) e.style.letterSpacing = parseNum(a.LetterSpacing) + 'px';
    if (a.FlowDirection === 'RightToLeft') e.style.direction = 'rtl';
    const tf = transformCss(a.RenderTransform);
    if (tf) {
      e.style.transform = tf;
      e.style.transformOrigin = originCss(a.RenderTransformOrigin);
    }
    const fx = effectCss(a.Effect);
    if (fx) e.style.filter = fx;
    if (a.OpacityMask) {
      const m = colorToCss(a.OpacityMask);
      if (m && m.includes('gradient')) { e.style.maskImage = m; e.style.webkitMaskImage = m; }
    }
  }

  const FONT_STRETCH = { UltraCondensed: 'ultra-condensed', ExtraCondensed: 'extra-condensed', Condensed: 'condensed', SemiCondensed: 'semi-condensed', Normal: 'normal', SemiExpanded: 'semi-expanded', Expanded: 'expanded', ExtraExpanded: 'extra-expanded', UltraExpanded: 'ultra-expanded' };
  /**
   * An Avalonia RenderTransform string ("rotate(15deg) scale(1.2) translate(10px, 0)") as CSS. Only the transform
   * functions both share are kept, numbers without a unit get px (translate) or deg (rotate and skew).
   */
  function transformCss(v) {
    const s = String(v || '').trim();
    if (!s || s.startsWith('{')) return '';
    const out = [];
    const re = /(rotate|scale|scaleX|scaleY|translate|translateX|translateY|skew|skewX|skewY|matrix)\(([^)]*)\)/g;
    let m;
    while ((m = re.exec(s))) {
      const fn = m[1];
      const args = m[2].split(/[\s,]+/).filter(Boolean).map((x) => {
        if (!/^-?\d*\.?\d+$/.test(x)) return /^-?\d*\.?\d+(px|deg|rad|turn|grad|%)$/.test(x) ? x : null;
        if (/^translate/.test(fn)) return x + 'px';
        if (/^(rotate|skew)/.test(fn)) return x + 'deg';
        return x;
      });
      if (args.some((x) => x === null) || !args.length) continue;
      out.push(fn + '(' + args.join(', ') + ')');
    }
    return out.join(' ');
  }
  /** RenderTransformOrigin: "50%,50%" relative, plain numbers in pixels (as Avalonia's RelativePoint reads them). */
  function originCss(v) {
    const p = String(v || '50%,50%').split(/[\s,]+/).filter(Boolean);
    if (p.length !== 2) return '50% 50%';
    return p.map((x) => (/%$/.test(x) ? x : /^-?\d*\.?\d+$/.test(x) ? x + 'px' : '50%')).join(' ');
  }
  /** Effect: "blur(4)" and "drop-shadow(x y blur colour)" as CSS filters. */
  function effectCss(v) {
    const s = String(v || '').trim();
    let m = /^blur\(\s*(\d*\.?\d+)\s*\)$/i.exec(s);
    if (m) return 'blur(' + m[1] + 'px)';
    m = /^drop-shadow\(\s*(-?\d*\.?\d+)[\s,]+(-?\d*\.?\d+)(?:[\s,]+(\d*\.?\d+))?(?:[\s,]+([^)]+?))?\s*\)$/i.exec(s);
    if (m) return 'drop-shadow(' + m[1] + 'px ' + m[2] + 'px ' + (m[3] || '0') + 'px ' + (colorToCss(m[4] || '') || 'rgba(0,0,0,.5)') + ')';
    return '';
  }

  function applyBox(e, a) {
    applyBrush(e, 'background', a.Background);
    if (a.BorderThickness !== undefined || a.BorderBrush !== undefined) {
      const bt = parseThickness(a.BorderThickness !== undefined ? a.BorderThickness : '1');
      e.style.borderStyle = 'solid';
      e.style.borderWidth = `${bt[1]}px ${bt[2]}px ${bt[3]}px ${bt[0]}px`;
      e.style.borderColor = colorToCss(a.BorderBrush) || 'currentColor';
    }
    if (a.CornerRadius !== undefined) {
      const cr = parseThickness(a.CornerRadius);
      e.style.borderRadius = `${cr[0]}px ${cr[1]}px ${cr[2]}px ${cr[3]}px`;
    }
    if (a.Padding !== undefined) {
      const p = parseThickness(a.Padding);
      e.style.padding = `${p[1]}px ${p[2]}px ${p[3]}px ${p[0]}px`;
    }
  }

  function contentText(node, info) {
    const prop = info && info.contentProp;
    if (prop && node.attrs[prop] !== undefined) return node.attrs[prop];
    if (node.text) return node.text;
    return '';
  }

  /** A container whose only content is text (e.g. <Window>Welcome</Window>) shows that text. */
  /**
   * HorizontalContentAlignment and VerticalContentAlignment of a content control: where a child that keeps the
   * default Stretch alignment sits. A child with its own alignment keeps it, as in Avalonia.
   */
  function contentAlign(container, node) {
    const ha = node.attrs.HorizontalContentAlignment, va = node.attrs.VerticalContentAlignment;
    if ((!ha || ha === 'Stretch') && (!va || va === 'Stretch')) return;
    for (const c of node.children) {
      const ce = container.querySelector(':scope > [data-path="' + c.path + '"]');
      if (!ce) continue;
      if (ha && !c.attrs.HorizontalAlignment) ce.style.justifySelf = ALIGN_CSS[ha] || 'stretch';
      if (va && !c.attrs.VerticalAlignment) ce.style.alignSelf = ALIGN_CSS[va] || 'stretch';
    }
  }
  function textFallback(container, node) {
    if (node.children.length === 0 && node.text) container.appendChild(el('div', 'tb', node.text));
  }

  function renderChildrenInto(container, node, kind) {
    for (const c of node.children) container.appendChild(renderNode(c, kind));
  }

  function setLayoutBox(e, kind, node) {
    const a = node.attrs;
    switch (kind) {
      case 'grid': {
        e.classList.add('lay-grid');
        const rows = parseDefs(a.RowDefinitions);
        const cols = parseDefs(a.ColumnDefinitions);
        const tr = node.tracks;
        e.style.gridTemplateRows = tr && tr.RowDefinitions.length ? tracksToCss(tr.RowDefinitions) : rows && rows.length ? defsToCss(rows) : 'minmax(0,1fr)';
        e.style.gridTemplateColumns = tr && tr.ColumnDefinitions.length ? tracksToCss(tr.ColumnDefinitions) : cols && cols.length ? defsToCss(cols) : 'minmax(0,1fr)';
        const rsp = parseNum(a.RowSpacing), csp = parseNum(a.ColumnSpacing);
        if (rsp) e.style.rowGap = rsp + 'px';
        if (csp) e.style.columnGap = csp + 'px';
        e.dataset.rows = String(rows && rows.length ? rows.length : 1);
        e.dataset.cols = String(cols && cols.length ? cols.length : 1);
        // dashed guides so the row and column structure is visible; each cell is pinned to its own grid area
        const nr = rows && rows.length ? rows.length : 1, nc = cols && cols.length ? cols.length : 1;
        for (let r = 1; r <= nr; r++) {
          for (let c = 1; c <= nc; c++) {
            const g = el('div', 'grid-cell');
            // both lines are required: with only a start line the cell would run to the far edge of the grid
            g.style.gridRow = r + ' / ' + (r + 1);
            g.style.gridColumn = c + ' / ' + (c + 1);
            if (c === nc) g.classList.add('last-col');
            if (r === nr) g.classList.add('last-row');
            e.appendChild(g);
          }
        }
        break;
      }
      case 'stack': {
        e.classList.add('lay-stack');
        const horiz = a.Orientation === 'Horizontal';
        e.style.flexDirection = horiz ? 'row' : 'column';
        const sp = parseNum(a.Spacing);
        if (sp) e.style.gap = sp + 'px';
        e.dataset.orient = horiz ? 'h' : 'v';
        break;
      }
      case 'wrap': {
        e.classList.add('lay-wrap');
        e.style.flexDirection = a.Orientation === 'Vertical' ? 'column' : 'row';
        e.dataset.orient = a.Orientation === 'Vertical' ? 'v' : 'h';
        // ItemSpacing runs along a line, LineSpacing between lines
        const vert = a.Orientation === 'Vertical';
        const isp = parseNum(a.ItemSpacing), lsp = parseNum(a.LineSpacing);
        if (isp) e.style[vert ? 'rowGap' : 'columnGap'] = isp + 'px';
        if (lsp) e.style[vert ? 'columnGap' : 'rowGap'] = lsp + 'px';
        const WRAP_JUSTIFY = { Start: 'flex-start', Center: 'center', End: 'flex-end', Justify: 'space-between' };
        if (WRAP_JUSTIFY[a.ItemsAlignment]) e.style.justifyContent = WRAP_JUSTIFY[a.ItemsAlignment];
        if (a.ItemsAlignment === 'Stretch' || a.ItemsAlignment === 'StretchAll') e.dataset.stretch = '1';
        break;
      }
      case 'uniform': {
        e.classList.add('lay-uniform');
        const r = parseNum(a.Rows), c = parseNum(a.Columns);
        const n = node.children.length || 1;
        let cols = c || (r ? Math.ceil(n / r) : Math.ceil(Math.sqrt(n)));
        // FirstColumn leaves that many blank cells before the first child; it is ignored when it does not fit the row
        let first = parseNum(a.FirstColumn) || 0;
        if (first < 0 || first >= cols) first = 0;
        let rows = r || Math.ceil((n + first) / cols);
        e.style.gridTemplateColumns = `repeat(${cols}, minmax(0,1fr))`;
        e.style.gridTemplateRows = `repeat(${rows}, minmax(0,1fr))`;
        if (first) e.dataset.firstColumn = String(first + 1);
        const rsp = parseNum(a.RowSpacing), csp = parseNum(a.ColumnSpacing);
        if (rsp) e.style.rowGap = rsp + 'px';
        if (csp) e.style.columnGap = csp + 'px';
        break;
      }
      case 'canvas':
        e.classList.add('lay-canvas');
        break;
      case 'items':
        e.classList.add('lay-items');
        break;
      default:
        e.classList.add('lay-single');
    }
  }

  function renderPanel(e, node, kind) {
    applyBox(e, node.attrs);
    setLayoutBox(e, kind, node);
    if (kind === 'dock') {
      const fill = !/^false$/i.test(node.attrs.LastChildFill || '');
      renderDock(e, node.children, fill, parseNum(node.attrs.HorizontalSpacing) || 0, parseNum(node.attrs.VerticalSpacing) || 0);
      return;
    }
    for (const c of node.children) {
      const ce = renderNode(c, kind);
      if (kind === 'grid') {
        const r = parseNum(c.attrs['Grid.Row']) || 0;
        const col = parseNum(c.attrs['Grid.Column']) || 0;
        const rs = parseNum(c.attrs['Grid.RowSpan']) || 1;
        const cs = parseNum(c.attrs['Grid.ColumnSpan']) || 1;
        ce.style.gridRow = `${r + 1} / span ${Math.max(1, rs)}`;
        ce.style.gridColumn = `${col + 1} / span ${Math.max(1, cs)}`;
      }
      if (kind === 'uniform' && e.dataset.firstColumn && c === node.children[0]) ce.style.gridColumnStart = e.dataset.firstColumn;
      if (kind === 'stack' || kind === 'wrap') applyFlexAlign(ce, node.attrs.Orientation === 'Horizontal' || (kind === 'wrap' && node.attrs.Orientation !== 'Vertical'));
      if (kind === 'wrap') {
        const iw = parseNum(node.attrs.ItemWidth), ih = parseNum(node.attrs.ItemHeight);
        if (iw !== null) ce.style.width = iw + 'px';
        if (ih !== null) ce.style.height = ih + 'px';
        if (e.dataset.stretch) ce.style.flexGrow = '1';
      }
      e.appendChild(ce);
    }
  }

  /** A hidden control is out of the layout (absolute), so stretch across the cross axis is done with insets. */
  function stretchGhost(ce, horizontalMain) {
    if (!ce.classList.contains('hidden-ctl') || ce.style.alignSelf !== 'stretch') return;
    if (horizontalMain) { ce.style.top = '0'; ce.style.bottom = '0'; }
    else { ce.style.left = '0'; ce.style.right = '0'; }
  }

  function applyFlexAlign(ce, horizontalMain) {
    const ha = ce.dataset.ha || 'Stretch';
    const va = ce.dataset.va || 'Stretch';
    ce.style.flex = '0 0 auto';
    if (horizontalMain) ce.style.alignSelf = ALIGN_CSS[va] === 'stretch' ? 'stretch' : ALIGN_CSS[va] === 'start' ? 'flex-start' : ALIGN_CSS[va] === 'end' ? 'flex-end' : 'center';
    else ce.style.alignSelf = ALIGN_CSS[ha] === 'stretch' ? 'stretch' : ALIGN_CSS[ha] === 'start' ? 'flex-start' : ALIGN_CSS[ha] === 'end' ? 'flex-end' : 'center';
    capCross(ce, horizontalMain);
    stretchGhost(ce, horizontalMain);
  }
  /** A control with only a MaxWidth (or MaxHeight) across a panel fills it up to that size, centered. */
  function capCross(ce, horizontalMain) {
    const entry = pathIndex.get(ce.dataset.path);
    capFill(ce, entry ? entry.node.attrs : {}, !horizontalMain);
  }
  /** Fills the slot across one axis less the margins; max-width (or max-height) then clamps it. */
  function capFill(e, a, horizontal) {
    if (!(horizontal ? e.dataset.capW : e.dataset.capH)) return;
    const m = a.Margin !== undefined ? parseThickness(a.Margin) : [0, 0, 0, 0];
    const less = horizontal ? m[0] + m[2] : m[1] + m[3];
    e.style[horizontal ? 'width' : 'height'] = less ? 'calc(100% - ' + less + 'px)' : '100%';
  }

  /** Nested flex wrappers emulate DockPanel; wrappers carry no data-path so hit tests fall through to the children. */
  function renderDock(container, children, fill, hGap = 0, vGap = 0) {
    container.classList.add('lay-dock');
    let cur = container;
    cur.style.display = 'flex';
    children.forEach((c, i) => {
      const last = i === children.length - 1;
      const dock = c.attrs['DockPanel.Dock'] || 'Left';
      const ce = renderNode(c, 'dock');
      if (last && fill) {
        ce.style.flex = '1 1 0';
        ce.style.minWidth = '0';
        ce.style.minHeight = '0';
        ce.style.alignSelf = 'stretch';
        cur.appendChild(ce);
        return;
      }
      const horiz = dock === 'Left' || dock === 'Right';
      cur.style.flexDirection = horiz ? (dock === 'Left' ? 'row' : 'row-reverse') : dock === 'Top' ? 'column' : 'column-reverse';
      const gap = horiz ? hGap : vGap;
      if (gap) cur.style.gap = gap + 'px';
      const cross = horiz ? (ce.dataset.va || 'Stretch') : ce.dataset.ha || 'Stretch';
      ce.style.flex = '0 0 auto';
      ce.style.alignSelf = cross === 'Stretch' ? 'stretch' : cross === 'Center' ? 'center' : cross === 'Left' || cross === 'Top' ? 'flex-start' : 'flex-end';
      capCross(ce, horiz);
      stretchGhost(ce, horiz);
      cur.appendChild(ce);
      const rest = el('div', 'dock-rest');
      rest.style.display = 'flex';
      rest.style.flex = '1 1 0';
      rest.style.minWidth = '0';
      rest.style.minHeight = '0';
      cur.appendChild(rest);
      cur = rest;
    });
  }

  function glyph(cls) {
    return el('span', 'glyph ' + cls);
  }

  /**
   * What the canvas shows for a bound text: the field name (or Item for the item itself) with the StringFormat
   * text around it, instead of the raw {Binding ...} markup. Other markup extensions are shown as written.
   */
  function bindingPreview(t) {
    if (!t || t[0] !== '{') return t;
    const b = parseBinding(t);
    if (!b) return t;
    const name = !b.path || b.path === '.' ? 'Item' : b.path;
    let fmt = argOf(b, 'StringFormat').replace(/^\{\}/, '');
    if (!fmt) return name;
    if (!/\{0[^}]*\}/.test(fmt)) return fmt;
    return fmt.replace(/\{0[^}]*\}/g, name);
  }

  /** What a content control the catalog does not list holds its text in. */
  const CONTENT_INFO = { contentProp: 'Content' };
  const RENDER = {
    TextBlock(e, n) {
      e.classList.add('tb');
      const a = n.attrs;
      const t = a.Text !== undefined ? a.Text : n.text;
      e.textContent = bindingPreview(t);
      if (t && t.startsWith('{')) e.classList.add('binding');
      if (a.TextWrapping && a.TextWrapping !== 'NoWrap') e.classList.add('wrap-text');
      if (a.TextAlignment) e.style.textAlign = a.TextAlignment.toLowerCase();
      if (a.TextTrimming && a.TextTrimming !== 'None') e.classList.add('trim');
      applyBrush(e, 'background', a.Background);
      if (a.Padding !== undefined) { const p = parseThickness(a.Padding); e.style.padding = `${p[1]}px ${p[2]}px ${p[3]}px ${p[0]}px`; }
      textStyle(e, a);
    },
    SelectableTextBlock(e, n) {
      RENDER.TextBlock(e, n);
      const a = n.attrs;
      const t = e.textContent;
      const s = parseNum(a.SelectionStart), en = parseNum(a.SelectionEnd);
      if (s !== null && en !== null && s !== en && t) {
        const lo = Math.max(0, Math.min(s, en)), hi = Math.min(t.length, Math.max(s, en));
        e.textContent = '';
        e.appendChild(document.createTextNode(t.slice(0, lo)));
        const sel = el('span', 'sel-range', t.slice(lo, hi));
        sel.style.background = colorToCss(a.SelectionBrush) || '#0078d4';
        const sf = colorToCss(a.SelectionForegroundBrush);
        if (sf) sel.style.color = sf;
        e.appendChild(sel);
        e.appendChild(document.createTextNode(t.slice(hi)));
      }
    },
    Label(e, n, info) {
      e.classList.add('tb', 'label');
      e.textContent = contentText(n, info);
      if (n.attrs.Padding !== undefined) { const p = parseThickness(n.attrs.Padding); e.style.padding = `${p[1]}px ${p[2]}px ${p[3]}px ${p[0]}px`; }
    },
    Button(e, n, info) { buttonLike(e, n, info, 'btn'); },
    RepeatButton(e, n, info) { buttonLike(e, n, info, 'btn'); },
    ToggleButton(e, n, info) { buttonLike(e, n, info, 'btn tgl' + (/^true$/i.test(n.attrs.IsChecked || '') ? ' on' : '')); },
    SplitButton(e, n, info) { buttonLike(e, n, info, 'btn'); const c = el('span', 'split-arrow', '▾'); e.appendChild(c); },
    // controls the catalog does not list still draw as what they are, with their Content
    HyperlinkButton(e, n, info) { buttonLike(e, n, info || CONTENT_INFO, 'btn link'); },
    DropDownButton(e, n, info) { buttonLike(e, n, info || CONTENT_INFO, 'btn'); e.appendChild(el('span', 'split-arrow', '▾')); },
    ToggleSplitButton(e, n, info) { buttonLike(e, n, info || CONTENT_INFO, 'btn tgl' + (/^true$/i.test(n.attrs.IsChecked || '') ? ' on' : '')); e.appendChild(el('span', 'split-arrow', '▾')); },
    CheckBox(e, n, info) {
      e.classList.add('chk');
      const g = glyph('check');
      const v = n.attrs.IsChecked;
      if (/^true$/i.test(v || '')) { g.classList.add('on'); g.textContent = '✓'; }
      // indeterminate (IsChecked null): the Fluent box is filled with the accent and shows a bar
      else if (v !== undefined && (v === '' || /^\{x:Null\}$/.test(v))) { g.classList.add('on', 'ind'); g.textContent = '−'; }
      e.appendChild(g);
      e.appendChild(contentSpan(n, info));
    },
    RadioButton(e, n, info) {
      e.classList.add('chk');
      const g = glyph('radio');
      if (/^true$/i.test(n.attrs.IsChecked || '')) g.classList.add('on');
      e.appendChild(g);
      e.appendChild(contentSpan(n, info));
    },
    ToggleSwitch(e, n) {
      e.classList.add('chk');
      const on = /^true$/i.test(n.attrs.IsChecked || '');
      // Content is the header line above the switch
      const header = n.attrs.Content !== undefined ? n.attrs.Content : n.text;
      if (header) {
        e.classList.add('has-header');
        e.appendChild(el('span', 'ts-header', bindingPreview(header)));
        const row = el('span', 'ts-row');
        e.appendChild(row);
        e = row;
      }
      const t = el('span', 'switch' + (on ? ' on' : ''));
      t.appendChild(el('span', 'thumb'));
      e.appendChild(t);
      e.appendChild(el('span', '', on ? n.attrs.OnContent || 'On' : n.attrs.OffContent || 'Off'));
    },
    TextBox(e, n) {
      e.classList.add('inp');
      const a = n.attrs;
      const t = a.Text !== undefined ? a.Text : n.text;
      const span = el('span', 'inp-text');
      const masked = a.PasswordChar && !/^true$/i.test(a.RevealPassword || '');
      let shown = t;
      const ml = parseNum(a.MaxLength);
      if (shown && ml && ml > 0) shown = shown.slice(0, ml);
      if (shown) {
        const text = masked ? a.PasswordChar.repeat(shown.length) : bindingPreview(shown);
        const s = parseNum(a.SelectionStart), en = parseNum(a.SelectionEnd);
        if (s !== null && en !== null && s !== en && !/^false$/i.test(a.IsInactiveSelectionHighlightEnabled || '')) {
          const lo = Math.max(0, Math.min(s, en)), hi = Math.min(text.length, Math.max(s, en));
          span.appendChild(document.createTextNode(text.slice(0, lo)));
          const sel = el('span', 'sel-range', text.slice(lo, hi));
          sel.style.background = colorToCss(a.SelectionBrush) || '#0078d4';
          sel.style.color = colorToCss(a.SelectionForegroundBrush) || '#ffffff';
          span.appendChild(sel);
          span.appendChild(document.createTextNode(text.slice(hi)));
        } else span.textContent = text;
      } else if (n.local === 'MaskedTextBox' && a.Mask) {
        span.textContent = maskPreview(a);
        span.classList.add('hint');
      } else { span.textContent = a.PlaceholderText || a.Watermark || ''; span.classList.add('hint'); placeholderColor(span, a); }
      if (/^true$/i.test(a.AcceptsReturn || '')) e.classList.add('multi');
      if (/^(Wrap|WrapWithOverflow)$/.test(a.TextWrapping || '')) span.classList.add('wrap-text');
      const lh = parseNum(a.LineHeight);
      const lineH = lh !== null ? lh : (parseNum(a.FontSize) ?? 14) * 1.33;
      if (lh !== null) span.style.lineHeight = lh + 'px';
      const minL = parseNum(a.MinLines), maxL = parseNum(a.MaxLines);
      if (minL && minL > 0) span.style.minHeight = minL * lineH + 'px';
      if (maxL && maxL > 0) { span.style.maxHeight = maxL * lineH + 'px'; span.style.overflow = 'hidden'; }
      applyBox(e, a);
      e.appendChild(span);
      inputAlign(e, span, a);
      innerContent(e, a, span);
      floatingPlaceholder(e, a, !!shown);
    },
    MaskedTextBox(e, n) { RENDER.TextBox(e, n); },
    AutoCompleteBox(e, n) { RENDER.TextBox(e, n); },
    ComboBox(e, n) {
      e.classList.add('inp', 'combo');
      const items = n.children;
      const idx = parseNum(n.attrs.SelectedIndex);
      const span = el('span', 'inp-text');
      const editable = /^true$/i.test(n.attrs.IsEditable || '');
      if (editable && n.attrs.Text) span.textContent = bindingPreview(n.attrs.Text);
      else if (idx !== null && idx >= 0 && items[idx]) span.textContent = itemLabel(items[idx]);
      else { span.textContent = n.attrs.PlaceholderText || ''; span.classList.add('hint'); placeholderColor(span, n.attrs); }
      e.appendChild(span);
      if (editable) e.classList.add('editable');
      e.appendChild(el('span', 'caret', '▾'));
      applyBox(e, n.attrs);
      inputAlign(e, span, n.attrs);
    },
    ListBox(e, n) { itemsBox(e, n); },
    ItemsControl(e, n) { itemsBox(e, n); },
    ListBoxItem(e, n, info) { e.classList.add('lbi'); if (/^true$/i.test(n.attrs.IsSelected || '')) e.classList.add('selected-item'); applyBox(e, n.attrs); e.textContent = contentText(n, info); if (n.children.length) renderChildrenInto(e, n, 'single'); },
    ComboBoxItem(e, n, info) { RENDER.ListBoxItem(e, n, info); },
    TreeView(e, n) { itemsBox(e, n); },
    TreeViewItem(e, n) {
      e.classList.add('tvi');
      const head = el('div', 'tvi-head');
      // the header row carries the item's look and selection; the child items below keep their own
      if (/^true$/i.test(n.attrs.IsSelected || '')) head.classList.add('selected-item');
      applyBox(head, n.attrs);
      head.appendChild(el('span', 'tvi-arrow', n.children.length ? (/^true$/i.test(n.attrs.IsExpanded || '') ? '▾' : '▸') : ''));
      head.appendChild(el('span', '', n.attrs.Header || n.text || ''));
      e.appendChild(head);
      if (n.children.length && /^true$/i.test(n.attrs.IsExpanded || '')) {
        const kids = el('div', 'tvi-kids');
        renderChildrenInto(kids, n, 'items');
        e.appendChild(kids);
      } else if (n.children.length) {
        const kids = el('div', 'tvi-kids collapsed-kids');
        renderChildrenInto(kids, n, 'items');
        e.appendChild(kids);
      }
    },
    Menu(e, n) {
      e.classList.add('menu');
      renderChildrenInto(e, n, 'items');
    },
    MenuItem(e, n) {
      e.classList.add('mi');
      // a check or radio menu item shows its mark in front of the header
      const toggle = n.attrs.ToggleType || '';
      if (/^(CheckBox|Radio)$/.test(toggle)) e.appendChild(el('span', 'mi-check', /^true$/i.test(n.attrs.IsChecked || '') ? (toggle === 'Radio' ? '●' : '✓') : ''));
      e.appendChild(el('span', '', (n.attrs.Header || n.text || '').replace(/_/g, '')));
      if (n.attrs.Icon && !n.attrs.Icon.startsWith('{')) e.insertBefore(el('span', 'mi-icon', n.attrs.Icon.length <= 2 ? n.attrs.Icon : '◆'), e.lastChild);
      const gesture = n.attrs.InputGesture || n.attrs.HotKey;
      if (gesture) e.appendChild(el('span', 'gesture', gesture));
      if (/^true$/i.test(n.attrs.IsSelected || '')) e.classList.add('mi-hot');
      if (/^true$/i.test(n.attrs.IsSubMenuOpen || '')) e.classList.add('sub-open');
      if (n.children.length) {
        const sub = el('div', 'mi-sub');
        renderChildrenInto(sub, n, 'items');
        e.appendChild(sub);
        e.classList.add('has-sub');
      }
    },
    Separator(e) { e.classList.add('sep'); },
    Image(e, n) {
      e.classList.add('img');
      const src = n.attrs.Source || '';
      e.appendChild(el('span', 'img-icon', '?'));
      if (src) e.appendChild(el('span', 'img-name', src.split('/').pop()));
    },
    PathIcon(e, n) {
      e.classList.add('path-icon');
      const a = n.attrs;
      // a resource ({StaticResource Icon}) is drawn from its path data
      const d = resolveResource(a.Data || '');
      // the Fluent PathIcon is 20x20 unless sized
      const w = parseNum(a.Width) ?? 20;
      const h = parseNum(a.Height) ?? 20;
      const fg = colorToCss(a.Foreground) || 'currentColor';
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      // Avalonia stretches the geometry's own bounds to the icon; fitViewboxes narrows this to them once drawn
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.dataset.fitGeometry = '1';
      svg.setAttribute('width', String(w));
      svg.setAttribute('height', String(h));
      svg.style.display = 'block';
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', d);
      path.setAttribute('fill', fg);
      svg.appendChild(path);
      e.appendChild(svg);
      if (!d) e.appendChild(el('span', 'img-name', 'Icon'));
    },
    Slider(e, n) {
      e.classList.add('slider');
      const mn = parseNum(n.attrs.Minimum) ?? 0, mx = parseNum(n.attrs.Maximum) ?? 100, v = parseNum(n.attrs.Value) ?? 0;
      const frac = mx > mn ? Math.max(0, Math.min(1, (v - mn) / (mx - mn))) : 0;
      const vertical = n.attrs.Orientation === 'Vertical';
      e.classList.add(vertical ? 'vert' : 'horiz');
      const track = el('span', 'track');
      const fill = el('span', 'fill');
      fill.style[vertical ? 'height' : 'width'] = frac * 100 + '%';
      const thumb = el('span', 'thumb');
      thumb.style[vertical ? 'bottom' : 'left'] = `calc(${frac * 100}% - 8px)`;
      track.appendChild(fill);
      e.appendChild(track);
      e.appendChild(thumb);
    },
    ProgressBar(e, n) {
      e.classList.add('progress');
      const mn = parseNum(n.attrs.Minimum) ?? 0, mx = parseNum(n.attrs.Maximum) ?? 100, v = parseNum(n.attrs.Value) ?? 0;
      const indet = /^true$/i.test(n.attrs.IsIndeterminate || '');
      const frac = indet ? 0.3 : mx > mn ? Math.max(0, Math.min(1, (v - mn) / (mx - mn))) : 0;
      const vertical = n.attrs.Orientation === 'Vertical';
      e.classList.add(vertical ? 'vert' : 'horiz');
      const bar = el('span', 'bar');
      bar.style[vertical ? 'height' : 'width'] = frac * 100 + '%';
      // indeterminate: a short bar part way along the track, as the moving bar of the Fluent theme
      if (indet) { e.classList.add('indeterminate'); bar.style[vertical ? 'bottom' : 'left'] = '35%'; }
      e.appendChild(bar);
      if (/^true$/i.test(n.attrs.ShowProgressText || '')) e.appendChild(el('span', 'ptext', progressText(n.attrs.ProgressTextFormat, v, frac * 100, mn, mx)));
    },
    NumericUpDown(e, n) {
      e.classList.add('inp', 'nud');
      const a = n.attrs;
      const val = a.Value !== undefined ? a.Value : a.Text;
      const nv = el('span', 'inp-text', val !== undefined ? bindingPreview(val) : '');
      if (val === undefined && (a.PlaceholderText || a.Watermark)) { nv.textContent = a.PlaceholderText || a.Watermark; nv.classList.add('hint'); placeholderColor(nv, a); }
      const spin = el('span', 'spin', '▴▾');
      if (/^false$/i.test(a.ShowButtonSpinner || '')) spin.style.display = 'none';
      if (a.ButtonSpinnerLocation === 'Left') { e.appendChild(spin); e.classList.add('spin-left'); }
      e.appendChild(nv);
      if (a.ButtonSpinnerLocation !== 'Left') e.appendChild(spin);
      if (/^true$/i.test(a.IsReadOnly || '')) e.classList.add('ro');
      applyBox(e, a);
      inputAlign(e, nv, a);
      innerContent(e, a, nv);
      floatingPlaceholder(e, a, val !== undefined);
    },
    DatePicker(e, n) {
      const a = n.attrs;
      const d = parseDate(a.SelectedDate);
      e.classList.add('inp', 'picker', 'segs');
      const parts = [
        [a.MonthVisible, d ? formatDate(d, a.MonthFormat || 'MMMM') : 'month'],
        [a.DayVisible, d ? formatDate(d, a.DayFormat || '%d') : 'day'],
        [a.YearVisible, d ? formatDate(d, a.YearFormat || 'yyyy') : 'year'],
      ];
      for (const [vis, text] of parts) if (!/^false$/i.test(vis || '')) e.appendChild(el('span', 'seg' + (d ? '' : ' hint'), text));
      if (!d && a.SelectedDate) e.firstChild.textContent = bindingPreview(a.SelectedDate);
      inputAlign(e, e.firstChild || e, a);
    },
    TimePicker(e, n) {
      const a = n.attrs;
      const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(a.SelectedTime || '');
      const h24 = a.ClockIdentifier === '24HourClock';
      const secs = /^true$/i.test(a.UseSeconds || '');
      e.classList.add('inp', 'picker', 'segs');
      const seg = (t) => e.appendChild(el('span', 'seg' + (m ? '' : ' hint'), t));
      if (m) {
        const hr = +m[1];
        seg(h24 ? String(hr).padStart(2, '0') : String(hr % 12 || 12));
        seg(m[2]);
        if (secs) seg(m[3] || '00');
        if (!h24) seg(hr < 12 ? 'AM' : 'PM');
      } else {
        seg('hour'); seg('minute');
        if (secs) seg('second');
        if (!h24) seg('AM');
        if (a.SelectedTime) e.firstChild.textContent = bindingPreview(a.SelectedTime);
      }
      inputAlign(e, e.firstChild, a);
    },
    CalendarDatePicker(e, n) {
      const a = n.attrs;
      const d = parseDate(a.SelectedDate);
      const text = d ? formatDate(d, a.SelectedDateFormat === 'Long' ? 'dddd, MMMM d, yyyy' : a.SelectedDateFormat === 'Custom' ? a.CustomDateFormatString || 'd' : 'M/d/yyyy')
        : a.SelectedDate ? bindingPreview(a.SelectedDate) : a.Text ? bindingPreview(a.Text) : '';
      pickerBox(e, text || a.PlaceholderText || a.Watermark || 'Select a date', ['▦']);
      const s = e.querySelector('.inp-text');
      if (!text) { s.classList.add('hint'); placeholderColor(s, a); }
      inputAlign(e, s, a);
      floatingPlaceholder(e, a, !!text);
      if (/^true$/i.test(a.IsDropDownOpen || '')) {
        e.classList.add('has-popup');
        const pop = el('div', 'ctl-popup');
        calendarMonth(pop, a);
        e.appendChild(pop);
      }
    },
    Calendar(e, n) {
      e.classList.add('calendar');
      calendarMonth(e, n.attrs);
    },
    GridSplitter(e) { e.classList.add('splitter'); },
    Rectangle(e, n) { shape(e, n); const rx = parseNum(n.attrs.RadiusX); if (rx) e.style.borderRadius = rx + 'px'; },
    Ellipse(e, n) { shape(e, n); e.style.borderRadius = '50%'; },
    Line(e, n) {
      e.classList.add('line');
      const [x1, y1] = (n.attrs.StartPoint || '0,0').split(',').map(Number);
      const [x2, y2] = (n.attrs.EndPoint || '0,0').split(',').map(Number);
      const NS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(NS, 'svg');
      const w = Math.max(Math.abs(x2 - x1), 1), h = Math.max(Math.abs(y2 - y1), 1);
      svg.setAttribute('width', String(w + 4));
      svg.setAttribute('height', String(h + 4));
      const l = document.createElementNS(NS, 'line');
      l.setAttribute('x1', String(x1 + 2)); l.setAttribute('y1', String(y1 + 2)); l.setAttribute('x2', String(x2 + 2)); l.setAttribute('y2', String(y2 + 2));
      strokeAttrs(l, n.attrs, parseNum(n.attrs.StrokeThickness) || 1);
      svg.appendChild(l);
      e.appendChild(svg);
    },
    DataGrid(e, n) {
      e.classList.add('datagrid');
      const a = n.attrs;
      const hv = a.HeadersVisibility || 'Column';
      const colHead = /All|Column/.test(hv), rowHead = /All|Row/.test(hv);
      const GL = a.GridLinesVisibility || 'None';
      const hLines = /All|Horizontal/.test(GL), vLines = /All|Vertical/.test(GL);
      const hBrush = colorToCss(a.HorizontalGridLinesBrush), vBrush = colorToCss(a.VerticalGridLinesBrush);
      const cw = parseNum(a.ColumnWidth), mn = parseNum(a.MinColumnWidth), mx = parseNum(a.MaxColumnWidth);
      const sizeCell = (c) => {
        if (cw !== null) c.style.flex = '0 0 ' + Math.min(mx ?? Infinity, Math.max(mn ?? 0, cw)) + 'px';
        if (mn !== null) c.style.minWidth = mn + 'px';
        if (mx !== null && Number.isFinite(mx)) c.style.maxWidth = mx + 'px';
        if (vLines || vBrush) c.style.borderRightColor = vBrush || 'var(--c-border)';
        else c.style.borderRightColor = 'transparent';
      };
      const rhw = parseNum(a.RowHeaderWidth) ?? 20;
      const rowHeader = (row) => { if (rowHead) { const h = el('span', 'dg-rh', ''); h.style.flex = '0 0 ' + rhw + 'px'; row.appendChild(h); } };
      if (colHead) {
        const head = el('div', 'dg-head');
        const chh = parseNum(a.ColumnHeaderHeight);
        if (chh !== null) head.style.height = chh + 'px';
        rowHeader(head);
        ['Column 1', 'Column 2', 'Column 3'].forEach((c) => { const s = el('span', '', c); sizeCell(s); head.appendChild(s); });
        e.appendChild(head);
      }
      const rh = parseNum(a.RowHeight);
      const sel = parseNum(a.SelectedIndex);
      const rb = colorToCss(a.RowBackground), arb = colorToCss(a.AlternatingRowBackground);
      for (let i = 0; i < 3; i++) {
        const row = el('div', 'dg-row' + (sel === i ? ' selected-item' : ''));
        if (rh !== null) row.style.height = rh + 'px';
        const bg = i % 2 === 1 && arb ? arb : rb;
        if (bg && sel !== i) row.style.background = bg;
        rowHeader(row);
        for (let j = 0; j < 3; j++) {
          const c = el('span', '', '');
          sizeCell(c);
          c.style.borderBottomColor = hLines || hBrush ? hBrush || 'var(--c-border)' : 'transparent';
          row.appendChild(c);
        }
        e.appendChild(row);
      }
      if (a.HorizontalScrollBarVisibility === 'Visible') e.appendChild(el('div', 'dg-hscroll'));
      if (a.VerticalScrollBarVisibility === 'Visible') e.classList.add('dg-vscroll');
    },
    ContentControl(e, n, info) {
      e.classList.add('lay-single');
      applyBox(e, n.attrs);
      if (n.children.length) { renderChildrenInto(e, n, 'single'); contentAlign(e, n); return; }
      const t = contentText(n, info);
      if (/^\{/.test(t)) e.appendChild(el('div', 'empty-hint', 'Shows ' + t));
      else if (t) e.appendChild(el('div', 'tb', t));
      else e.appendChild(el('div', 'empty-hint', 'Drop content here'));
    },
    Border(e, n) {
      e.classList.add('border-ctl', 'lay-single');
      applyBox(e, n.attrs);
      if (n.attrs.BackgroundSizing === 'InnerBorderEdge') e.style.backgroundClip = 'padding-box';
      renderChildrenInto(e, n, 'single');
      textFallback(e, n);
    },
    ScrollViewer(e, n) {
      e.classList.add('lay-single', 'scrollv');
      // the content keeps its natural height (and width, when it can scroll sideways) and is cut off, as it scrolls
      if (/^(Auto|Visible|Hidden)$/.test(n.attrs.HorizontalScrollBarVisibility || '')) e.classList.add('scroll-h');
      if (n.attrs.VerticalScrollBarVisibility === 'Disabled') e.classList.add('no-scroll-v');
      renderChildrenInto(e, n, 'single');
      textFallback(e, n);
    },
    Viewbox(e, n) {
      e.classList.add('lay-single', 'viewbox');
      if (n.attrs.Stretch) e.dataset.stretch = n.attrs.Stretch;
      if (n.attrs.StretchDirection) e.dataset.stretchDirection = n.attrs.StretchDirection;
      renderChildrenInto(e, n, 'single');
      textFallback(e, n);
    },
    Expander(e, n) {
      e.classList.add('expander');
      const head = el('div', 'exp-head');
      head.appendChild(el('span', 'exp-arrow', /^true$/i.test(n.attrs.IsExpanded || '') ? '▾' : '▸'));
      head.appendChild(el('span', '', n.attrs.Header || ''));
      e.appendChild(head);
      if (/^true$/i.test(n.attrs.IsExpanded || '')) {
        const body = el('div', 'exp-body lay-single');
        renderChildrenInto(body, n, 'single');
        e.appendChild(body);
      }
    },
    TabControl(e, n) {
      e.classList.add('tabctl');
      const place = n.attrs.TabStripPlacement || 'Top';
      e.classList.add('tabs-' + place.toLowerCase());
      const strip = el('div', 'tabstrip');
      // the selected tab: SelectedIndex, else the TabItem marked IsSelected, else the first
      const marked = n.children.findIndex((t) => /^true$/i.test(t.attrs.IsSelected || ''));
      const idx = parseNum(n.attrs.SelectedIndex);
      const sel = Math.max(0, Math.min(n.children.length - 1, idx !== null ? idx : marked >= 0 ? marked : 0));
      n.children.forEach((t, i) => {
        const h = el('div', 'tabhead' + (i === sel ? ' sel' : ''));
        // a TabItem is its header in Avalonia: its style (Background, Foreground, Padding...) draws on the tab
        const ts = styledNode(t, h, '.tabhead');
        h.textContent = ts.attrs.Header || t.text || 'Tab';
        if (ts.attrs.Icon && !ts.attrs.Icon.startsWith('{')) h.prepend(el('span', 'tab-icon', ts.attrs.Icon.length <= 2 ? ts.attrs.Icon : '◆'));
        applyCommon(h, ts, 'none', typeInfo('TabItem'));
        applyBox(h, ts.attrs);
        h.dataset.path = t.path;
        h.dataset.tabhead = '1';
        strip.appendChild(h);
      });
      e.appendChild(strip);
      const body = el('div', 'tabbody');
      if (n.children[sel]) body.appendChild(renderNode(n.children[sel], 'tab'));
      e.appendChild(body);
    },
    TabItem(e, n) {
      e.classList.add('tabitem', 'lay-single');
      renderChildrenInto(e, n, 'single');
      textFallback(e, n);
      contentAlign(e, n);
    },
    SplitView(e, n) {
      e.classList.add('splitview');
      const open = /^true$/i.test(n.attrs.IsPaneOpen || '');
      const compact = /Compact/.test(n.attrs.DisplayMode || '');
      const paneLen = open ? parseNum(n.attrs.OpenPaneLength) ?? 320 : compact ? parseNum(n.attrs.CompactPaneLength) ?? 48 : 0;
      const pane = el('div', 'sv-pane lay-single');
      pane.dataset.slot = 'pane';
      pane.style.width = (paneLen || 180) + 'px';
      if (paneLen === 0) pane.classList.add('sv-collapsed');
      applyBrush(pane, 'background', n.attrs.PaneBackground);
      const content = el('div', 'sv-content lay-single');
      content.dataset.slot = 'content';
      if (n.attrs.PanePlacement === 'Right') e.classList.add('pane-right');
      const paneKids = n.paneChildren || [];
      paneKids.forEach((c) => pane.appendChild(renderNode(c, 'single')));
      if (!paneKids.length) pane.appendChild(el('div', 'empty-hint', 'Pane (drop here)'));
      n.children.forEach((c) => content.appendChild(renderNode(c, 'single')));
      if (!n.children.length) content.appendChild(el('div', 'empty-hint', 'Drop content here'));
      contentAlign(content, n);
      // light dismiss: a dim layer over the content while an overlay pane is open
      if (open && /Overlay/.test(n.attrs.DisplayMode || 'Overlay') && /^true$/i.test(n.attrs.UseLightDismissOverlayMode || '')) content.appendChild(el('div', 'sv-dismiss'));
      e.appendChild(pane);
      e.appendChild(content);
    },
    // ---- Avalonia 12 pages. A page inside another page is drawn the way its host shows it.
    ContentPage(e, n) { e.classList.add('lay-single', 'page'); applyBox(e, n.attrs); renderChildrenInto(e, n, 'single'); textFallback(e, n); contentAlign(e, n); },
    NavigationPage(e, n) {
      // a NavigationPage inside another page (a tab, a drawer's content) draws the bar of its root page
      e.classList.add('navpage');
      const first = n.children[0];
      const bar = navBar(first && first.local === 'ContentPage' ? first : n);
      if (bar) e.appendChild(bar);
      const body = el('div', 'navpage-body lay-single');
      renderChildrenInto(body, n, 'single');
      if (!n.children.length) body.appendChild(el('div', 'empty-hint', 'Add the first page here'));
      e.appendChild(body);
    },
    TabbedPage(e, n) {
      e.classList.add('tabctl', 'tabbedpage', 'page');
      applyBrush(e, 'background', n.attrs.Background);
      // Auto is Top on desktop, where the designer previews
      const place = n.attrs.TabPlacement && n.attrs.TabPlacement !== 'Auto' ? n.attrs.TabPlacement : 'Top';
      e.classList.add('tabs-' + place.toLowerCase());
      const sel = selectedPageIndex(n);
      const strip = el('div', 'tabstrip');
      n.children.forEach((p, i) => {
        const h = el('div', 'tabhead' + (i === sel ? ' sel' : ''));
        h.textContent = p.attrs.Header || p.local;
        if (p.attrs.Icon && !p.attrs.Icon.startsWith('{')) h.prepend(el('span', 'tab-icon', p.attrs.Icon.length <= 2 ? p.attrs.Icon : '◆'));
        h.dataset.path = p.path;
        h.dataset.tabhead = '1';
        strip.appendChild(h);
      });
      e.appendChild(strip);
      const body = el('div', 'tabbody');
      if (n.children[sel]) body.appendChild(renderNode(n.children[sel], 'tab'));
      else body.appendChild(el('div', 'empty-hint', 'Right-click and choose Add Page'));
      e.appendChild(body);
    },
    CarouselPage(e, n) {
      e.classList.add('carouselpage', 'page');
      applyBrush(e, 'background', n.attrs.Background);
      const sel = selectedPageIndex(n);
      const body = el('div', 'tabbody cp-body');
      if (n.children[sel]) body.appendChild(renderNode(n.children[sel], 'tab'));
      else body.appendChild(el('div', 'empty-hint', 'Right-click and choose Add Page'));
      e.appendChild(body);
      // the dots are the designer's way to pick the page to edit; the real CarouselPage is swiped
      if (n.children.length > 1) {
        const pips = el('div', 'cp-pips');
        n.children.forEach((p, i) => {
          const d = el('div', 'tabhead cp-pip' + (i === sel ? ' sel' : ''));
          d.title = p.attrs.Header || 'Page ' + (i + 1);
          d.dataset.path = p.path;
          d.dataset.tabhead = '1';
          pips.appendChild(d);
        });
        e.appendChild(pips);
      }
    },
    DrawerPage(e, n) {
      const a = n.attrs;
      e.classList.add('drawerpage', 'page');
      applyBrush(e, 'background', a.Background);
      const place = (a.DrawerPlacement || 'Left').toLowerCase();
      e.classList.add('dp-' + place);
      const layout = a.DrawerLayoutBehavior || 'Overlay';
      const behavior = a.DrawerBehavior || 'Auto';
      const compact = /^Compact/.test(layout) && behavior !== 'Flyout';
      const overlay = behavior === 'Flyout' || /Overlay$/.test(layout);
      // open in the file, kept open by Locked, or opened in the designer with the menu button (not saved)
      const fileOpen = /^true$/i.test(a.IsOpen || '');
      const open = behavior !== 'Disabled' && (behavior === 'Locked' || (fileOpen && !S.drawerShut.has(n.path)) || S.drawerPeek.has(n.path));
      const vertical = place === 'top' || place === 'bottom';
      const len = open ? parseNum(a.DrawerLength) ?? 320 : compact ? parseNum(a.CompactDrawerLength) ?? 48 : 0;
      const content = el('div', 'dp-content lay-single');
      content.dataset.slot = 'content';
      n.children.forEach((c) => content.appendChild(renderNode(c, 'single')));
      if (!n.children.length) content.appendChild(el('div', 'empty-hint', 'Drop the main page here'));
      contentAlign(content, n);
      // as Avalonia draws it: a 48px bar over the page with the menu button, except when locked, disabled or compact
      let toggleHost = null;
      if (behavior !== 'Locked' && behavior !== 'Disabled') {
        if (!compact) {
          content.classList.add('dp-has-bar');
          toggleHost = el('div', 'dp-bar');
          // real Avalonia bar (PART_TopBar) uses NavigationControlNavBarBackground resource, not DrawerPage.Background
          const barRes = (S.resources || []).find((r) => r.key === 'NavigationControlNavBarBackground');
          const barVal = a.TopBarBackground || (barRes ? (themedRes(barRes).value || barRes.value) : null);
          if (barVal) applyBrush(toggleHost, 'background', barVal);
          content.appendChild(toggleHost);
        }
        const toggle = el('div', 'dp-toggle', a.DrawerIcon && !a.DrawerIcon.startsWith('{') ? a.DrawerIcon : '');
        if (!toggle.textContent) toggle.innerHTML = '<svg width="20" height="14" viewBox="0 0 20 14" aria-hidden="true"><path d="M0 1h20M0 7h20M0 13h20" stroke="currentColor" stroke-width="1.5"/></svg>';
        toggle.title = open ? 'Close the drawer in the designer (the file keeps IsOpen as it is)' : 'Open the drawer in the designer to edit it (the file keeps IsOpen as it is)';
        toggle.dataset.drawer = n.path;
        (toggleHost || content).appendChild(toggle);
      }
      if (open && overlay) {
        // a click on the shade closes the drawer, as it does in the app
        const shade = el('div', 'dp-backdrop'); // no shade unless BackdropBrush is set, as in the app
        shade.dataset.drawer = n.path;
        shade.title = 'Close the drawer in the designer';
        if (a.BackdropBrush) applyBrush(shade, 'background', a.BackdropBrush);
        content.appendChild(shade);
      }
      const drawer = el('div', 'dp-drawer');
      drawer.dataset.slot = 'pane';
      if (len > 0) drawer.style[vertical ? 'height' : 'width'] = len + 'px';
      else drawer.classList.add('dp-closed');
      if (open && overlay) drawer.classList.add('dp-overlay');
      applyBrush(drawer, 'background', a.DrawerBackground);

      const showText = open || !compact;
      if ((a.DrawerHeader || a.DrawerHeaderBackground || a.DrawerHeaderForeground) && showText) {
        const hd = el('div', 'dp-header', a.DrawerHeader || '');
        applyBrush(hd, 'background', a.DrawerHeaderBackground);
        applyBrush(hd, 'color', a.DrawerHeaderForeground);
        drawer.appendChild(hd);
      }
      const body = el('div', 'dp-body lay-single');
      const kids = n.paneChildren || [];
      const prevCtx = dpOpenCtx;
      dpOpenCtx = open;
      try { kids.forEach((c) => body.appendChild(renderNode(c, 'single'))); } finally { dpOpenCtx = prevCtx; }
      if (!kids.length && len > 0) body.appendChild(el('div', 'empty-hint', open ? 'Drawer (drop here)' : ''));
      drawer.appendChild(body);
      if ((a.DrawerFooter || a.DrawerFooterBackground || a.DrawerFooterForeground) && showText) {
        const ft = el('div', 'dp-footer', a.DrawerFooter || '');
        applyBrush(ft, 'background', a.DrawerFooterBackground);
        applyBrush(ft, 'color', a.DrawerFooterForeground);
        drawer.appendChild(ft);
      }
      e.appendChild(drawer);
      e.appendChild(content);
    },
    UserControl(e, n) { e.classList.add('lay-single'); applyBox(e, n.attrs); renderChildrenInto(e, n, 'single'); textFallback(e, n); contentAlign(e, n); },
    Window(e, n) { e.classList.add('lay-single'); renderChildrenInto(e, n, 'single'); contentAlign(e, n); },
  };

  function itemLabel(n) {
    return n.attrs.Content || n.attrs.Header || n.text || n.local;
  }
  function contentSpan(n, info) {
    const s = el('span', 'content');
    const t = contentText(n, info);
    if (t) s.textContent = t;
    if (n.children.length) renderChildrenInto(s, n, 'single');
    return s;
  }
  function buttonLike(e, n, info, cls) {
    cls.split(' ').forEach((c) => e.classList.add(c));
    applyBox(e, n.attrs);
    const ha = n.attrs.HorizontalContentAlignment;
    if (ha) e.style.justifyContent = ALIGN_CSS[ha] === 'start' ? 'flex-start' : ALIGN_CSS[ha] === 'end' ? 'flex-end' : ALIGN_CSS[ha] === 'center' ? 'center' : 'flex-start';
    e.appendChild(contentSpan(n, info));
  }
  function itemsBox(e, n) {
    e.classList.add('itemsbox');
    applyBox(e, n.attrs);
    const sel = parseNum(n.attrs.SelectedIndex);
    n.children.forEach((c, i) => {
      const ce = renderNode(c, 'items');
      if (dataItemType(c)) {
        // an item written as data (<local:NavItem Title=...>): drawn by the list's ItemTemplate with its values
        ce.textContent = '';
        ce.classList.add('data-item');
        const obj = { type: c.local, values: c.attrs, lists: {} };
        if (n.itemTemplate) { S.dctx.push(obj); try { ce.appendChild(inert(renderNode(n.itemTemplate, 'items'))); } finally { S.dctx.pop(); } }
        else ce.appendChild(el('div', 'tb', Object.values(c.attrs)[0] || c.local));
      }
      if (sel === i) ce.classList.add('selected-item');
      e.appendChild(ce);
    });
    if (n.resourceItems) {
      for (const c of n.resourceItems.items) {
        const ce = renderNode(c, 'items');
        ce.textContent = '';
        ce.classList.add('data-item', 'res-item');
        const obj = { type: c.local, values: c.attrs, lists: {} };
        if (n.itemTemplate) { S.dctx.push(obj); try { ce.appendChild(inert(renderNode(n.itemTemplate, 'items'))); } finally { S.dctx.pop(); } }
        else ce.appendChild(el('div', 'tb', Object.values(c.attrs)[0] || c.local));
        e.appendChild(ce);
      }
      e.title = 'Items of the resource ' + n.resourceItems.key;
      if (!n.resourceItems.items.length) e.classList.add('empty-items');
      return;
    }
    const rows = !n.children.length ? sampleRows(n) : null;
    if (rows) {
      rows.forEach((obj) => e.appendChild(renderSampleRow(n, obj)));
      e.title = 'Sample items from ' + n.attrs.ItemsSource;
    } else if (!n.children.length && /^\{\s*Binding/.test(n.attrs.ItemsSource || '')) {
      // items come from the data source at run time; show placeholders so the control is not blank
      for (let i = 1; i <= 3; i++) e.appendChild(el('div', 'bound-item', 'Item ' + i));
      e.title = 'Items from ' + n.attrs.ItemsSource;
    } else if (!n.children.length) e.classList.add('empty-items');
  }
  /** The placeholder drawn in PlaceholderForeground (or the old WatermarkForeground), a colour or a resource. */
  /** The text layout properties TextBlock shares with SelectableTextBlock (and partly with TextBox). */
  function textStyle(e, a) {
    const fs = parseNum(a.FontSize) ?? 14;
    const lh = parseNum(a.LineHeight), ls = parseNum(a.LineSpacing);
    if (lh !== null || ls) e.style.lineHeight = ((lh !== null ? lh : fs * 1.33) + (ls || 0)) + 'px';
    const ml = parseNum(a.MaxLines);
    if (ml && ml > 0) {
      e.style.display = '-webkit-box';
      e.style.webkitBoxOrient = 'vertical';
      e.style.webkitLineClamp = String(ml);
      e.style.overflow = 'hidden';
    }
    const deco = textDecorationCss(a.TextDecorations);
    if (deco) e.style.textDecorationLine = deco;
    const ff = fontFeaturesCss(a.FontFeatures);
    if (ff) e.style.fontFeatureSettings = ff;
    const fv = fontVariationsCss(a.FontVariations);
    if (fv) e.style.fontVariationSettings = fv;
    const bo = parseNum(a.BaselineOffset);
    if (bo) { e.style.position = e.style.position || 'relative'; e.style.top = -bo + 'px'; }
  }
  function textDecorationCss(v) {
    const map = { underline: 'underline', strikethrough: 'line-through', overline: 'overline' };
    return String(v || '').split(/[\s,]+/).map((x) => map[x.toLowerCase()]).filter(Boolean).join(' ');
  }
  /** "+smcp, -liga, ss01=2" as CSS font-feature-settings. */
  function fontFeaturesCss(v) {
    return String(v || '').split(/[\s,]+/).filter(Boolean).map((x) => {
      const m = /^([+-]?)([a-z0-9]{4})(?:=(\d+))?$/i.exec(x);
      if (!m) return null;
      return '"' + m[2] + '" ' + (m[3] !== undefined ? m[3] : m[1] === '-' ? '0' : '1');
    }).filter(Boolean).join(', ');
  }
  /** "wght=650, wdth=80" as CSS font-variation-settings. */
  function fontVariationsCss(v) {
    return String(v || '').split(/[\s,]+/).filter(Boolean).map((x) => {
      const m = /^([a-z]{4})=(-?\d*\.?\d+)$/i.exec(x);
      return m ? '"' + m[1] + '" ' + m[2] : null;
    }).filter(Boolean).join(', ');
  }
  /** InnerLeftContent and InnerRightContent of the text inputs: plain text on either side of the text. */
  function innerContent(e, a, span) {
    if (a.InnerLeftContent) e.insertBefore(el('span', 'inp-inner left', bindingPreview(a.InnerLeftContent)), span);
    if (a.InnerRightContent) span.after(el('span', 'inp-inner right', bindingPreview(a.InnerRightContent)));
  }
  /** HorizontalContentAlignment, VerticalContentAlignment and TextAlignment of a text input. */
  function inputAlign(e, span, a) {
    const TA = { Left: 'left', Start: 'left', Center: 'center', Right: 'right', End: 'right', Justify: 'justify' };
    if (TA[a.TextAlignment]) span.style.textAlign = TA[a.TextAlignment];
    else if (a.HorizontalContentAlignment && TA[a.HorizontalContentAlignment]) span.style.textAlign = TA[a.HorizontalContentAlignment];
    const VA = { Top: 'flex-start', Center: 'center', Bottom: 'flex-end' };
    if (VA[a.VerticalContentAlignment]) e.style.alignItems = VA[a.VerticalContentAlignment];
  }
  /** The floating placeholder: a small label over the text while the box has a value. */
  function floatingPlaceholder(e, a, hasValue) {
    if (!hasValue || !/^true$/i.test(a.UseFloatingPlaceholder || a.UseFloatingWatermark || '')) return;
    const ph = a.PlaceholderText || a.Watermark;
    if (!ph) return;
    e.classList.add('has-float');
    const fl = el('span', 'float-ph', ph);
    placeholderColor(fl, a);
    e.prepend(fl);
  }
  /** The empty mask of a MaskedTextBox: every input position as the PromptChar, literals as written. */
  function maskPreview(a) {
    const prompt = (a.PromptChar || '_')[0];
    const hide = /^true$/i.test(a.HidePromptOnLeave || '');
    let out = '';
    const m = String(a.Mask);
    for (let i = 0; i < m.length; i++) {
      const ch = m[i];
      if (ch === '\\' && i + 1 < m.length) { out += m[++i]; continue; }
      if ('09#L?&CAa'.includes(ch)) out += hide ? ' ' : prompt;
      else if (ch === '<' || ch === '>' || ch === '|') continue;
      else out += ch;
    }
    return out;
  }
  /** A date as Avalonia's DateTime converter reads it from XAML: ISO (2024-05-17) or M/d/yyyy. */
  function parseDate(v) {
    const s = String(v || '').trim();
    let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
    m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s);
    if (m) return new Date(+m[3], +m[1] - 1, +m[2]);
    return null;
  }
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  /** A .NET date format ("d", "D", "dddd, MMMM d, yyyy", "%d", "MMM") for the preview, with the en-US names. */
  function formatDate(d, fmt) {
    if (fmt === 'd') fmt = 'M/d/yyyy';
    if (fmt === 'D') fmt = 'dddd, MMMM d, yyyy';
    fmt = String(fmt).replace(/^%/, '');
    return fmt.replace(/dddd|ddd|dd|d|MMMM|MMM|MM|M|yyyy|yy|'[^']*'/g, (t) => {
      switch (t) {
        case 'dddd': return DAYS[d.getDay()];
        case 'ddd': return DAYS[d.getDay()].slice(0, 3);
        case 'dd': return String(d.getDate()).padStart(2, '0');
        case 'd': return String(d.getDate());
        case 'MMMM': return MONTHS[d.getMonth()];
        case 'MMM': return MONTHS[d.getMonth()].slice(0, 3);
        case 'MM': return String(d.getMonth() + 1).padStart(2, '0');
        case 'M': return String(d.getMonth() + 1);
        case 'yyyy': return String(d.getFullYear());
        case 'yy': return String(d.getFullYear() % 100).padStart(2, '0');
        default: return t.slice(1, -1);
      }
    });
  }
  /** ISO 8601 style week number, or the first day / first full week rules of the Calendar. */
  function weekNumber(d, firstDay, rule) {
    const jan1 = new Date(d.getFullYear(), 0, 1);
    const off = (jan1.getDay() - firstDay + 7) % 7;
    const day = Math.floor((d - jan1) / 86400000);
    if (rule === 'FirstFullWeek') return Math.floor((day + off) / 7) + (off === 0 ? 1 : 0) || 52;
    if (rule === 'FirstFourDayWeek') return Math.floor((day + off) / 7) + (off <= 3 ? 1 : 0) || 52;
    return Math.floor((day + off) / 7) + 1;
  }
  /** The month view of a Calendar (also the drop-down of a CalendarDatePicker). */
  function calendarMonth(e, a) {
    const sel = parseDate(a.SelectedDate);
    const disp = parseDate(a.DisplayDate) || sel || new Date(2026, 0, 1);
    const lo = parseDate(a.DisplayDateStart), hi = parseDate(a.DisplayDateEnd);
    const first = Math.max(0, DAYS.indexOf(a.FirstDayOfWeek || 'Sunday'));
    const weeks = /^true$/i.test(a.IsWeekNumberVisible || '');
    const head = el('div', 'cal-head', MONTHS[disp.getMonth()] + ' ' + disp.getFullYear());
    const hb = colorToCss(a.HeaderBackground);
    if (hb) head.style.background = hb;
    e.appendChild(head);
    const g = el('div', 'cal-grid' + (weeks ? ' with-weeks' : ''));
    if (weeks) g.appendChild(el('span', 'cal-dow cal-wk', ''));
    for (let i = 0; i < 7; i++) g.appendChild(el('span', 'cal-dow', DAYS[(first + i) % 7].slice(0, 2)));
    const start = new Date(disp.getFullYear(), disp.getMonth(), 1);
    start.setDate(1 - ((start.getDay() - first + 7) % 7));
    for (let w = 0; w < 6; w++) {
      const rowStart = new Date(start.getFullYear(), start.getMonth(), start.getDate() + w * 7);
      if (weeks) g.appendChild(el('span', 'cal-wk', String(weekNumber(rowStart, first, a.WeekNumberRule))));
      for (let i = 0; i < 7; i++) {
        const d = new Date(rowStart.getFullYear(), rowStart.getMonth(), rowStart.getDate() + i);
        const c = el('span', 'cal-day', String(d.getDate()));
        if (d.getMonth() !== disp.getMonth()) c.classList.add('other');
        if ((lo && d < lo) || (hi && d > hi)) c.classList.add('blackout');
        if (sel && +d === +sel) c.classList.add('sel');
        g.appendChild(c);
      }
    }
    e.appendChild(g);
  }
  /** ProgressTextFormat: {0} the value, {1} the percentage, {2} Minimum, {3} Maximum, with .NET number formats. */
  function progressText(fmt, v, pct, mn, mx) {
    const f = fmt ? String(fmt).replace(/^\{\}/, '') : '{1:0}%';
    return f.replace(/\{(\d)(?::([^}]*))?\}/g, (_, i, nf) => {
      const x = [v, pct, mn, mx][+i];
      if (x === undefined) return '';
      const m = /^(?:0\.?(0*)|[FfNn](\d*))$/.exec(nf || '');
      if (!nf) return String(x);
      if (!m) return String(Math.round(x));
      const dp = (m[1] !== undefined ? m[1].length : +(m[2] || 0));
      return x.toFixed(dp);
    });
  }
  function placeholderColor(span, a) {
    const v = a.PlaceholderForeground || a.WatermarkForeground;
    if (!v) return;
    const css = colorToCss(v);
    if (css && !css.includes('gradient')) span.style.color = css;
  }
  function pickerBox(e, text, icons) {
    e.classList.add('inp', 'picker');
    e.appendChild(el('span', 'inp-text', text));
    e.appendChild(el('span', 'caret', icons[0]));
  }
  function shape(e, n) {
    e.classList.add('shape');
    applyBrush(e, 'background', n.attrs.Fill);
    const a = n.attrs;
    const st = parseNum(a.StrokeThickness);
    if (!(a.Stroke && st)) return;
    // a dashed or specially joined outline is drawn in SVG, centred on the edge as Avalonia strokes are
    if (a.StrokeDashArray || (a.StrokeJoin && a.StrokeJoin !== 'Miter')) {
      const NS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('class', 'shape-stroke');
      svg.style.left = svg.style.top = st / 2 + 'px';
      svg.style.width = svg.style.height = 'calc(100% - ' + st + 'px)';
      const ell = n.local === 'Ellipse';
      const s = document.createElementNS(NS, ell ? 'ellipse' : 'rect');
      if (ell) { s.setAttribute('cx', '50%'); s.setAttribute('cy', '50%'); s.setAttribute('rx', '50%'); s.setAttribute('ry', '50%'); }
      else {
        s.setAttribute('width', '100%'); s.setAttribute('height', '100%');
        const rx = parseNum(a.RadiusX), ry = parseNum(a.RadiusY);
        if (rx) s.setAttribute('rx', String(rx));
        if (ry ?? rx) s.setAttribute('ry', String(ry ?? rx));
      }
      s.setAttribute('fill', 'none');
      strokeAttrs(s, a, st);
      svg.appendChild(s);
      e.appendChild(svg);
      return;
    }
    e.style.border = `${st}px solid ${colorToCss(a.Stroke) || 'currentColor'}`;
  }
  /** Stroke, dash, cap and join of a shape as SVG attributes; dash lengths are in stroke widths, as in Avalonia. */
  function strokeAttrs(s, a, st) {
    s.setAttribute('stroke', colorToCss(a.Stroke) || 'gray');
    s.setAttribute('stroke-width', String(st));
    const dash = String(a.StrokeDashArray || '').split(/[\s,]+/).map(Number).filter((x) => Number.isFinite(x) && x >= 0);
    if (dash.length) s.setAttribute('stroke-dasharray', dash.map((x) => x * st).join(' '));
    const off = parseNum(a.StrokeDashOffset);
    if (off) s.setAttribute('stroke-dashoffset', String(off * st));
    const CAP = { Flat: 'butt', Round: 'round', Square: 'square' };
    if (CAP[a.StrokeLineCap]) s.setAttribute('stroke-linecap', CAP[a.StrokeLineCap]);
    const JOIN = { Miter: 'miter', Bevel: 'bevel', Round: 'round' };
    if (JOIN[a.StrokeJoin]) s.setAttribute('stroke-linejoin', JOIN[a.StrokeJoin]);
    const ml = parseNum(a.StrokeMiterLimit);
    if (ml) s.setAttribute('stroke-miterlimit', String(ml));
  }

  // ------------------------------------------------------------------ style rules on the canvas
  // The project's style rules (S.resources entries of kind 'style') are applied to the controls they select, so a
  // Button with Classes="primary" looks the way Button.primary makes it. Only simple selectors are applied: a type,
  // classes and one state, such as TextBlock, Button.primary, .accent or Button.primary:pointerover.
  /*
   * Avalonia facts from the backend (catalog.design, src/axaml/designData.ts), set in init:
   * STATE_DEFS: every state a style can target as [id, pseudo-class, label]; CONTROL_STATES: the states each control
   * offers; BARE_TYPES: controls whose class can drop the theme's look; ITEM_PARTS: the parts of a ComboBox or ListBox
   * class's item panel; LIST_ITEM_TAG: the item type of a list's fixed items.
   */
  let STATE_DEFS = [], STATE_PSEUDO = {}, STATE_LABELS = [], CANVAS_STATES = {}, CONTROL_STATES = {}, BARE_TYPES = [], ITEM_PARTS = {};
  function useDesignData(d) {
    STATE_DEFS = d.states || [];
    STATE_PSEUDO = Object.fromEntries(STATE_DEFS.map((s) => [s[0], s[1]]));
    STATE_LABELS = STATE_DEFS.map((s) => [s[0], s[2]]);
    CANVAS_STATES = Object.fromEntries(STATE_DEFS.filter((s) => s[1]).map((s) => [s[1].slice(1), s[0]]));
    CONTROL_STATES = d.controlStates || {};
    BARE_TYPES = d.bareTypes || [];
    ITEM_PARTS = d.itemParts || {};
    LIST_ITEM_TAG = d.listItemTag || {};
  }
  /** The states offered for a control, plus any the project's rules already use for it. */
  function statesFor(type, have) {
    let ids = CONTROL_STATES[type];
    if (!ids) {
      const info = type ? typeInfo(type) : null;
      // a panel or text can still be hovered or disabled; something that holds focus gets focus states
      const focusable = info && info.events && info.events.some((e) => e.name === 'GotFocus');
      ids = info && info.container !== 'none' ? ['normal', 'hover', 'focuswithin', 'disabled'] : focusable ? ['normal', 'hover', 'focus', 'disabled'] : ['normal', 'hover', 'disabled'];
    }
    const out = ids.slice();
    for (const id of have || []) if (!out.includes(id)) out.push(id);
    return out.map((id) => STATE_DEFS.find((s) => s[0] === id)).filter(Boolean);
  }
  function parseSimpleSelector(sel) {
    const m = /^([A-Za-z_]\w*)?((?:\.[A-Za-z_][\w-]*)*)(?::([\w-]+))?$/.exec(String(sel || '').trim());
    if (!m || (!m[1] && !m[2])) return null;
    if (m[3] && !CANVAS_STATES[m[3]]) return null;
    return { type: m[1] || null, classes: m[2] ? m[2].slice(1).split('.') : [], state: m[3] ? CANVAS_STATES[m[3]] : 'normal' };
  }
  let styleRuleCache = { from: null, rules: [] };
  /** The simple style rules, least specific first (a type, then classes), keeping file order among equals. */
  function canvasStyleRules() {
    if (styleRuleCache.from === S.resources) return styleRuleCache.rules;
    const rules = [];
    (S.resources || []).forEach((r, i) => {
      if (r.kind !== 'style' || !r.setters || !r.setters.length) return;
      const s = parseSimpleSelector(r.key);
      if (s) rules.push(Object.assign(s, { setters: r.setters, weight: (s.type ? 1 : 0) + s.classes.length * 10, order: i }));
    });
    rules.sort((a, b) => a.weight - b.weight || a.order - b.order);
    styleRuleCache = { from: S.resources, rules };
    return rules;
  }
  /** {DynamicResource AccentBrush} or {StaticResource ...}: the resource's value, when the project has it. */
  function resolveResource(v) {
    const r = resolveValue(v);
    return r === null || r === undefined ? v : r;
  }
  /** The setters of the rules that select this node in one state, as attributes. */
  function styleAttrs(node, state) {
    const classes = (node.attrs.Classes || '').split(/\s+/).filter(Boolean);
    const out = {};
    for (const r of canvasStyleRules()) {
      if (r.state !== state || (r.type && r.type !== node.local) || !r.classes.every((c) => classes.includes(c))) continue;
      for (const st of r.setters) {
        if (!st.property) continue;
        // a Setter holding a template: the class drops the theme's look (setBareLook in resources.ts)
        if (st.element) { if (st.property === 'Template') out[BARE_ATTR] = '1'; continue; }
        out[st.property] = resolveResource(st.value);
      }
    }
    return out;
  }
  /** Marks a node whose style replaces its template, so it is drawn without the theme's look. */
  const BARE_ATTR = '__bare';
  /**
   * The state the Style class panel is editing, when it is not Normal: controls of that type with that class are drawn
   * in that state, so a hover effect shows on the canvas while it is being made.
   */
  function forcedState(node) {
    const f = S.classForced;
    if (!f || (f.type && f.type !== node.local)) return null;
    return !f.cls || (node.attrs.Classes || '').split(/\s+/).includes(f.cls) ? f.state : null;
  }
  /** Sets the state the canvas forces (or null), and redraws the canvas when it changed. */
  function setClassForced(f) {
    const a = S.classForced ? JSON.stringify(S.classForced) : '';
    const b = f ? JSON.stringify(f) : '';
    if (a === b) return;
    S.classForced = f;
    if (S.tree && surfaceInner) renderSurface();
  }
  let stateSheet = null;
  function resetStateSheet() {
    if (!stateSheet) { stateSheet = document.createElement('style'); stateSheet.id = 'canvas-state-css'; document.head.appendChild(stateSheet); }
    stateSheet.textContent = '';
  }
  /** CSS declarations for a few style properties, used for the live hover and pressed effects. */
  function stateDecls(a) {
    const d = [];
    const c = (v) => colorToCss(v);
    if (c(a.Background)) d.push('background:' + c(a.Background));
    if (c(a.Foreground)) d.push('color:' + c(a.Foreground));
    if (c(a.BorderBrush)) d.push('border-color:' + c(a.BorderBrush), 'border-style:solid');
    if (a.BorderThickness !== undefined) { const t = parseThickness(a.BorderThickness); d.push(`border-width:${t[1]}px ${t[2]}px ${t[3]}px ${t[0]}px`, 'border-style:solid'); }
    if (a.CornerRadius !== undefined) { const r = parseThickness(a.CornerRadius); d.push(`border-radius:${r[0]}px ${r[1]}px ${r[2]}px ${r[3]}px`); }
    if (a.Padding !== undefined) { const p = parseThickness(a.Padding); d.push(`padding:${p[1]}px ${p[2]}px ${p[3]}px ${p[0]}px`); }
    if (parseNum(a.Opacity) !== null) d.push('opacity:' + parseNum(a.Opacity));
    if (parseNum(a.FontSize) !== null) d.push('font-size:' + parseNum(a.FontSize) + 'px');
    return d.map((x) => x + ' !important').join(';');
  }
  /**
   * The node as the canvas should draw it: the style setters that select it, under its own attributes (a local value
   * wins over a style, as in Avalonia), then the setters of a forced or disabled state on top. Hover and pressed
   * rules become CSS on the element, so they show when the pointer is over it or presses it.
   */
  function styledNode(node, e, sel) {
    if (!canvasStyleRules().length) return node;
    const scope = sel || '.ctl';
    let attrs = Object.assign({}, styleAttrs(node, 'normal'), node.attrs);
    const forced = forcedState(node);
    const states = forced === 'pressed' ? ['hover', 'pressed'] : forced ? [forced] : [];
    if (/^false$/i.test(attrs.IsEnabled || '') && !states.includes('disabled')) states.push('disabled');
    for (const st of states) attrs = Object.assign(attrs, styleAttrs(node, st));
    if (stateSheet && !forced) {
      const key = String(node.path).replace(/[^\w.-]/g, '');
      e.dataset.sx = key;
      const hover = stateDecls(styleAttrs(node, 'hover'));
      const pressed = stateDecls(styleAttrs(node, 'pressed'));
      if (hover) stateSheet.textContent += `${scope}[data-sx="${key}"]:hover{${hover}}\n`;
      if (pressed) stateSheet.textContent += `${scope}[data-sx="${key}"]:active{${pressed}}\n`;
    }
    if (forced) e.dataset.forcedState = forced;
    if (attrs[BARE_ATTR]) { e.classList.add('bare'); delete attrs[BARE_ATTR]; }
    return Object.assign({}, node, { attrs });
  }

  // ------------------------------------------------------------------ design data
  // Sample data written in the AXAML as Design.DataContext, used by the designer only. Bindings below the element
  // that has it show its values, a list shows its sample rows, and a user control drawn where it is used gets the
  // data of the place it is used in.
  // a plain binding, with options that do not change the text; a converter or string format does, so those are left
  function sampleValue(raw) {
    const top = S.dctx[S.dctx.length - 1];
    if (!top || typeof raw !== 'string') return null;
    const m = /^\{\s*(?:Reflection)?Binding\s+(?:Path=)?([A-Za-z_]\w*|\.)\s*(,[^}]*)?\}$/.exec(raw.trim());
    if (!m || (m[2] && /Converter|StringFormat|FallbackValue|TargetNullValue/.test(m[2]))) return null;
    if (m[1] === '.') return typeof top.text === 'string' ? top.text : null;
    const v = top.values && top.values[m[1]];
    return typeof v === 'string' ? v : null;
  }
  /** The node with the bindings that the sample data answers replaced by their values. */
  function withSamples(node) {
    if (!S.dctx.length) return node;
    let attrs = null;
    for (const k of Object.keys(node.attrs)) {
      const v = node.attrs[k];
      if (typeof v !== 'string' || v.charAt(0) !== '{' || k === 'ItemsSource' || k === 'DataContext') continue;
      const s = sampleValue(v);
      if (s === null) continue;
      attrs = attrs || Object.assign({}, node.attrs);
      attrs[k] = s;
    }
    return attrs ? Object.assign({}, node, { attrs }) : node;
  }
  /** The node with each gradient written as a property element turned into the CSS the canvas draws. */
  function withGradients(node) {
    if (!node.gradients) return node;
    const attrs = Object.assign({}, node.attrs);
    for (const k of Object.keys(node.gradients)) { const css = gradientCss(node.gradients[k]); if (css) attrs[k] = 'css:' + css; }
    return Object.assign({}, node, { attrs });
  }
  /** What is drawn as a copy (a user control, a sample row) is not part of this page, so it cannot be selected. */
  function inert(e) {
    e.removeAttribute('data-path');
    e.querySelectorAll('[data-path]').forEach((x) => x.removeAttribute('data-path'));
    e.classList.add('inert');
    return e;
  }
  /** A user control of the project drawn from its own file, in the place it is used. */
  function renderInlineControl(e, tree) {
    e.classList.remove('unknown');
    e.classList.add('inline-ctl');
    const prevRoot = S.ctlRoot;
    S.ctlRoot = tree;
    S.inlineDepth = (S.inlineDepth || 0) + 1;
    try { e.appendChild(inert(renderNode(tree, 'single'))); } finally { S.inlineDepth--; S.ctlRoot = prevRoot; }
  }
  /** The sample objects the list's ItemsSource binding names, when the data in scope has them. */
  function sampleRows(n) {
    const top = S.dctx[S.dctx.length - 1];
    const m = /^\{\s*(?:Reflection)?Binding\s+(?:Path=)?([A-Za-z_]\w*)/.exec(n.attrs.ItemsSource || '');
    const rows = top && m && top.lists ? top.lists[m[1]] : null;
    if (rows && rows.length) return rows.slice(0, 20);
    // a list with a template and sample objects written on it: those are its items
    if (n.designData && n.itemTemplate) return (n.designData.items || [n.designData]).slice(0, 20);
    return null;
  }
  function renderSampleRow(n, obj) {
    const row = el('div', 'bound-item sample');
    S.dctx.push(obj);
    try {
      if (n.itemTemplate) row.appendChild(inert(renderNode(n.itemTemplate, 'items')));
      else row.textContent = Object.values(obj.values || {})[0] || obj.type;
    } finally { S.dctx.pop(); }
    return row;
  }

  /** The "Design data" section of the Binding tab: choose a class and give its sample values. */
  function designDataForm(n) {
    const sec = el('div', 'pg-cat dd');
    const head = el('div', 'pg-cat-head', 'Design data');
    head.addEventListener('click', () => sec.classList.toggle('closed'));
    sec.appendChild(head);
    const body = el('div', 'pg-cat-body dd-body');
    sec.appendChild(body);
    const cur = n.designData || null;
    body.appendChild(el('div', 'bd-note', 'Sample values the designer shows for bindings here and below. They are not used when the app runs.'));
    const classes = itemClassNames(cur ? cur.type : '');
    const sel = el('select', 'bd-path dd-type');
    sel.setAttribute('aria-label', 'Design data class');
    const none = el('option', '', '(none)');
    none.value = '';
    sel.appendChild(none);
    for (const [name, ns] of classes) { const o = el('option', '', name + (ns ? '  (' + ns + ')' : '')); o.value = name; sel.appendChild(o); }
    sel.value = cur ? cur.type : '';
    body.appendChild(sel);
    const fields = el('div', 'dd-fields');
    body.appendChild(fields);
    const inputs = {};
    const names = (t) => {
      const fm = (S.formModels || []).find((m) => m.name === t);
      if (fm) return fm.fields.map((f) => f.member);
      const bt = S.bindables && S.bindables.types && S.bindables.types[t];
      if (bt) return bt.members.filter((m) => m.kind !== 'collection').map((m) => m.name);
      return cur && cur.type === t ? Object.keys(cur.values) : [];
    };
    const draw = () => {
      fields.textContent = '';
      for (const k of Object.keys(inputs)) delete inputs[k];
      const t = sel.value;
      if (!t) return;
      for (const name of names(t)) {
        const row = el('div', 'dd-row');
        row.appendChild(el('label', 'dd-label', name));
        const inp = el('input', 'dd-input');
        inp.type = 'text';
        inp.setAttribute('aria-label', name);
        inp.value = cur && cur.type === t && cur.values[name] !== undefined ? cur.values[name] : '';
        inputs[name] = inp;
        row.appendChild(inp);
        fields.appendChild(row);
      }
      const apply = el('button', 'pg-btn dd-apply', 'Apply');
      apply.addEventListener('click', () => {
        const values = {};
        for (const k of Object.keys(inputs)) if (inputs[k].value !== '') values[k] = inputs[k].value;
        bridge.send({ type: 'setDesignData', path: n.path, itemType: t, values });
      });
      fields.appendChild(apply);
    };
    sel.addEventListener('change', draw);
    draw();
    if (cur) {
      const clear = el('button', 'pg-btn dd-clear', 'Remove design data');
      clear.addEventListener('click', () => bridge.send({ type: 'setDesignData', path: n.path, itemType: '', values: {} }));
      body.appendChild(clear);
    }
    return sec;
  }

  function renderNode(node, parentKind) {
    const e0 = el('div', 'ctl t-' + node.local);
    // sample data of this element: a control drawn inside another page takes the data of the place it is used in
    const hasData = !!node.designData && (S.dctx.length === 0 || S.ctlRoot !== node);
    if (hasData) S.dctx.push(node.designData);
    node = withGradients(withSamples(styledNode(node, e0)));
    const info = typeInfo(node.local);
    const kind = info ? info.container : 'none';
    const e = e0;
    e.dataset.path = node.path;
    e.dataset.kind = kind;
    if (!info && !RENDER[node.local]) e.classList.add('unknown');
    applyCommon(e, node, parentKind, info);
    const r = RENDER[node.local];
    if (r) r(e, node, info);
    else if (kind === 'grid' || kind === 'stack' || kind === 'wrap' || kind === 'dock' || kind === 'canvas' || kind === 'uniform' || kind === 'relative') {
      renderPanel(e, node, kind === 'relative' ? 'stack' : kind);
      if (kind === 'relative') e.dataset.kind = 'relative';
    } else if (!info) {
      // unknown / custom control: a control of the project is drawn from its own file, others get a labelled placeholder
      const own = S.ctlTrees && S.ctlTrees[node.local];
      if (own && (S.inlineDepth || 0) < 4) {
        renderInlineControl(e, own);
        e.title = node.tag;
      } else {
      e.appendChild(el('div', 'unk-label', node.tag));
      }
      if (node.children.length && !(own && (S.inlineDepth || 0) < 4)) {
        const kids = el('div', 'lay-stack');
        kids.style.flexDirection = 'column';
        for (const c of node.children) { const ce = renderNode(c, 'stack'); applyFlexAlign(ce, false); kids.appendChild(ce); }
        e.appendChild(kids);
      }
    } else {
      e.appendChild(el('div', 'unk-label', node.local));
      if (node.children.length) renderChildrenInto(e, node, 'single');
    }
    if (hasData) S.dctx.pop();
    return e;
  }

  // ------------------------------------------------------------------ surface
  /** The size the canvas draws the root at: the preview size when one is chosen, else the size of the file. */
  function designSize(root) {
    const [fw, fh] = fileDesignSize(root);
    const p = S.preview;
    if (!p || S.template) return [fw, fh];
    if (p.kind === 'custom') return [p.w, p.h ?? fh];
    return [PREVIEW_SIZES[p.kind].w, PREVIEW_SIZES[p.kind].h];
  }
  /** Width and Height of the root, else its design size, else a default for its kind. */
  function fileDesignSize(root) {
    const a = root.attrs;
    let w = parseNum(a.Width), h = parseNum(a.Height);
    if (root.local !== 'Window') {
      w = w ?? parseNum(a['d:DesignWidth']) ?? 400;
      h = h ?? parseNum(a['d:DesignHeight']) ?? 300;
    } else {
      w = w ?? parseNum(a['d:DesignWidth']) ?? 800;
      h = h ?? parseNum(a['d:DesignHeight']) ?? 450;
    }
    return [w, h];
  }

  function renderSurface() {
    surfaceInner.textContent = '';
    resetStateSheet();
    if (!S.tree) return;
    const root = S.tree;
    applySizeView();
    applyCompView();
    updateSizeBar();
    if (S.template) return renderTemplateSurface(root);
    const [w, h] = designSize(root);
    const frame = el('div', 'win ' + (root.local === 'Window' ? 'is-window' : 'is-control'));
    const client = el('div', 'client lay-single ctl t-' + root.local);
    // the root's own classes and type styles apply to it too (Window.shell sets the Background of the window)
    const ra = styledNode(root, client).attrs;
    frame.dataset.path = root.path;
    frame.dataset.kind = 'single';
    if (root.local === 'Window') {
      const tb = el('div', 'titlebar');
      tb.appendChild(el('span', 'title', ra.Title || ''));
      const btns = el('span', 'tbtns');
      const noResize = /^false$/i.test(ra.CanResize || '') || ra.ResizeMode === 'NoResize';
      const mkBtn = (glyphText, off) => { const b = el('span', 'tbtn' + (off ? ' off' : ''), glyphText); btns.appendChild(b); };
      mkBtn('—', /^false$/i.test(ra.CanMinimize || ''));
      mkBtn('□', noResize || /^false$/i.test(ra.CanMaximize || ''));
      mkBtn('✕', false);
      tb.appendChild(btns);
      // no title bar for a window without decorations; an extended client area draws the content under it
      const deco = ra.WindowDecorations || ra.SystemDecorations;
      if (deco === 'None') tb.style.display = 'none';
      if (/^true$/i.test(ra.ExtendClientAreaToDecorationsHint || '')) {
        frame.classList.add('extended');
        const hh = parseNum(ra.ExtendClientAreaTitleBarHeightHint);
        if (hh !== null && hh >= 0) tb.style.height = hh + 'px';
      }
      if (ra.RequestedThemeVariant === 'Dark' || ra.RequestedThemeVariant === 'Light') frame.classList.add('theme-' + ra.RequestedThemeVariant.toLowerCase());
      frame.appendChild(tb);
    } else {
      const tag = el('div', 'win-tag', root.attrs['x:Class'] ? root.attrs['x:Class'].split('.').pop() : root.local);
      tag.title = 'Drag to move the preview on the canvas. Double-click to put it back.';
      frame.appendChild(tag);
      if (root.local === 'ContentPage' || root.local === 'NavigationPage') { const bar = navBar(root); if (bar) frame.appendChild(bar); }
    }
    // Width and Height are the client area, as in Avalonia: the frame adds its 1px border and a Window's title bar
    const bar = frame.querySelector(':scope > .titlebar');
    const barH = bar && bar.style.display !== 'none' && !frame.classList.contains('extended') ? (parseNum(bar.style.height) ?? 30) : 0;
    frame.dataset.chromeW = '2';
    frame.dataset.chromeH = String(2 + barH);
    frame.style.width = w + 2 + 'px';
    frame.style.height = h + 2 + barH + 'px';
    client.dataset.path = root.path;
    client.dataset.kind = 'single';
    client.dataset.root = '1';
    applyBrush(client, 'background', ra.Background);
    if (S.comp) compRootLook(client, Object.assign({}, root, { attrs: ra }));
    if (ra.Padding !== undefined) { const p = parseThickness(ra.Padding); client.style.padding = `${p[1]}px ${p[2]}px ${p[3]}px ${p[0]}px`; }
    if (ra.Foreground) applyBrush(client, 'color', ra.Foreground);
    if (ra.FontSize && parseNum(ra.FontSize) !== null) client.style.fontSize = parseNum(ra.FontSize) + 'px';
    if (ra.FontFamily) { const fc = fontCss(ra.FontFamily); if (fc) client.style.fontFamily = fc; }
    S.dctx = root.designData ? [root.designData] : [];
    S.inlineDepth = 0;
    S.ctlRoot = null;
    if (PAGE_HOSTS.has(root.local)) {
      const host = el('div', 'ctl page-host t-' + root.local);
      host.dataset.path = root.path;
      host.dataset.kind = kindOf(root);
      RENDER[root.local](host, root, typeInfo(root.local));
      client.appendChild(host);
    } else for (const c of root.children) client.appendChild(renderNode(c, 'single'));
    textFallback(client, root);
    contentAlign(client, root);
    if (ra.FlowDirection === 'RightToLeft') client.style.direction = 'rtl';
    if (ra.LetterSpacing !== undefined && parseNum(ra.LetterSpacing) !== null) client.style.letterSpacing = parseNum(ra.LetterSpacing) + 'px';
    frame.appendChild(client);
    // window resize grips
    ['e', 's', 'se'].forEach((d) => {
      const g = el('div', 'win-grip grip-' + d);
      g.dataset.grip = d;
      frame.appendChild(g);
    });
    // a drawer opened or closed in the designer only: said outside the page, so nothing is drawn that the app has not
    const peeks = [];
    walk(root, (n) => {
      if (n.local !== 'DrawerPage') return;
      const fileOpen = /^true$/i.test(n.attrs.IsOpen || '');
      if (S.drawerPeek.has(n.path)) peeks.push([n, 'Drawer opened in the designer', 'Close']);
      else if (fileOpen && S.drawerShut.has(n.path)) peeks.push([n, 'Drawer closed in the designer (IsOpen is True)', 'Show it']);
    });
    if (peeks.length) {
      const bar = el('div', 'win-peek');
      for (const [n, text, act] of peeks) {
        const chip = el('div', 'win-peek-chip');
        chip.appendChild(el('span', 'win-peek-text', text));
        const b = el('button', 'win-peek-btn', act);
        b.type = 'button';
        b.dataset.drawer = n.path;
        b.title = act === 'Close' ? 'Close the drawer again; the file does not change' : 'Show the drawer open, as the file has it';
        chip.appendChild(b);
        bar.appendChild(chip);
      }
      frame.appendChild(bar);
    }
    surfaceInner.appendChild(frame);
    windowFrame = frame;
    fitViewboxes(frame);
    surfaceInner.appendChild(overlay);
    applyZoom();
    updateOverlay();
  }

  /** The frame's border and title bar, which are not part of the file's Width and Height. */
  function frameChrome() {
    return windowFrame ? [parseNum(windowFrame.dataset.chromeW) || 0, parseNum(windowFrame.dataset.chromeH) || 0] : [0, 0];
  }

  /**
   * A Viewbox scales its child to the space: Uniform (the default) keeps the aspect, Fill stretches, UniformToFill
   * covers, None leaves it. Avalonia then sizes the Viewbox to the scaled child, centered in its slot. Needs layout,
   * so it runs once the frame is in the page.
   */
  function fitViewboxes(root) {
    // a PathIcon scales its geometry's bounds, not a fixed 24 unit square
    root.querySelectorAll('svg[data-fit-geometry]').forEach((svg) => {
      const p = svg.querySelector('path');
      if (!p || typeof p.getBBox !== 'function') return;
      try {
        const b = p.getBBox();
        if (b.width > 0 && b.height > 0) svg.setAttribute('viewBox', b.x + ' ' + b.y + ' ' + b.width + ' ' + b.height);
        else if (b.width > 0 || b.height > 0) svg.setAttribute('viewBox', b.x + ' ' + b.y + ' ' + Math.max(b.width, 0.001) + ' ' + Math.max(b.height, 0.001));
      } catch (_) { /* not drawn yet */ }
    });
    root.querySelectorAll('.viewbox').forEach((vb) => {
      const child = vb.querySelector(':scope > .ctl');
      if (!child || !vb.clientWidth || !vb.clientHeight) return;
      child.style.position = 'absolute';
      child.style.left = '0';
      child.style.top = '0';
      child.style.transformOrigin = '0 0';
      if (!child.style.width) child.style.width = 'max-content';
      const cw = child.offsetWidth, ch = child.offsetHeight;
      if (!cw || !ch) return;
      const aw = vb.clientWidth, ah = vb.clientHeight;
      const mode = vb.dataset.stretch || 'Uniform';
      let sx = aw / cw, sy = ah / ch;
      if (mode === 'Uniform') sx = sy = Math.min(sx, sy);
      else if (mode === 'UniformToFill') sx = sy = Math.max(sx, sy);
      else if (mode === 'None') sx = sy = 1;
      const dir = vb.dataset.stretchDirection;
      if (dir === 'UpOnly') { sx = Math.max(1, sx); sy = Math.max(1, sy); }
      if (dir === 'DownOnly') { sx = Math.min(1, sx); sy = Math.min(1, sy); }
      child.style.transform = 'scale(' + sx + ',' + sy + ')';
      // the Viewbox takes the scaled size, centered where it was stretched
      const sw = Math.min(aw, cw * sx), sh = Math.min(ah, ch * sy);
      if (!vb.style.width) { vb.style.width = sw + 'px'; if (vb.style.justifySelf === 'stretch' || !vb.style.justifySelf) vb.style.justifySelf = 'center'; }
      if (!vb.style.height) { vb.style.height = sh + 'px'; if (vb.style.alignSelf === 'stretch' || !vb.style.alignSelf) vb.style.alignSelf = 'center'; }
    });
  }

  /**
   * The bar a NavigationPage draws above a page, as this page sets it up: its Header as the title and, once the user
   * has navigated to it, a back button. S.navPreview 'first' shows the page as the first one, which has no back button.
   */
  const NAV_STYLE = {
    bar: 'NavigationPage /template/ Border#PART_NavigationBar',
    header: 'NavigationPage /template/ ContentPresenter#PART_Header',
    arrow: 'NavigationPage /template/ Path#PART_BackButtonDefaultIcon',
    shadow: 'NavigationPage /template/ Border#PART_NavBarShadow',
  };
  function navStyleRule(selector) { return (S.resources || []).find((r) => r.kind === 'style' && r.key === selector); }
  function navStyleGet(selector, prop) { const r = navStyleRule(selector); const s = r && r.setters && r.setters.find((x) => x.property === prop); return s ? s.value : ''; }

  function navBar(root) {
    const a = root.attrs;
    if (a['NavigationPage.HasNavigationBar'] === 'False') return null;
    const bar = el('div', 'navbar');
    bar.title = 'Navigation bar that NavigationPage adds. Click to change it.';
    const h = parseNum(a['NavigationPage.BarHeightOverride'] ?? a.BarHeight);
    const styledH = parseNum(navStyleGet(NAV_STYLE.bar, 'MinHeight') || navStyleGet(NAV_STYLE.bar, 'Height'));
    bar.style.height = (h !== null && h >= 0 ? h : (styledH !== null && styledH >= 0 ? styledH : 48)) + 'px';
    if (a['NavigationPage.BarLayoutBehavior'] === 'Overlay') bar.classList.add('overlay');
    const bg = resolveResource(navStyleGet(NAV_STYLE.bar, 'Background'));
    const border = resolveResource(navStyleGet(NAV_STYLE.bar, 'BorderBrush'));
    const bth = navStyleGet(NAV_STYLE.bar, 'BorderThickness');
    if (bg) bar.style.background = bg;
    if (border) bar.style.borderBottomColor = border;
    if (bth) { const p = parseThickness(bth); bar.style.borderBottomWidth = (p[3] || 0) + 'px'; }
    const shadow = navStyleGet(NAV_STYLE.shadow, 'IsVisible');
    const hasShadow = a.HasShadow;
    if (shadow === 'True' || shadow === 'true' || (/^true$/i.test(hasShadow || '') && shadow !== 'False' && shadow !== 'false')) bar.style.boxShadow = '0 2px 6px rgba(0,0,0,.35)';
    const showBack = root.local === 'NavigationPage' ? a.IsBackButtonVisible !== 'False' : a['NavigationPage.HasBackButton'] !== 'False';
    if (S.navPreview !== 'first' && showBack) {
      const back = el('span', 'nav-back');
      const content = a['NavigationPage.BackButtonContent'];
      if (content) back.textContent = content;
      else {
        const arrowColor = resolveResource(navStyleGet(NAV_STYLE.arrow, 'Fill') || navStyleGet(NAV_STYLE.arrow, 'Stroke')) || 'currentColor';
        back.innerHTML = '<svg width="18" height="18" viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3 5 8l5 5" fill="none" stroke="' + arrowColor.replace(/"/g, '&quot;') + '" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
      }
      if (a['NavigationPage.IsBackButtonEnabled'] === 'False') back.classList.add('disabled');
      bar.appendChild(back);
    }
    const titleText = a.Header || (root.local === 'NavigationPage' ? 'NavigationPage' : '');
    const title = el('span', 'nav-title', titleText);
    const fg = resolveResource(navStyleGet(NAV_STYLE.header, 'TextElement.Foreground') || navStyleGet(NAV_STYLE.header, 'Foreground'));
    const fs = parseNum(navStyleGet(NAV_STYLE.header, 'TextElement.FontSize') || navStyleGet(NAV_STYLE.header, 'FontSize'));
    const fw = navStyleGet(NAV_STYLE.header, 'TextElement.FontWeight') || navStyleGet(NAV_STYLE.header, 'FontWeight');
    if (fg) title.style.color = fg;
    if (fs !== null && fs > 0) title.style.fontSize = fs + 'px';
    if (fw) title.style.fontWeight = fw;
    bar.appendChild(title);
    return bar;
  }
  /** Shows the Navigation bar settings of the page, opened and in view. */
  function showNavSettings(node) {
    const target = node || S.tree;
    if (target && (target.local === 'ContentPage' || target.local === 'NavigationPage')) {
      if (!(S.selection.length === 1 && S.selection[0] === target.path)) setSelection([target.path]);
    } else if (S.tree && !(S.selection.length === 1 && S.selection[0] === S.tree.path)) {
      setSelection([S.tree.path]);
    }
    openNavBarDialog();
  }

  function closeNavBarDialog() {
    closeColorPicker();
    const w = document.querySelector('.nav-bar-dialog-wrap');
    if (w) w.remove();
  }
  function navStyleEdit(selector, property, value) {
    const rule = navStyleRule(selector);
    bridge.send({ type: 'editStyle', source: (rule && rule.source) || 'App.axaml', selector, property, value: value && String(value).trim() ? String(value).trim() : null });
  }
  function navValueInput(label, selector, prop, kind) {
    const row = el('div', 'nav-ed-row');
    row.appendChild(el('div', 'pg-label', label));
    const wrap = el('div', 'class-val nav-ed-val');
    const cur = navStyleGet(selector, prop);
    const inp = el('input', 'pg-input');
    inp.type = 'text';
    inp.value = cur;
    inp.placeholder = kind === 'color' ? '#1a237e or {DynamicResource Key}' : '';
    const typed = () => { const t = kind === 'color' ? normalizeColorText(inp.value) : inp.value.trim(); inp.value = t; return t; };
    const sw = kind === 'color' ? colorPickButton(label, () => inp.value, (c) => { inp.value = c; navStyleEdit(selector, prop, c); }, 'color-swatch') : el('span', 'color-swatch none');
    inp.addEventListener('input', () => { if (sw.refresh) sw.refresh(); });
    inp.addEventListener('change', () => navStyleEdit(selector, prop, typed()));
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { inp.blur(); navStyleEdit(selector, prop, typed()); } });
    if (kind === 'color') wrap.appendChild(sw);
    wrap.appendChild(inp);
    if (kind === 'color' || kind === 'brush') {
      const pick = el('select', 'pg-input class-res');
      pick.title = 'Use a resource';
      const o0 = el('option', '', 'Resource'); o0.value = ''; pick.appendChild(o0);
      for (const r of (S.resources || []).filter((r) => ['brush', 'color'].includes(r.kind))) { const o = el('option', '', r.key); o.value = r.key; pick.appendChild(o); }
      pick.addEventListener('change', () => { if (!pick.value) return; inp.value = '{DynamicResource ' + pick.value + '}'; inp.dispatchEvent(new Event('input')); navStyleEdit(selector, prop, inp.value); pick.value = ''; });
      wrap.appendChild(pick);
    }
    row.appendChild(wrap);
    return row;
  }
  function navNumInput(label, selector, prop, min, max) {
    const row = el('div', 'nav-ed-row');
    row.appendChild(el('div', 'pg-label', label));
    const inp = el('input', 'pg-input');
    inp.type = 'number';
    if (min !== undefined) inp.min = String(min);
    if (max !== undefined) inp.max = String(max);
    inp.value = navStyleGet(selector, prop);
    inp.placeholder = 'default';
    inp.addEventListener('change', () => navStyleEdit(selector, prop, inp.value));
    row.appendChild(inp);
    return row;
  }
  function navSelectInput(label, selector, prop, options) {
    const row = el('div', 'nav-ed-row');
    row.appendChild(el('div', 'pg-label', label));
    const sel = el('select', 'pg-input');
    const blank = el('option', '', '(default)'); blank.value = ''; sel.appendChild(blank);
    for (const o of options) { const op = el('option', '', o); op.value = o; sel.appendChild(op); }
    sel.value = navStyleGet(selector, prop) || '';
    sel.addEventListener('change', () => navStyleEdit(selector, prop, sel.value));
    row.appendChild(sel);
    return row;
  }
  function navBoolRow(label, selector, prop, def) {
    const row = el('div', 'nav-ed-row');
    row.appendChild(el('div', 'pg-label', label));
    const sel = el('select', 'pg-input');
    [['', '(default)'], ['True', 'Yes'], ['False', 'No']].forEach(([v, t]) => { const o = el('option', '', t); o.value = v; sel.appendChild(o); });
    sel.value = navStyleGet(selector, prop) || '';
    sel.addEventListener('change', () => navStyleEdit(selector, prop, sel.value));
    row.appendChild(sel);
    return row;
  }

  function openNavBarDialog() {
    closeNavBarDialog();
    const node = (S.selection.length === 1 && findByPath(S.tree, S.selection[0])) || S.tree;
    if (!node || (node.local !== 'ContentPage' && node.local !== 'NavigationPage')) return;
    const wrap = el('div', 'res-dialog-wrap nav-bar-dialog-wrap');
    const dlg = el('div', 'res-dialog nav-bar-dialog');
    dlg.setAttribute('role', 'dialog');
    dlg.setAttribute('aria-modal', 'true');
    dlg.setAttribute('aria-label', 'Edit navigation bar');
    wrap.appendChild(dlg);
    wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) closeNavBarDialog(); });
    wrap.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeNavBarDialog(); } });

    const head = el('div', 'rd-head');
    const titles = el('div', 'rd-titles');
    titles.appendChild(el('div', 'rd-title', 'Navigation bar'));
    titles.appendChild(el('div', 'rd-sub', 'Visual settings for the bar NavigationPage draws above this page. Saved as style rules in App.axaml.'));
    head.appendChild(titles);
    const x = el('button', 'rd-close', 'x');
    x.setAttribute('aria-label', 'Close');
    x.addEventListener('click', closeNavBarDialog);
    head.appendChild(x);
    dlg.appendChild(head);

    const body = el('div', 'rd-body nav-ed-body');
    const left = el('div', 'rd-fields nav-ed-fields');

    const sec = (title) => { const s = el('div', 'nav-ed-sec'); s.appendChild(el('div', 'nav-ed-sec-title', title)); left.appendChild(s); return s; };
    const barSec = sec('Bar');
    barSec.appendChild(navValueInput('Background', NAV_STYLE.bar, 'Background', 'color'));
    barSec.appendChild(navValueInput('Border color', NAV_STYLE.bar, 'BorderBrush', 'color'));
    barSec.appendChild(navNumInput('Height', NAV_STYLE.bar, 'MinHeight', 24, 200));
    barSec.appendChild(navBoolRow('Shadow', NAV_STYLE.shadow, 'IsVisible'));

    const titleSec = sec('Title');
    titleSec.appendChild(navValueInput('Color', NAV_STYLE.header, 'TextElement.Foreground', 'color'));
    titleSec.appendChild(navNumInput('Size', NAV_STYLE.header, 'TextElement.FontSize', 8, 72));
    titleSec.appendChild(navSelectInput('Weight', NAV_STYLE.header, 'TextElement.FontWeight', ['Normal', 'Medium', 'SemiBold', 'Bold']));

    const backSec = sec('Back arrow');
    backSec.appendChild(navValueInput('Color', NAV_STYLE.arrow, 'Fill', 'color'));

    body.appendChild(left);

    const preview = el('div', 'nav-ed-preview');
    preview.appendChild(el('div', 'rd-preview-label', 'Preview'));
    const sample = el('div', 'navbar nav-ed-sample');
    const back = el('span', 'nav-back');
    back.innerHTML = '<svg width="18" height="18" viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3 5 8l5 5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    sample.appendChild(back);
    sample.appendChild(el('span', 'nav-title', node.attrs.Header || (node.local === 'NavigationPage' ? 'NavigationPage' : 'Title')));
    preview.appendChild(sample);
    const note = el('div', 'nav-ed-note', 'This edits the NavigationPage theme parts. The canvas preview updates when the style is saved.');
    preview.appendChild(note);
    body.appendChild(preview);

    dlg.appendChild(body);
    const foot = el('div', 'rd-foot');
    const done = el('button', 'pg-btn rd-create', 'Done');
    done.addEventListener('click', closeNavBarDialog);
    foot.appendChild(done);
    dlg.appendChild(foot);

    document.getElementById('app').appendChild(wrap);
    done.focus();
  }
  /** Designer only: draw the page as the first page, or as one the user navigated to (which gets a back button). */
  const NAV_LABELS = {
    'Header': 'Title',
    'NavigationPage.HasNavigationBar': 'Show bar',
    'NavigationPage.HasBackButton': 'Back button',
    'NavigationPage.IsBackButtonEnabled': 'Back enabled',
    'NavigationPage.BackButtonContent': 'Back text',
    'NavigationPage.BarHeightOverride': 'Bar height',
    'NavigationPage.BarLayoutBehavior': 'Bar layout',
    'IsBackButtonVisible': 'Back buttons',
    'BarHeight': 'Bar height',
    'HasShadow': 'Shadow',
    'IsGestureEnabled': 'Swipe back',
  };
  function navPreviewRow() {
    const row = el('div', 'pg-row nav-preview-row nav-preview-row-stack');
    row.dataset.prop = 'Preview';
    const label = el('div', 'pg-label', 'Preview as');
    label.title = 'Only changes the canvas. The back button appears on pages the user navigates to, not on the first page.';
    row.appendChild(label);
    const wrap = el('div', 'pg-cell nav-preview-wrap');
    const seg = el('div', 'nav-seg');
    const opts = [['pushed', 'After navigating'], ['first', 'First page']];
    for (const [id, text] of opts) {
      const b = el('button', 'nav-seg-btn' + ((S.navPreview || 'pushed') === id ? ' on' : ''), text);
      b.type = 'button';
      b.dataset.preview = id;
      b.addEventListener('click', () => {
        S.navPreview = id;
        seg.querySelectorAll('.nav-seg-btn').forEach((x) => x.classList.toggle('on', x.dataset.preview === id));
        renderSurface();
      });
      seg.appendChild(b);
    }
    wrap.appendChild(seg);
    const styleBtn = el('button', 'pg-btn nav-style-btn', 'Bar colors & style…');
    styleBtn.type = 'button';
    styleBtn.title = 'Set the bar background, title, arrow and more';
    styleBtn.addEventListener('click', () => openNavBarDialog());
    wrap.appendChild(styleBtn);
    row.appendChild(wrap);
    return row;
  }

  /** The item template editor draws the DataTemplate as one list item of the chosen width. */
  function renderTemplateSurface(root) {
    const frame = el('div', 'win is-control tpl-frame');
    if (S.template.stale) {
      const bar = el('div', 'tpl-stale');
      bar.appendChild(el('span', '', 'The list now holds ' + S.template.stale.expected + ' but this template is typed ' + S.template.stale.current + '. '));
      const fix = el('button', 'pg-btn tpl-retype', 'Update template to ' + S.template.stale.expected);
      fix.title = 'Sets x:DataType and moves {Binding .} to a field of the new type';
      fix.addEventListener('click', () => bridge.send({ type: 'retypeTemplate' }));
      bar.appendChild(fix);
      surfaceInner.appendChild(bar);
    }
    frame.dataset.path = root.path;
    frame.dataset.kind = 'single';
    frame.style.width = (S.tplWidth || 360) + 'px';
    const head = el('div', 'tpl-head', (S.template.listLocal || 'List') + ' item' + (S.template.itemType ? ' of ' + S.template.itemType : ''));
    frame.appendChild(head);
    const client = el('div', 'client lay-single ctl t-DataTemplate tpl-client');
    client.dataset.path = root.path;
    client.dataset.kind = 'single';
    client.dataset.root = '1';
    for (const c of root.children) client.appendChild(renderNode(c, 'single'));
    if (!root.children.length) client.appendChild(el('div', 'tpl-empty', 'Empty item. Drag a field or a control here.'));
    frame.appendChild(client);
    surfaceInner.appendChild(frame);
    windowFrame = frame;
    surfaceInner.appendChild(overlay);
    applyZoom();
    updateOverlay();
  }

  function applyZoom() {
    surfaceInner.style.transform = `scale(${S.zoom})`;
    surfaceInner.style.transformOrigin = '0 0';
    const pos = framePlace();
    surfaceInner.style.left = pos.x + 'px';
    surfaceInner.style.top = pos.y + 'px';
    const frame = windowFrame;
    if (frame) {
      const fw = frame.offsetWidth || parseNum(frame.style.width) || 0;
      const fh = frame.offsetHeight || parseNum(frame.style.height) || 0;
      $('#zoomer').style.width = Math.ceil(Math.max(pos.x + fw * S.zoom + 40, S.panRoom.w)) + 'px';
      $('#zoomer').style.height = Math.ceil(Math.max(pos.y + fh * S.zoom + 40, S.panRoom.h)) + 'px';
    }
    const zs = $('#zoomsel');
    if (zs) {
      // a zoom that is not one of the steps (after Fit, or a wheel step from there) gets an entry of its own
      const pct = String(Math.round(S.zoom * 100));
      zs.querySelectorAll('option[data-custom]').forEach((o) => o.remove());
      if (![...zs.options].some((o) => o.value === pct)) {
        const o = el('option', '', pct + '%');
        o.value = pct;
        o.dataset.custom = '1';
        zs.insertBefore(o, zs.querySelector('option[value="fit"]'));
      }
      zs.value = pct;
    }
    const zl = $('#zoomlabel');
    if (zl) zl.textContent = Math.round(S.zoom * 100) + '%';
  }

  const ZOOM_MIN = 0.1;
  const ZOOM_MAX = 4;
  const ZOOM_STEPS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3];

  /**
   * Zooms to z and keeps the point under (clientX, clientY) where it was on screen, so what you were looking at
   * does not slide away. Without a point it is the middle of the view.
   */
  function zoomTo(z, clientX, clientY) {
    z = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z));
    if (Math.abs(z - S.zoom) < 1e-9) return;
    if (clientX === undefined) {
      const w = canvasWrap.getBoundingClientRect();
      clientX = w.left + canvasWrap.clientWidth / 2;
      clientY = w.top + canvasWrap.clientHeight / 2;
    }
    const before = surfaceInner.getBoundingClientRect();
    const old = S.zoom || 1;
    // the spot under the pointer, in the unscaled coordinates of the surface
    const ux = (clientX - before.left) / old;
    const uy = (clientY - before.top) / old;
    S.zoom = z;
    persist();
    applyZoom();
    const after = surfaceInner.getBoundingClientRect();
    canvasWrap.scrollLeft += after.left + ux * z - clientX;
    canvasWrap.scrollTop += after.top + uy * z - clientY;
    updateOverlay();
  }

  /** The next step above or below the current zoom, whatever the current zoom is. */
  function stepZoom(dir) {
    const z = S.zoom;
    if (dir > 0) return ZOOM_STEPS.find((s) => s > z + 1e-6) || ZOOM_STEPS[ZOOM_STEPS.length - 1];
    for (let i = ZOOM_STEPS.length - 1; i >= 0; i--) if (ZOOM_STEPS[i] < z - 1e-6) return ZOOM_STEPS[i];
    return ZOOM_STEPS[0];
  }

  /** The zoom at which the whole preview is in view, from the top left. */
  // ------------------------------------------------------------------ preview size
  /** Chooses the preview size (null for the file's own) and redraws; the file is never changed. */
  /** Eases the redrawn page from the size it had, so a change of preview size is seen as the page growing or shrinking. */
  function animateFrameFrom(before) {
    if (!before || !windowFrame || typeof windowFrame.animate !== 'function') return;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const w = windowFrame.offsetWidth, h = windowFrame.offsetHeight;
    if (!w || (w === before.w && h === before.h)) return;
    windowFrame.animate([{ width: before.w + 'px', height: before.h + 'px' }, { width: w + 'px', height: h + 'px' }], { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
  function setPreview(p, opts) {
    S.preview = p;
    persist();
    if (!S.tree) { updateSizeBar(); return; }
    const before = windowFrame && windowFrame.isConnected ? { w: windowFrame.offsetWidth, h: windowFrame.offsetHeight } : null;
    renderSurface();
    animateFrameFrom(before);
    // a size larger than the view is zoomed out to fit, unless the user is sizing it by hand
    if (!(opts && opts.keepZoom) && windowFrame && canvasWrap && canvasWrap.clientWidth && (windowFrame.offsetWidth * S.zoom > canvasWrap.clientWidth - 40 || windowFrame.offsetHeight * S.zoom > canvasWrap.clientHeight - 40)) fitZoom();
    // editing for one size ends when the preview leaves that size
    if (S.sizeEdit && S.sizeEdit !== activeRange()) S.sizeEdit = null;
    updateSizeBar();
    refreshProps();
    refreshTree();
  }
  /** Marks the chosen size and shows the width the canvas draws at. */
  function updateSizeBar() {
    const bar = $('#sizebar');
    if (!bar) return;
    bar.hidden = !!S.template;
    const kind = S.preview ? S.preview.kind : 'file';
    bar.querySelectorAll('.sb-btn[data-size]').forEach((b) => { const on = b.dataset.size === kind; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    const inp = $('#size-w');
    const size = S.tree ? designSize(S.tree) : null;
    if (inp && document.activeElement !== inp) inp.value = size ? String(Math.round(size[0])) : '';
    if (inp) inp.classList.toggle('on', kind === 'custom');
    showSizeReadout(null);
    const eb = $('#size-edit');
    const range = activeRange();
    const editing = sizeEditing();
    if (eb) {
      eb.hidden = !range || !!S.template;
      if (range) {
        const r = SIZE_RANGES[range];
        eb.textContent = 'Edit for ' + r.label + ' only';
        eb.classList.toggle('on', !!editing);
        eb.setAttribute('aria-pressed', String(!!editing));
        eb.title = editing ? 'Edits apply under ' + (r.max + 1) + ' px only. Click to edit every size again.' : 'Edits apply to every size. Click to make them apply under ' + (r.max + 1) + ' px only.';
      }
    }
    document.body.classList.toggle('size-editing', !!editing);
  }
  /** While a grip is dragged: the live size; otherwise the size drawn, and that it is a preview. */
  function showSizeReadout(w, h) {
    const r = $('#size-readout');
    if (!r) return;
    if (w !== null && w !== undefined) {
      r.textContent = Math.round(w) + ' x ' + Math.round(h);
      r.classList.add('live');
      const inp = $('#size-w');
      if (inp) inp.value = String(Math.round(w));
      return;
    }
    r.classList.remove('live');
    const size = S.tree && !S.template ? designSize(S.tree) : null;
    r.textContent = size ? Math.round(size[0]) + ' x ' + Math.round(size[1]) + (S.preview ? ' (preview only)' : '') : '';
  }

  // ------------------------------------------------------------------ size rules
  /**
   * The ranges the host writes container queries for. Tablet values apply under 1000 px and Phone values under 600,
   * Phone's written later so it wins; Desktop is the base. Edits go to a range only once the user turns on
   * "Edit for Phone only" (or Tablet): previewing a size never changes where edits go by itself.
   */
  const SIZE_RANGES = { phone: { label: 'Phone', max: 599 }, tablet: { label: 'Tablet', max: 999 } };
  S.sizeEdit = null;
  /** The width the canvas draws the page at; null in the template editor. */
  function canvasWidth() { return S.tree && !S.template ? designSize(S.tree)[0] : null; }
  /** The narrowest range the canvas width falls in, or null at Desktop widths. */
  function activeRange() {
    const w = canvasWidth();
    if (w === null || !S.sizeRules) return null;
    if (w <= SIZE_RANGES.phone.max) return 'phone';
    if (w <= SIZE_RANGES.tablet.max) return 'tablet';
    return null;
  }
  /** The range edits go to: only while the user has it turned on and the canvas is still in that range. */
  function sizeEditing() { return S.sizeEdit && S.sizeEdit === activeRange() ? S.sizeEdit : null; }
  /** Properties a style can set; names, classes and x: values are the same at every size. */
  function isStylable(prop) { return !/^(Name|Classes|Styles|Resources)$/.test(prop) && !prop.includes(':'); }
  /** Plain .NET properties in Avalonia 12.2.1: no Setter can set them (the host's NOT_STYLED). */
  const NO_SETTER = { Grid: ['RowDefinitions', 'ColumnDefinitions'], DatePicker: ['Header'], TimePicker: ['Header'] };
  function styleCannotSet(prop, local) { return !!(NO_SETTER[local] && NO_SETTER[local].includes(prop)); }
  function sizeKey(n) { const a = n.rawAttrs || n.attrs; const nm = a['x:Name'] || a.Name; return nm ? n.local + '#' + nm : null; }
  /**
   * Gives each control the values it has at the canvas width: its own attributes, then its base Style, then each
   * container query that holds at that width, in file order as Avalonia applies them. n.sizeOwn holds the values the
   * active range sets itself, for the dots in the panel and tree.
   */
  function applySizeView() {
    if (!S.tree || S.template) return;
    const w = canvasWidth();
    if (S.sizeViewTree === S.tree && S.sizeViewWidth === w) return;
    S.sizeViewTree = S.tree;
    S.sizeViewWidth = w;
    const rules = S.sizeRules || { base: {}, queries: [] };
    const range = activeRange();
    walk(S.tree, (n) => {
      if (!n.rawAttrs) n.rawAttrs = n.attrs;
      const key = n === S.tree ? null : sizeKey(n);
      const a = Object.assign({}, n.rawAttrs);
      n.sizeOwn = {};
      if (key) {
        Object.assign(a, rules.base[key] || {});
        for (const q of rules.queries) {
          const props = q.props[key];
          if (!props) continue;
          if ((q.max === undefined || w <= q.max) && (q.min === undefined || w >= q.min)) Object.assign(a, props);
          if (q.range && q.range === range) Object.assign(n.sizeOwn, props);
        }
      }
      n.attrs = a;
    });
  }
  /** Turns editing for the current size range on or off. */
  function setSizeEdit(on) {
    S.sizeEdit = on ? activeRange() : null;
    S.propsSig = null;
    updateSizeBar();
    refreshProps();
    refreshTree();
  }
  /** Sends the changes the active range sets back to the values of the wider sizes. */
  function resetSizeValues(nodes, range) {
    const paths = [], changes = {};
    for (const n of nodes) {
      const own = Object.keys(n.sizeOwn || {});
      if (!own.length) continue;
      paths.push(n.path);
      for (const k of own) changes[k] = null;
    }
    if (paths.length) bridge.send({ type: 'setSizeProps', paths, range, changes });
  }
  /**
   * While editing for one size: property changes go to that size's rule. The page itself is measured, so its own
   * values, and names and classes, still apply to every size; those are sent with the message and applied first.
   */
  function routeSizeOps(ops, range) {
    const rest = [];
    for (const op of ops) {
      if (op.type !== 'setProps') { rest.push(op); continue; }
      const sized = {}, plain = {};
      for (const [k, v] of Object.entries(op.changes)) (isStylable(k) ? sized : plain)[k] = v;
      const paths = op.paths.filter((p) => p !== S.tree.path);
      // a value no style can set is refused for one size rather than changed for every size
      const blocked = Object.keys(sized).find((k) => sized[k] !== null && paths.some((p) => { const e = pathIndex.get(p); return e && styleCannotSet(k, e.node.local); }));
      if (blocked) {
        const local = paths.map((p) => pathIndex.get(p)).find((e) => e && styleCannotSet(blocked, e.node.local)).node.local;
        toast(/Definitions$/.test(blocked)
          ? 'Grid ' + blocked + ' cannot differ by size: Avalonia styles cannot set it. Use Auto ' + (blocked === 'RowDefinitions' ? 'rows' : 'columns') + ' and show or hide the controls in them per size instead.'
          : local + ' ' + blocked + ' cannot differ by size: Avalonia styles cannot set it.');
        continue;
      }
      const hasSized = Object.keys(sized).length > 0;
      if (hasSized && paths.length < op.paths.length) {
        rest.push({ type: 'setProps', paths: [S.tree.path], changes: sized });
        toast('The page itself is the same at every size, so its change applies to all sizes.');
      }
      if (Object.keys(plain).length) rest.push({ type: 'setProps', paths: op.paths, changes: plain });
      if (hasSized && paths.length) rest.push({ type: '_size', paths, changes: sized });
    }
    const size = rest.filter((o) => o.type === '_size');
    const plainOps = rest.filter((o) => o.type !== '_size');
    if (!size.length) return plainOps;
    // one message, so the every size edits are made before the size rule and nothing races
    for (const s of size) bridge.send({ type: 'setSizeProps', paths: s.paths, range, changes: s.changes, ops: plainOps.splice(0) });
    return [];
  }
  /** The note above the properties, the dots on values the active range sets, and Reset for that range. */
  function markSizeProps(nodes) {
    const host = $('#props-body');
    if (!host || !host.parentNode) return;
    let bar = $('#size-badge');
    if (!bar) {
      bar = el('div', '');
      bar.id = 'size-badge';
      host.parentNode.insertBefore(bar, host);
    }
    bar.textContent = '';
    const range = activeRange();
    const editing = sizeEditing();
    const own = new Set();
    const broken = new Set();
    for (const n of nodes) for (const k of Object.keys(n.sizeOwn || {})) { own.add(k); if (styleCannotSet(k, n.local)) broken.add(k); }
    host.querySelectorAll('.pg-row[data-prop]').forEach((row) => {
      const on = !!range && own.has(row.dataset.prop);
      row.classList.toggle('size-own', on);
      row.classList.toggle('size-bad', on && broken.has(row.dataset.prop));
      const lab = row.querySelector('.pg-label');
      if (lab) lab.title = on ? row.dataset.prop + ': different at ' + SIZE_RANGES[range].label : row.dataset.prop;
    });
    bar.hidden = !range || !nodes.length || S.tab !== 'props';
    bar.classList.toggle('on', !!editing);
    if (bar.hidden) return;
    const label = SIZE_RANGES[range].label;
    const under = SIZE_RANGES[range].max + 1;
    const head = el('div', 'sz-head');
    head.appendChild(el('span', 'sz-title', editing ? 'Editing for ' + label + ' only' : 'Previewing at ' + label));
    const toggle = el('button', 'pg-btn sz-toggle', editing ? 'Done' : 'Edit for ' + label + ' only');
    toggle.title = editing ? 'Edits apply to every size again' : 'Make the next edits apply under ' + under + ' px only';
    toggle.addEventListener('click', () => setSizeEdit(!editing));
    head.appendChild(toggle);
    bar.appendChild(head);
    let note;
    if (editing && nodes.some((n) => n === S.tree)) note = 'The page itself is what is measured, so its values are the same at every size.';
    else if (editing) note = 'Changes apply under ' + under + ' px' + (range === 'tablet' ? ', Phone too unless Phone sets its own value' : '') + '. Wider sizes keep their values.';
    else note = 'Changes apply to every size.' + (own.size ? ' ' + label + ' has its own value for the properties marked with a dot.' : '');
    bar.appendChild(el('div', 'sz-note', note));
    if (broken.size) bar.appendChild(el('div', 'sz-note sz-bad', [...broken].join(' and ') + ' cannot be set by a style, so this rule stops the app from building. Reset for ' + label + ' removes it and puts the value back on the control.'));
    if (own.size) {
      const reset = el('button', 'pg-btn sz-reset', 'Reset for ' + label);
      reset.title = 'Remove the values ' + label + ' sets, so it shows the values of the wider sizes';
      reset.addEventListener('click', () => resetSizeValues(nodes, range));
      bar.appendChild(reset);
    }
  }

  function fitZoom() {
    if (!windowFrame || !canvasWrap) return;
    const fw = windowFrame.offsetWidth || parseFloat(windowFrame.style.width) || 0;
    const fh = windowFrame.offsetHeight || parseFloat(windowFrame.style.height) || 0;
    if (!fw || !fh) return;
    const home = S.framePos || FRAME_HOME;
    let z = S.zoom;
    // the frame is kept below a strip that grows with the zoom, so settle it in two passes
    for (let i = 0; i < 2; i++) {
      const x = Math.max(0, home.x);
      const y = Math.max(Math.ceil(24 * z), home.y);
      z = Math.min((canvasWrap.clientWidth - x - 40) / fw, (canvasWrap.clientHeight - y - 40) / fh);
    }
    if (!(z > 0.05)) return;
    S.zoom = Math.max(ZOOM_MIN, Math.min(3, Math.floor(z * 100) / 100));
    persist();
    applyZoom();
    canvasWrap.scrollLeft = 0;
    canvasWrap.scrollTop = 0;
    updateOverlay();
  }

  /** The frame position actually used: the saved one, kept clear of the canvas edge so the move tab stays reachable. */
  function framePlace() {
    const p = S.framePos || FRAME_HOME;
    return { x: Math.max(0, Math.round(p.x)), y: Math.max(Math.ceil(24 * S.zoom), Math.round(p.y)) };
  }

  function elFor(path) {
    return surfaceInner.querySelector(`[data-path="${cssEscape(path)}"]:not(.win):not(.tabhead)`) || surfaceInner.querySelector(`[data-path="${cssEscape(path)}"]`);
  }
  const cssEscape = (s) => String(s).replace(/"/g, '\\"');

  // rect relative to surfaceInner in unscaled px
  function relRect(e) {
    const r = e.getBoundingClientRect();
    const o = surfaceInner.getBoundingClientRect();
    const z = S.zoom || 1;
    return { x: (r.left - o.left) / z, y: (r.top - o.top) / z, w: r.width / z, h: r.height / z };
  }

  // ------------------------------------------------------------------ overlay (selection + handles)
  function updateOverlay() {
    if (!overlay) return;
    overlay.textContent = '';
    for (const p of S.selection) {
      const n = findByPath(S.tree, p);
      const target = n ? elFor(p) : null;
      if (!target) continue;
      const r = relRect(target);
      const primary = p === S.selection[S.selection.length - 1];
      if (primary && p !== '' && S.tree.path !== p) drawSpacing(n, r);
      const box = el('div', 'sel-box' + (primary ? ' primary' : ''));
      box.style.left = r.x + 'px';
      box.style.top = r.y + 'px';
      box.style.width = r.w + 'px';
      box.style.height = r.h + 'px';
      overlay.appendChild(box);
      if (primary && p !== '' && !(S.tree.path === p)) {
        ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].forEach((d) => {
          const hnd = el('div', 'handle h-' + d);
          hnd.dataset.handle = d;
          const sz = 7 / S.zoom;
          hnd.style.width = hnd.style.height = sz + 'px';
          const cx = d.includes('w') ? 0 : d.includes('e') ? r.w : r.w / 2;
          const cy = d.includes('n') ? 0 : d.includes('s') ? r.h : r.h / 2;
          hnd.style.left = cx - sz / 2 + 'px';
          hnd.style.top = cy - sz / 2 + 'px';
          box.appendChild(hnd);
        });
      }
    }
    drawHover();
    updateStatus();
  }

  /**
   * The margin (outside the control) and the padding (inside it) of the selected control, shaded like the box
   * model of a browser's developer tools: margin orange, padding green, with the size of each side.
   */
  function drawSpacing(n, r) {
    if (!S.showSpacing) return;
    const side = (v) => v.map((x) => Math.max(0, x));
    const m = side(parseThickness(n.attrs.Margin));
    const pad = side(parseThickness(n.attrs.Padding));
    const bt = side(parseThickness(n.attrs.BorderThickness !== undefined ? n.attrs.BorderThickness : n.attrs.BorderBrush !== undefined ? '1' : '0'));
    if (!m.some(Boolean) && !pad.some(Boolean)) return;
    const z = S.zoom || 1;
    const group = el('div', 'spacing');
    // a ring is a box whose border is the spacing: left, top, right, bottom
    const ring = (cls, x, y, w, h, t) => {
      const b = el('div', 'sp-ring ' + cls);
      b.style.left = x + 'px';
      b.style.top = y + 'px';
      b.style.width = Math.max(0, w) + 'px';
      b.style.height = Math.max(0, h) + 'px';
      b.style.borderWidth = `${t[1]}px ${t[2]}px ${t[3]}px ${t[0]}px`;
      group.appendChild(b);
    };
    const label = (cls, text, cx, cy) => {
      const l = el('div', 'sp-label ' + cls, text);
      l.style.left = cx + 'px';
      l.style.top = cy + 'px';
      l.style.transform = `translate(-50%, -50%) scale(${1 / z})`;
      group.appendChild(l);
    };
    // the number is shown on a side when the band is thick enough to hold it on screen
    const labels = (cls, v, x, y, w, h) => {
      if (v[1] * z >= 12) label(cls, fmt(v[1]), x + w / 2, y + v[1] / 2);
      if (v[3] * z >= 12) label(cls, fmt(v[3]), x + w / 2, y + h - v[3] / 2);
      if (v[0] * z >= 12) label(cls, fmt(v[0]), x + v[0] / 2, y + h / 2);
      if (v[2] * z >= 12) label(cls, fmt(v[2]), x + w - v[2] / 2, y + h / 2);
    };
    if (m.some(Boolean)) {
      const x = r.x - m[0], y = r.y - m[1], w = r.w + m[0] + m[2], h = r.h + m[1] + m[3];
      ring('sp-margin', x, y, w, h, m);
      labels('sp-margin', m, x, y, w, h);
    }
    if (pad.some(Boolean)) {
      const x = r.x + bt[0], y = r.y + bt[1], w = r.w - bt[0] - bt[2], h = r.h - bt[1] - bt[3];
      ring('sp-padding', x, y, w, h, pad);
      labels('sp-padding', pad, x, y, w, h);
    }
    overlay.appendChild(group);
  }

  /** The control under the pointer, as a path, or null. */
  function setHover(path) {
    const next = path === undefined || path === null ? null : path;
    if (next === S.hover) return;
    S.hover = next;
    drawHover();
  }
  function drawHover() {
    if (!overlay) return;
    overlay.querySelectorAll('.hover-box').forEach((b) => b.remove());
    const p = S.hover;
    if (p === null || p === undefined || S.selection.includes(p)) return;
    const n = findByPath(S.tree, p);
    const target = n ? elFor(p) : null;
    if (!n || !target) return;
    const r = relRect(target);
    const box = el('div', 'hover-box');
    box.style.left = r.x + 'px';
    box.style.top = r.y + 'px';
    box.style.width = r.w + 'px';
    box.style.height = r.h + 'px';
    const label = el('div', 'hover-label', (n.attrs.Name ? n.attrs.Name + ' : ' : '') + n.local + '   ' + Math.round(r.w) + ' x ' + Math.round(r.h));
    // the label keeps its size at any zoom, above the box, or inside it when the box is at the top edge
    const z = S.zoom || 1;
    label.style.transform = `scale(${1 / z})`;
    if (r.y * z < 22) { label.style.top = '2px'; label.style.transformOrigin = 'left top'; } else { label.style.bottom = '100%'; label.style.transformOrigin = 'left bottom'; }
    box.appendChild(label);
    overlay.appendChild(box);
  }
  /** Space held: the left button pans the canvas. */
  function setSpace(on) {
    if (!!S.spaceDown === on) return;
    S.spaceDown = on;
    if (canvasWrap) canvasWrap.classList.toggle('space-pan', on);
    if (on) setHover(null);
  }

  function showMarker(rect, cls) {
    clearMarkers();
    const m = el('div', 'marker ' + (cls || ''));
    m.style.left = rect.x + 'px';
    m.style.top = rect.y + 'px';
    m.style.width = rect.w + 'px';
    m.style.height = rect.h + 'px';
    overlay.appendChild(m);
  }
  function clearMarkers() {
    overlay.querySelectorAll('.marker').forEach((m) => m.remove());
  }

  // ------------------------------------------------------------------ selection
  /** Whether the designer draws this DrawerPage's drawer open: the file, Locked, or opened with the menu button. */
  function drawerShown(n) {
    const behavior = n.attrs.DrawerBehavior || 'Auto';
    if (behavior === 'Disabled') return false;
    if (behavior === 'Locked' || S.drawerPeek.has(n.path)) return true;
    return /^true$/i.test(n.attrs.IsOpen || '') && !S.drawerShut.has(n.path);
  }
  /** A control inside a closed drawer is not on the canvas: selecting it (from the tree, a crumb) opens that drawer. */
  function openDrawersFor(paths) {
    let opened = false;
    for (const p of paths) {
      for (let c = findByPath(S.tree, p), par = c ? parentOf(c.path) : null; c && par; c = par, par = parentOf(c.path)) {
        if (par.local !== 'DrawerPage' || !(par.paneChildren || []).includes(c) || drawerShown(par)) continue;
        S.drawerShut.delete(par.path);
        if (!drawerShown(par)) S.drawerPeek.add(par.path);
        opened = true;
      }
    }
    return opened;
  }
  function setSelection(paths, opts) {
    S.selection = paths.filter((p) => pathIndex.has(p));
    if (openDrawersFor(S.selection)) renderSurface();
    updateOverlay();
    refreshProps();
    refreshOutline();
    if (!(opts && opts.silent)) bridge.send({ type: 'selection', paths: S.selection });
  }
  function selectedNodes() {
    return S.selection.map((p) => findByPath(S.tree, p)).filter(Boolean);
  }
  function primary() {
    return S.selection.length ? findByPath(S.tree, S.selection[S.selection.length - 1]) : null;
  }

  function nearestCtl(target) {
    let t = target;
    while (t && t !== surfaceInner) {
      if (t.dataset && t.dataset.path !== undefined && !t.classList.contains('win')) return t;
      t = t.parentElement;
    }
    return null;
  }

  // ------------------------------------------------------------------ ops
  function sendOps(ops, extra) {
    if (S.comp && !S.template) {
      ops = routeCompOps(ops);
      if (!ops.length) return;
    }
    const range = sizeEditing();
    if (range && S.tree) {
      ops = routeSizeOps(ops, range);
      if (!ops.length) return;
    }
    bridge.send(Object.assign({ type: 'ops', ops }, extra || {}));
  }
  function setProps(paths, changes, extra) {
    sendOps([{ type: 'setProps', paths, changes }], extra);
  }
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove('show'), 3500);
  }

  // ------------------------------------------------------------------ geometry for drops and drags
  const POSITIONAL = ['Canvas.Left', 'Canvas.Top', 'Grid.Row', 'Grid.Column', 'Grid.RowSpan', 'Grid.ColumnSpan', 'DockPanel.Dock'];

  function staleAttrsFor(node, newKind, keep) {
    const out = {};
    const keepSet = new Set(keep || []);
    const wanted = { canvas: ['Canvas.Left', 'Canvas.Top'], grid: ['Grid.Row', 'Grid.Column', 'Grid.RowSpan', 'Grid.ColumnSpan'], dock: ['DockPanel.Dock'] }[newKind] || [];
    for (const k of POSITIONAL) {
      if (node && node.attrs[k] !== undefined && !wanted.includes(k) && !keepSet.has(k)) out[k] = null;
    }
    return out;
  }

  /** Find the drop target container under the pointer. */
  function dropTargetAt(x, y, exclude) {
    const stack = document.elementsFromPoint ? document.elementsFromPoint(x, y) : [];
    for (const t of stack) {
      if (!surfaceInner.contains(t)) continue;
      const c = t.closest ? t.closest('[data-path]') : null;
      if (!c || c.classList.contains('tabhead')) continue;
      if (exclude && exclude.some((ex) => ex.contains(c))) continue;
      if (c.classList.contains('win')) {
        const rootClient = surfaceInner.querySelector('.client');
        if (rootClient) return resolveContainer(rootClient);
        continue;
      }
      const r = resolveContainer(c, t);
      if (r) return r;
    }
    return null;
  }

  /** Single-child containers that are really layout containers (buttons and friends are not). */
  const LAYOUT_SINGLE = new Set(['DataTemplate', 'ContentControl', 'Border', 'ScrollViewer', 'Viewbox', 'Expander', 'TabItem', 'Window', 'UserControl', 'Page', 'ContentPage', 'NavigationPage']);

  /** From an element, walk up until something that can take dropped children. */
  function resolveContainer(c, hit) {
    let cur = c;
    // the slot is read at the pointer: an empty drawer has no control of its own, so c is the DrawerPage itself
    let slotEl = hit && hit.closest ? hit.closest('[data-slot]') : null;
    if (!slotEl || !c.contains(slotEl)) slotEl = c && c.closest ? c.closest('[data-slot]') : null;
    const slot = slotEl ? slotEl.dataset.slot : null;
    while (cur && cur !== surfaceInner) {
      if (cur.dataset && cur.dataset.path !== undefined && !cur.classList.contains('win')) {
        const n = findByPath(S.tree, cur.dataset.path);
        if (n) {
          const kind = cur.dataset.root ? rootKind(n) : kindOf(n);
          if (PANE_HOSTS.has(n.local)) {
            const r = settleSplit(n, cur, slot || 'content');
            if (r) return r;
          }
          const r = settleContainer(n, cur, kind, cur.dataset.root ? 'Window' : n.local);
          if (r) return r;
        }
      }
      cur = cur.parentElement;
    }
    return null;
  }

  function settleSplit(n, e, slot) {
    if (slot === 'pane') {
      const kids = n.paneChildren || [];
      if (kids.length >= 1) {
        const only = kids[0];
        const oe = elFor(only.path);
        if (oe) return settleContainer(only, oe, kindOf(only), only.local);
      }
      const paneEl = e.querySelector(':scope > [data-slot="pane"]') || e.querySelector('[data-slot="pane"]') || e;
      return { el: paneEl, node: n, kind: 'single', slot: 'pane' };
    }
    if (n.children.length >= 1) {
      const only = n.children[0];
      const oe = elFor(only.path);
      if (oe) return settleContainer(only, oe, kindOf(only), only.local);
    }
    const contentEl = e.querySelector(':scope > [data-slot="content"]') || e.querySelector('[data-slot="content"]') || e;
    return { el: contentEl, node: n, kind: 'single', slot: 'content' };
  }

  function settleContainer(n, e, kind, local) {
    if (kind === 'none') return null;
    if (kind === 'tab') {
      const child = n.children[selectedPageIndex(n)];
      const ce = child ? elFor(child.path) : null;
      return child && ce ? settleContainer(child, ce, 'single', child.local) : null;
    }
    if (kind === 'single') {
      if (!LAYOUT_SINGLE.has(local) && !e.dataset.root) return null;
      // a NavigationPage inside another page takes a page, not a control
      if (local === 'NavigationPage' && !e.dataset.root && !n.children.length) return null;
      if (n.children.length >= 1) {
        const only = n.children[0];
        const oe = elFor(only.path);
        if (!oe) return null;
        return settleContainer(only, oe, kindOf(only), only.local);
      }
    }
    return { el: e, node: n, kind };
  }

  /** Node-level twin of settleContainer: which node would actually receive a new child when aimed at n. */
  function settleNode(n, kind, local, isRoot) {
    if (kind === 'none') return null;
    // SplitView and DrawerPage: their content, as the drawer or pane is only reached by dropping on it
    if (kind === 'split') {
      const only = n.children[0];
      return only ? settleNode(only, kindOf(only), only.local, false) : { node: n, kind: 'single' };
    }
    if (kind === 'tab') {
      const child = n.children[selectedPageIndex(n)];
      return child ? settleNode(child, 'single', child.local, false) : null;
    }
    if (kind === 'single') {
      if (!LAYOUT_SINGLE.has(local) && !isRoot) return null;
      if (local === 'NavigationPage' && !isRoot && !n.children.length) return null;
      if (n.children.length >= 1) {
        const only = n.children[0];
        return settleNode(only, kindOf(only), only.local, false);
      }
    }
    return { node: n, kind };
  }
  function settleFor(n) {
    const isRoot = n === S.tree;
    return settleNode(n, isRoot ? rootKind(n) : kindOf(n), n.local, isRoot);
  }

  function gridCellAt(gridEl, x, y) {
    const rect = gridEl.getBoundingClientRect();
    const cs = getComputedStyle(gridEl);
    const colsPx = (cs.gridTemplateColumns || '').split(' ').map(parseFloat).filter((v) => !isNaN(v));
    const rowsPx = (cs.gridTemplateRows || '').split(' ').map(parseFloat).filter((v) => !isNaN(v));
    const z = S.zoom || 1;
    let px = (x - rect.left) / z, py = (y - rect.top) / z;
    const pick = (arr, pos) => {
      if (!arr.length) return { idx: 0, start: 0 };
      let acc = 0;
      for (let i = 0; i < arr.length; i++) {
        if (pos < acc + arr[i] || i === arr.length - 1) return { idx: i, start: acc };
        acc += arr[i];
      }
      return { idx: 0, start: 0 };
    };
    const c = pick(colsPx, px), r = pick(rowsPx, py);
    return { row: r.idx, col: c.idx, left: px - c.start, top: py - r.start };
  }

  /** Rectangle (surface coordinates) of the grid cell under the pointer, so only that cell is highlighted. */
  function gridCellRect(gridEl, x, y) {
    const whole = relRect(gridEl);
    const cs = getComputedStyle(gridEl);
    const colsPx = (cs.gridTemplateColumns || '').split(' ').map(parseFloat).filter((v) => !isNaN(v));
    const rowsPx = (cs.gridTemplateRows || '').split(' ').map(parseFloat).filter((v) => !isNaN(v));
    if (!colsPx.length || !rowsPx.length) return whole;
    const cell = gridCellAt(gridEl, x, y);
    const sum = (arr, n) => arr.slice(0, n).reduce((a, b) => a + b, 0);
    return { x: whole.x + sum(colsPx, cell.col), y: whole.y + sum(rowsPx, cell.row), w: colsPx[cell.col], h: rowsPx[cell.row] };
  }

  /** Highlight for a drop target: the single cell for a Grid, the whole control otherwise. */
  function showTargetMarker(target, x, y) {
    showMarker(target.kind === 'grid' ? gridCellRect(target.el, x, y) : relRect(target.el), 'target');
  }

  /** Compute insertion index in a flow container from pointer position. */
  function flowIndexAt(container, node, x, y, excludePath) {
    const horiz = container.dataset.orient === 'h' || (container.classList.contains('lay-wrap') && container.dataset.orient !== 'v');
    let idx = 0;
    for (let i = 0; i < node.children.length; i++) {
      const c = node.children[i];
      const ce = elFor(c.path);
      if (!ce) continue;
      const r = ce.getBoundingClientRect();
      const mid = horiz ? r.left + r.width / 2 : r.top + r.height / 2;
      const pos = horiz ? x : y;
      if (pos > mid) idx = i + 1;
    }
    return idx;
  }

  function markerForIndex(containerEl, node, idx, horiz) {
    const kids = node.children;
    const cr = relRect(containerEl);
    let rect;
    if (kids.length === 0) rect = { x: cr.x + 2, y: cr.y + 2, w: horiz ? 3 : Math.max(cr.w - 4, 4), h: horiz ? Math.max(cr.h - 4, 4) : 3 };
    else if (idx >= kids.length) {
      const lr = relRect(elFor(kids[kids.length - 1].path));
      rect = horiz ? { x: lr.x + lr.w, y: lr.y, w: 3, h: lr.h } : { x: lr.x, y: lr.y + lr.h, w: lr.w, h: 3 };
    } else {
      const fr = relRect(elFor(kids[idx].path));
      rect = horiz ? { x: fr.x - 3, y: fr.y, w: 3, h: fr.h } : { x: fr.x, y: fr.y - 3, w: fr.w, h: 3 };
    }
    showMarker(rect, 'insert');
  }

  // ------------------------------------------------------------------ placement attrs for a control dropped/moved into a container
  /** Containers and list controls that stretch to fill the Grid cell they are dropped in, like in Avalonia. */
  const FILLS_CELL = new Set(['Grid', 'StackPanel', 'WrapPanel', 'DockPanel', 'Canvas', 'UniformGrid', 'RelativePanel', 'ContentControl', 'Border', 'ScrollViewer', 'Viewbox', 'Expander', 'TabControl', 'SplitView', 'TabbedPage', 'CarouselPage', 'DrawerPage', 'NavigationPage', 'ListBox', 'TreeView', 'ItemsControl', 'DataGrid']);

  /**
   * Some controls are not Stretch by default in the Fluent theme (Button, CheckBox, ComboBox and others are Left).
   * In a Grid cell they get an explicit Stretch so they fill the cell like everything else.
   */
  function stretchAttrs(tag, kind) {
    const info = typeInfo(tag);
    return kind === 'grid' && info && info.hAlign ? { HorizontalAlignment: 'Stretch' } : {};
  }

  function placement(target, pointer, size, fill) {
    // returns { attrs, index }
    const { el: cel, node, kind } = target;
    const attrs = {};
    let index;
    if (kind === 'canvas') {
      const r = cel.getBoundingClientRect();
      const z = S.zoom || 1;
      attrs['Canvas.Left'] = fmt(Math.max(0, snap((pointer.x - r.left) / z, pointer.ev)));
      attrs['Canvas.Top'] = fmt(Math.max(0, snap((pointer.y - r.top) / z, pointer.ev)));
    } else if (kind === 'grid') {
      const cell = gridCellAt(cel, pointer.x, pointer.y);
      if (cell.row > 0) attrs['Grid.Row'] = String(cell.row);
      if (cell.col > 0) attrs['Grid.Column'] = String(cell.col);
      // anything placed in a cell stretches to fill it: only the cell is set, never alignment or margin
      index = undefined;
    } else if (kind === 'stack' || kind === 'wrap' || kind === 'dock' || kind === 'uniform' || kind === 'items' || kind === 'relative') {
      index = flowIndexAt(cel, node, pointer.x, pointer.y, pointer.excludePath);
    }
    return { attrs, index };
  }

  // ------------------------------------------------------------------ item template editor
  // Properties that Avalonia binds two way by default. A one way mode is needed when the source cannot be written.
  const TWO_WAY = new Set(['TextBox.Text', 'CheckBox.IsChecked', 'ToggleSwitch.IsChecked', 'ToggleButton.IsChecked', 'RadioButton.IsChecked', 'NumericUpDown.Value', 'Slider.Value', 'ComboBox.SelectedItem', 'ListBox.SelectedItem']);
  // Which property of a freshly dropped control is bound automatically, and the member kind it takes.
  const AUTO_BIND = {
    TextBlock: ['Text', 'string'], Label: ['Content', 'string'], Button: ['Content', 'string'], TextBox: ['Text', 'string'], SelectableTextBlock: ['Text', 'string'],
    CheckBox: ['IsChecked', 'bool'], ToggleSwitch: ['IsChecked', 'bool'], ToggleButton: ['IsChecked', 'bool'], RadioButton: ['IsChecked', 'bool'],
    NumericUpDown: ['Value', 'number'], Slider: ['Value', 'number'], ProgressBar: ['Value', 'number'],
    ListBox: ['ItemsSource', 'collection'], ItemsControl: ['ItemsSource', 'collection'], ComboBox: ['ItemsSource', 'collection'],
  };

  function memberByName(name) {
    return S.bindables ? S.bindables.members.find((m) => m.name === name) || null : null;
  }

  /** {Binding Name} with the right mode: one way when the member cannot be written back. */
  function bindingText(name, tag, prop, extra) {
    const m = memberByName(name);
    const parts = [name];
    if (m && m.canWrite === false && TWO_WAY.has(tag + '.' + prop)) parts.push('Mode=OneWay');
    if (extra) parts.push(extra);
    return '{Binding ' + parts.join(', ') + '}';
  }

  /** Names already bound somewhere in the tree, so new controls pick a field that is still unused. */
  function usedBindingPaths() {
    const used = new Set();
    if (!S.tree) return used;
    walk(S.tree, (n) => {
      for (const v of Object.values(n.attrs)) {
        const b = parseBinding(v);
        if (b && b.path) used.add(b.path.split('.')[0]);
      }
    });
    return used;
  }

  /** The control and attributes that show one field of the item, bound correctly. */
  function fieldSpec(m) {
    const optionalText = m.kind === 'string' && m.nullable;
    switch (m.kind) {
      case 'bool':
        return { tag: 'CheckBox', attrs: { IsChecked: bindingText(m.name, 'CheckBox', 'IsChecked'), Content: null, VerticalAlignment: 'Center' } };
      case 'collection':
        return { tag: 'ItemsControl', attrs: { ItemsSource: '{Binding ' + m.name + '}' } };
      case 'string': {
        const attrs = { Text: '{Binding ' + m.name + '}' };
        // an optional string is hidden when it is null or empty
        if (optionalText) attrs.IsVisible = '{Binding ' + m.name + ', Converter={x:Static StringConverters.IsNotNullOrEmpty}}';
        return { tag: 'TextBlock', attrs };
      }
      default:
        return { tag: 'TextBlock', attrs: { Text: '{Binding ' + m.name + '}' } };
    }
  }

  /** In the template editor a dropped control gets bound to the next unused field of its kind. */
  function autoBindFor(tag) {
    if (!S.template || !S.bindables) return null;
    const chk = $('#chk-autobind');
    if (chk && !chk.checked) return null;
    const a = AUTO_BIND[tag];
    if (!a) return null;
    const used = usedBindingPaths();
    const m = S.bindables.members.find((x) => x.kind === a[1] && !used.has(x.name));
    if (!m) return null;
    return { attrs: { [a[0]]: bindingText(m.name, tag, a[0]) }, bind: m.name };
  }

  // controls whose Command can be bound to a method
  const COMMAND_TAGS = new Set(['Button', 'RepeatButton', 'ToggleButton', 'SplitButton', 'HyperlinkButton', 'MenuItem', 'RadioButton', 'CheckBox', 'ToggleSplitButton']);

  /** A scope header in the Data panel: ITEM TodoTask, or PAGE TodoList. */
  function scopeHead(tag, name, note) {
    const h = el('div', 'scope-head scope-' + tag.toLowerCase());
    h.appendChild(el('span', 'scope-badge', tag));
    h.appendChild(el('span', 'scope-name', name));
    if (note) h.appendChild(el('span', 'scope-note', note));
    return h;
  }

  /**
   * Binds a method to a Command: the selected button's Command when it has one, otherwise a new Button. A method that
   * takes a parameter gets CommandParameter="{Binding}", which inside an item template is the item itself.
   */
  function bindMethod(path, method) {
    const cmd = '{Binding ' + path + '}';
    const param = method.paramType ? '{Binding}' : null;
    const sel = primary();
    if (sel && COMMAND_TAGS.has(sel.local)) {
      setProps([sel.path], { Command: cmd, CommandParameter: param });
      toast(sel.local + ' now runs ' + method.name + (method.paramType ? ' with this ' + (S.bindables ? S.bindables.className : 'item') : '') + '.');
      return;
    }
    const tgt = containerForAdd();
    if (!tgt) { toast('Select a panel inside the item first.'); return; }
    const attrs = Object.assign({ Content: method.name.replace(/([a-z])([A-Z])/g, '$1 $2'), Command: cmd }, param ? { CommandParameter: param } : {}, stretchAttrs('Button', tgt.kind));
    sendOps([{ type: 'insert', parent: tgt.node.path, tag: 'Button', attrs }]);
  }

  /** Binds a member of the page (reached through path) to the selected control, or adds a control bound to it. */
  function bindOuterMember(path, m) {
    const sel = primary();
    const auto = sel ? AUTO_BIND[sel.local] : null;
    if (sel && auto && auto[1] === m.kind) {
      setProps([sel.path], { [auto[0]]: '{Binding ' + path + '}' });
      toast(sel.local + '.' + auto[0] + ' now shows the page\'s ' + m.name + '.');
      return;
    }
    const spec = fieldSpec(m);
    const attrs = {};
    for (const [k, v] of Object.entries(spec.attrs)) attrs[k] = typeof v === 'string' ? v.split('{Binding ' + m.name).join('{Binding ' + path) : v;
    const tgt = containerForAdd();
    if (!tgt) { toast('Select a panel inside the item first.'); return; }
    sendOps([{ type: 'insert', parent: tgt.node.path, tag: spec.tag, attrs: Object.assign(attrs, stretchAttrs(spec.tag, tgt.kind)) }]);
  }

  function methodRow(scope, label, method, path) {
    const row = el('div', 'tb-item field-item method-item scope-' + scope);
    row.tabIndex = 0;
    row.setAttribute('role', 'button');
    row.dataset.method = method.name;
    row.title = method.name + '(' + (method.paramType ? method.paramType + ' ' + method.paramName : '') + '). Click to run it from the selected button, or to add a button for it.';
    row.appendChild(el('span', 'tb-ico', 'f'));
    row.appendChild(el('span', 'tb-name', method.name + '()'));
    row.appendChild(el('span', 'field-type', method.paramType ? '(' + method.paramType + ')' : '()'));
    const go = () => bindMethod(path, method);
    row.addEventListener('click', go);
    row.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
    return row;
  }

  function buildFields() {
    const host = $('#fields-list');
    if (!host) return;
    host.textContent = '';
    const box = $('#fields-box');
    const bs = S.bindables;
    const outer = bs && bs.outer;
    const has = S.template && bs && ((bs.members && bs.members.length) || (bs.methods && bs.methods.length) || outer);
    box.style.display = S.template && has ? 'block' : 'none';
    // the Data tab exists where there is data to bind: it opens when an item template does, and the Toolbox stays only tools
    const dataBtn = document.querySelector('#rail .rail-btn[data-side="data"]');
    const showData = !!(S.template && has);
    if (dataBtn) dataBtn.hidden = !showData;
    if (showData && !S.dataTabSeen) setSide('data');
    if (!showData && S.side === 'data') setSide('toolbox');
    S.dataTabSeen = showData;
    if (!S.template || !has) return;
    $('#fields-title').textContent = 'Fields';
    host.appendChild(scopeHead('ITEM', bs.className, 'this row'));
    for (const m of bs.members) {
      const row = el('div', 'tb-item field-item');
      row.draggable = true;
      const spec = fieldSpec(m);
      row.title = m.name + ' (' + m.type + ')' + (m.canWrite === false ? ', read only' : '') + '. Drag onto the item, or double-click to add a ' + spec.tag + ' bound to it.';
      row.dataset.field = m.name;
      row.appendChild(el('span', 'tb-ico', m.kind === 'bool' ? 'B' : m.kind === 'collection' ? 'L' : m.kind === 'number' ? '#' : 'T'));
      row.appendChild(el('span', 'tb-name', m.name));
      row.appendChild(el('span', 'field-type', m.type));
      row.addEventListener('dragstart', (ev) => {
        ev.dataTransfer.setData('application/x-avalonia-field', m.name);
        ev.dataTransfer.setData('text/plain', m.name);
        ev.dataTransfer.effectAllowed = 'copy';
      });
      row.addEventListener('dblclick', () => addField(m.name));
      row.classList.add('scope-item');
      host.appendChild(row);
    }
    for (const fn of bs.methods || []) host.appendChild(methodRow('item', bs.className, fn, fn.name));
    // the page around the list: its properties and methods, reached from inside the item through outer.path
    if (outer) {
      host.appendChild(scopeHead('PAGE', outer.className, 'the whole page'));
      for (const m of outer.members) {
        const row = el('div', 'tb-item field-item scope-page');
        row.tabIndex = 0;
        row.setAttribute('role', 'button');
        row.dataset.outer = m.name;
        row.title = m.name + ' (' + m.type + ') on ' + outer.className + '. Click to bind the selected control to it, or to add a control for it.';
        row.appendChild(el('span', 'tb-ico', m.kind === 'bool' ? 'B' : m.kind === 'collection' ? 'L' : m.kind === 'number' ? '#' : 'T'));
        row.appendChild(el('span', 'tb-name', m.name));
        row.appendChild(el('span', 'field-type', m.type));
        const go = () => bindOuterMember(outer.path + '.' + m.name, m);
        row.addEventListener('click', go);
        row.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
        host.appendChild(row);
      }
      for (const fn of outer.methods) host.appendChild(methodRow('page', outer.className, fn, outer.path + '.' + fn.name));
      if (!outer.members.length && !outer.methods.length) host.appendChild(el('div', 'side-empty', outer.className + ' has no public properties or methods yet.'));
    }
  }

  function insertField(name, target, pointer) {
    const m = memberByName(name);
    if (!m) return;
    const spec = fieldSpec(m);
    if (!target) { toast('Drop the field onto a panel inside the item.'); return; }
    const p = placement(target, pointer, { w: 80, h: 24 }, FILLS_CELL.has(spec.tag));
    const attrs = Object.assign({}, p.attrs, stretchAttrs(spec.tag, target.kind), spec.attrs);
    sendOps([{ type: 'insert', parent: target.node.path, tag: spec.tag, index: p.index, attrs }], { bind: m.name });
    if (m.canWrite === false && spec.tag === 'CheckBox') toast(name + ' is read only, so the CheckBox is one way. Use { get; set; } on a class that raises PropertyChanged to edit it.');
  }

  function addField(name) {
    const m = memberByName(name);
    if (!m) return;
    const tgt = containerForAdd();
    if (!tgt) { toast('Nothing can contain this field here. Select a panel inside the item first.'); return; }
    const spec = fieldSpec(m);
    const attrs = Object.assign({}, stretchAttrs(spec.tag, tgt.kind), spec.attrs);
    if (tgt.kind === 'canvas') { attrs['Canvas.Left'] = '20'; attrs['Canvas.Top'] = '20'; }
    sendOps([{ type: 'insert', parent: tgt.node.path, tag: spec.tag, attrs }], { bind: m.name });
  }

  /** Where a double clicked control goes: the selected container, else the selected control's parent, else the root. */
  function containerForAdd() {
    let tgt = null;
    let cur = primary() || S.tree;
    while (cur && !tgt) {
      tgt = settleFor(cur);
      if (!tgt) cur = parentOf(cur.path);
    }
    return tgt || settleFor(S.tree);
  }

  function addAllFields() {
    const bs = S.bindables;
    if (!bs || !bs.members.length) return;
    const members = bs.members.filter((m) => m.kind !== 'collection');
    if (!members.length) { toast('There are no simple fields to add.'); return; }
    const tgt = S.tree.children.length ? containerForAdd() : null;
    const lines = members.map((m) => { const s = fieldSpec(m); return { tag: s.tag, attrs: s.attrs }; });
    if (!S.tree.children.length) {
      // empty template: create the panel and all fields in one step
      const snippet = '<StackPanel Spacing="4">\n' + lines.map((l) => '    <' + l.tag + ' ' + Object.entries(l.attrs).filter(([, v]) => v !== null).map(([k, v]) => k + '="' + v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;') + '"').join(' ') + ' />').join('\n') + '\n</StackPanel>';
      sendOps([{ type: 'insert', parent: S.tree.path, tag: 'StackPanel', snippet }], { binds: members.map((m) => m.name) });
      return;
    }
    if (!tgt) { toast('Select a panel inside the item to add the fields to.'); return; }
    sendOps(lines.map((l) => ({ type: 'insert', parent: tgt.node.path, tag: l.tag, attrs: l.attrs })), { binds: members.map((m) => m.name) });
  }

  // ------------------------------------------------------------------ toolbox drop
  function insertControl(tag, target, pointer) {
    const info = typeInfo(tag);
    if (!target) {
      toast('Drop the control onto a panel or container.');
      return;
    }
    if (info && info.note) toast(info.note);
    const p = placement(target, pointer, { w: 80, h: 24 }, FILLS_CELL.has(tag));
    const attrs = Object.assign(p.attrs, stretchAttrs(tag, target.kind));
    // in the template editor the new control is bound to the next unused field of the item
    const auto = autoBindFor(tag);
    if (auto) Object.assign(attrs, auto.attrs);
    const op = { type: 'insert', parent: target.node.path, tag, index: p.index, attrs };
    const pc = projectControl(tag);
    if (pc) op.ns = pc.ns;
    if (target.slot) op.slot = target.slot;
    sendOps([op], auto ? { bind: auto.bind } : undefined);
  }

  function addByDoubleClick(tag, extra) {
    // add into the selected container, else the selected control's parent, else the root content
    let tgt = null;
    let cur = primary() || S.tree;
    while (cur && !tgt) {
      tgt = settleFor(cur);
      if (!tgt) cur = parentOf(cur.path);
    }
    if (!tgt) tgt = settleFor(S.tree);
    if (!tgt) { toast('Nothing can contain this control here. Select a panel first.'); return; }
    const info = typeInfo(tag);
    if (info && info.note) toast(info.note);
    const attrs = {};
    if (tgt.kind === 'canvas') { attrs['Canvas.Left'] = '20'; attrs['Canvas.Top'] = '20'; }
    Object.assign(attrs, stretchAttrs(tag, tgt.kind));
    const auto = autoBindFor(tag);
    if (auto) Object.assign(attrs, auto.attrs);
    if (extra) Object.assign(attrs, extra);
    const op = { type: 'insert', parent: tgt.node.path, tag, attrs };
    const pc = projectControl(tag);
    if (pc) op.ns = pc.ns;
    if (tgt.slot) op.slot = tgt.slot;
    sendOps([op], auto ? { bind: auto.bind } : undefined);
  }

  // ------------------------------------------------------------------ mouse interaction
  function onSurfaceMouseDown(ev) {
    if (ev.button === 2) return;
    hideContextMenu();
    const handle = ev.target.closest ? ev.target.closest('.handle') : null;
    if (handle) return startResize(ev, handle.dataset.handle);
    const grip = ev.target.closest ? ev.target.closest('.win-grip') : null;
    if (grip) return startWindowResize(ev, grip.dataset.grip);
    const nav = ev.target.closest ? ev.target.closest('.navbar') : null;
    if (nav) {
      ev.preventDefault();
      const host = nav.closest ? nav.closest('.ctl[data-path]') : null;
      const node = host && host.dataset.path ? findByPath(S.tree, host.dataset.path) : S.tree;
      showNavSettings(node);
      return;
    }
    const mover = ev.target.closest ? ev.target.closest('.titlebar, .win-tag, .tpl-head') : null;
    if (mover) {
      if (S.tree && !S.selection.includes(S.tree.path)) setSelection([S.tree.path]);
      return startFrameMove(ev);
    }
    // the menu button of a DrawerPage opens the drawer in the designer only, so it can be edited
    const dtog = ev.target.closest ? ev.target.closest('.dp-toggle, .win-peek-btn, .dp-backdrop') : null;
    if (dtog) {
      const p = dtog.dataset.drawer;
      const n = findByPath(S.tree, p);
      const fileOpen = !!n && /^true$/i.test(n.attrs.IsOpen || '');
      const isOpen = S.drawerPeek.has(p) || (fileOpen && !S.drawerShut.has(p));
      // the menu button and the designer tag switch it; a click on the shade only closes, as in the app
      if (dtog.classList.contains('dp-backdrop') || isOpen) { S.drawerPeek.delete(p); if (fileOpen) S.drawerShut.add(p); }
      else if (fileOpen) S.drawerShut.delete(p);
      else S.drawerPeek.add(p);
      ev.preventDefault();
      renderSurface();
      return;
    }
    const head = ev.target.closest ? ev.target.closest('.tabhead') : null;
    if (head) {
      const tabs = parentOf(head.dataset.path);
      if (tabs) {
        const idx = tabs.children.findIndex((c) => c.path === head.dataset.path);
        setSelection([head.dataset.path]);
        if (idx >= 0 && (parseNum(tabs.attrs.SelectedIndex) || 0) !== idx) setProps([tabs.path], { SelectedIndex: idx === 0 ? null : String(idx) });
      }
      ev.preventDefault();
      return;
    }
    const c = nearestCtl(ev.target);
    if (!c) {
      if (ev.target.closest && ev.target.closest('.win')) setSelection([S.tree.path]);
      else setSelection([]);
      return;
    }
    const path = c.dataset.path;
    if (ev.ctrlKey || ev.metaKey || ev.shiftKey) {
      if (S.selection.includes(path)) setSelection(S.selection.filter((p) => p !== path));
      else setSelection([...S.selection, path]);
      ev.preventDefault();
      return;
    }
    if (!S.selection.includes(path)) setSelection([path]);
    else if (S.selection[S.selection.length - 1] !== path) setSelection([...S.selection.filter((p) => p !== path), path]);
    if (path === S.tree.path || c.dataset.root) return;
    startMove(ev, c);
    ev.preventDefault();
  }

  function parentKindOf(path) {
    const p = parentOf(path);
    if (!p) return 'single';
    return p === S.tree ? 'single' : kindOf(p);
  }

  function startMove(ev, c) {
    const nodes = selectedNodes().filter((n) => n !== S.tree);
    if (!nodes.length) return;
    S.drag = {
      mode: 'move',
      startX: ev.clientX,
      startY: ev.clientY,
      moved: false,
      nodes,
      els: nodes.map((n) => elFor(n.path)).filter(Boolean),
      pointerEl: c,
    };
  }

  function startResize(ev, dir) {
    const n = primary();
    if (!n) return;
    const e = elFor(n.path);
    if (!e) return;
    const r = relRect(e);
    S.drag = { mode: 'resize', dir, startX: ev.clientX, startY: ev.clientY, node: n, el: e, rect: r, moved: false, parentKind: parentKindOf(n.path) };
    ev.preventDefault();
    ev.stopPropagation();
  }

  function startFrameMove(ev) {
    const pos = framePlace();
    S.drag = { mode: 'frame', startX: ev.clientX, startY: ev.clientY, moved: false, x: pos.x, y: pos.y };
    canvasWrap.classList.add('frame-moving');
    ev.preventDefault();
    ev.stopPropagation();
  }

  /**
   * Moves what the canvas shows by d pixels on one axis, with no edge: scrolling while there is room to scroll,
   * then moving the preview itself, and making more room to scroll where the canvas ends.
   */
  function panAxis(d, ax) {
    if (!d) return;
    const scrollKey = ax === 'x' ? 'scrollLeft' : 'scrollTop';
    const viewKey = ax === 'x' ? 'clientWidth' : 'clientHeight';
    const roomKey = ax === 'x' ? 'w' : 'h';
    const min = ax === 'x' ? 0 : Math.ceil(24 * S.zoom); // the strip framePlace keeps for the frame label
    const p = S.framePos;
    const cur = Math.max(Math.round(p[ax]), min);
    if (d > 0) {
      // content moves right or down: scroll back first, then move the preview away from the corner
      const s = Math.min(d, canvasWrap[scrollKey]);
      canvasWrap[scrollKey] -= s;
      if (d - s > 0) p[ax] = cur + (d - s);
    } else {
      // content moves left or up: scroll on while there is room, then bring the preview back toward the corner,
      // then make more room and scroll on
      let need = -d;
      const sizeKey = ax === 'x' ? 'scrollWidth' : 'scrollHeight';
      const s = Math.max(0, Math.min(need, (canvasWrap[sizeKey] || 0) - canvasWrap[viewKey] - canvasWrap[scrollKey]));
      if (s > 0) { canvasWrap[scrollKey] += s; need -= s; }
      const f = Math.min(need, cur - min);
      if (f > 0) { p[ax] = cur - f; need -= f; }
      if (need > 0) {
        const target = canvasWrap[scrollKey] + need;
        S.panRoom[roomKey] = Math.max(S.panRoom[roomKey], target + canvasWrap[viewKey]);
        applyZoom();
        canvasWrap[scrollKey] = target;
      }
    }
  }

  function resetFramePos() {
    S.framePos = { ...FRAME_HOME };
    S.panRoom = { w: 0, h: 0 };
    persist();
    applyZoom();
    updateOverlay();
  }

  function startWindowResize(ev, dir) {
    const [cw, chh] = frameChrome();
    S.drag = { mode: 'win', dir, startX: ev.clientX, startY: ev.clientY, moved: false, w: windowFrame.offsetWidth - cw, h: windowFrame.offsetHeight - chh, cw, ch: chh };
    ev.preventDefault();
    ev.stopPropagation();
  }

  function onMouseMove(ev) {
    const d = S.drag;
    if (!d) return;
    const dx = (ev.clientX - d.startX) / S.zoom;
    const dy = (ev.clientY - d.startY) / S.zoom;
    if (!d.moved && Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
    d.moved = true;
    if (d.mode === 'move') {
      d.els.forEach((e) => { e.style.transform = `translate(${dx}px, ${dy}px)`; e.style.opacity = '0.75'; e.style.pointerEvents = 'none'; });
      // drop target feedback
      const target = dropTargetAt(ev.clientX, ev.clientY, d.els);
      d.target = target;
      clearMarkers();
      if (target) {
        const horiz = target.el.dataset.orient === 'h' || (target.kind === 'wrap' && target.el.dataset.orient !== 'v');
        if (target.kind === 'stack' || target.kind === 'wrap' || target.kind === 'dock' || target.kind === 'uniform' || target.kind === 'items') {
          const idx = flowIndexAt(target.el, target.node, ev.clientX, ev.clientY, d.nodes[0].path);
          d.flowIndex = idx;
          markerForIndex(target.el, target.node, idx, horiz);
        } else {
          showTargetMarker(target, ev.clientX, ev.clientY);
        }
      }
    } else if (d.mode === 'resize') {
      applyResizePreview(d, dx, dy, ev);
    } else if (d.mode === 'frame') {
      S.framePos = { x: d.x + (ev.clientX - d.startX), y: d.y + (ev.clientY - d.startY) };
      applyZoom();
    } else if (d.mode === 'win') {
      const w = Math.max(100, snap(d.w + (d.dir.includes('e') ? dx : 0), ev));
      const h = Math.max(60, snap(d.h + (d.dir.includes('s') ? dy : 0), ev));
      windowFrame.style.width = w + d.cw + 'px';
      windowFrame.style.height = h + d.ch + 'px';
      d.newW = d.dir.includes('e') ? w : 0;
      d.newH = d.dir.includes('s') ? h : 0;
      showSizeReadout(w, h);
      updateOverlay();
    }
  }

  function applyResizePreview(d, dx, dy, ev) {
    const r = d.rect;
    let x = r.x, y = r.y, w = r.w, h = r.h;
    if (d.dir.includes('e')) w = r.w + dx;
    if (d.dir.includes('s')) h = r.h + dy;
    if (d.dir.includes('w')) { w = r.w - dx; x = r.x + dx; }
    if (d.dir.includes('n')) { h = r.h - dy; y = r.y + dy; }
    w = Math.max(4, snap(w, ev)); h = Math.max(4, snap(h, ev));
    if (d.dir.includes('w')) x = r.x + r.w - w;
    if (d.dir.includes('n')) y = r.y + r.h - h;
    d.result = { x, y, w, h };
    const box = overlay.querySelector('.sel-box.primary');
    if (box) {
      box.style.left = x + 'px'; box.style.top = y + 'px'; box.style.width = w + 'px'; box.style.height = h + 'px';
    }
  }

  function onMouseUp(ev) {
    const d = S.drag;
    if (!d) return;
    S.drag = null;
    clearMarkers();
    if (d.mode === 'frame') {
      canvasWrap.classList.remove('frame-moving');
      if (d.moved) { S.framePos = framePlace(); persist(); applyZoom(); }
      return;
    }
    if (!d.moved) { if (d.els) d.els.forEach(resetDragStyle); return; }
    if (d.mode === 'move') {
      d.els.forEach(resetDragStyle);
      finishMove(d, ev);
    } else if (d.mode === 'resize') {
      finishResize(d);
    } else if (d.mode === 'win') {
      showSizeReadout(null);
      // with a preview size chosen, the grips size the preview only; otherwise they set the file's Width and Height
      if (S.preview) {
        if (d.newW || d.newH) setPreview({ kind: 'custom', w: d.newW || windowFrame.offsetWidth - d.cw, h: d.newH || undefined }, { keepZoom: true });
        return;
      }
      const changes = {};
      if (d.newW) changes.Width = String(d.newW);
      if (d.newH) changes.Height = String(d.newH);
      if (Object.keys(changes).length) sendOps([{ type: 'setProps', paths: [S.tree.path], changes }]);
    }
  }
  function resetDragStyle(e) {
    e.style.transform = '';
    e.style.opacity = '';
    e.style.pointerEvents = '';
  }

  function finishMove(d, ev) {
    const target = d.target;
    const dx = (ev.clientX - d.startX) / S.zoom;
    const dy = (ev.clientY - d.startY) / S.zoom;
    if (!target) return;
    const ops = [];
    const first = d.nodes[0];
    const oldParent = parentOf(first.path);
    const sameParent = oldParent && target.node.path === oldParent.path;
    const nodesOrdered = d.nodes.slice();
    // never move something into itself or its descendants
    if (nodesOrdered.some((n) => target.node.path === n.path || target.node.path.startsWith(n.path + '.'))) return;

    if (sameParent && (target.kind === 'canvas' || target.kind === 'grid')) {
      // in-place reposition of each node
      for (const n of nodesOrdered) {
        const e = elFor(n.path);
        if (!e) continue;
        if (target.kind === 'canvas') {
          const l = (parseNum(n.attrs['Canvas.Left']) || 0) + dx;
          const t = (parseNum(n.attrs['Canvas.Top']) || 0) + dy;
          ops.push({ type: 'setProps', paths: [n.path], changes: { 'Canvas.Left': fmt(Math.max(0, snap(l, ev))), 'Canvas.Top': fmt(Math.max(0, snap(t, ev))) } });
        } else {
          // dragging inside a Grid moves the control to the cell under the pointer; its alignment and margin are left alone
          const cell = gridCellAt(target.el, ev.clientX, ev.clientY);
          ops.push({ type: 'setProps', paths: [n.path], changes: { 'Grid.Row': cell.row > 0 ? String(cell.row) : null, 'Grid.Column': cell.col > 0 ? String(cell.col) : null } });
        }
      }
      if (ops.length) sendOps(ops);
      return;
    }
    if (sameParent) {
      // reorder inside a flow panel
      const idx = d.flowIndex;
      if (idx === undefined) return;
      ops.push({ type: 'move', path: first.path, parent: target.node.path, index: idx });
      sendOps(ops, { selectOnly: true });
      return;
    }
    // re-parent: handle each dragged node; use the first for placement
    for (const n of nodesOrdered) {
      const e = elFor(n.path);
      const size = e ? { w: relRect(e).w, h: relRect(e).h } : { w: 80, h: 24 };
      const p = placement(target, { x: ev.clientX, y: ev.clientY, ev, excludePath: n.path }, size, true);
      const attrs = Object.assign({}, staleAttrsFor(n, target.kind, Object.keys(p.attrs)), p.attrs);
      if (target.kind === 'grid') {
        // moving into cell 0 must clear a Row or Column left over from the old grid
        if (n.attrs['Grid.Row'] !== undefined && attrs['Grid.Row'] === undefined) attrs['Grid.Row'] = null;
        if (n.attrs['Grid.Column'] !== undefined && attrs['Grid.Column'] === undefined) attrs['Grid.Column'] = null;
      }
      // a control arriving in a Grid cell stretches; margin and size set by the user are kept
      if (target.kind === 'grid') {
        const st = stretchAttrs(n.local, 'grid');
        if (st.HorizontalAlignment) attrs.HorizontalAlignment = 'Stretch';
        else if (n.attrs.HorizontalAlignment !== undefined) attrs.HorizontalAlignment = null;
        if (n.attrs.VerticalAlignment !== undefined) attrs.VerticalAlignment = null;
      }
      if (target.kind === 'canvas') attrs.Margin = null;
      ops.push({ type: 'move', path: n.path, parent: target.node.path, index: p.index, attrs });
    }
    sendOps(ops, { selectOnly: true });
  }

  function gridReposition(n, e, gridEl, dx, dy, ev) {
    const a = n.attrs;
    const ha = a.HorizontalAlignment || 'Stretch';
    const va = a.VerticalAlignment || 'Stretch';
    const m = parseThickness(a.Margin);
    const r = relRect(e);
    const changes = {};
    if (ha === 'Right') m[2] = Math.max(0, snap(m[2] - dx, ev));
    else {
      if (ha === 'Stretch' || ha === 'Center') {
        changes.HorizontalAlignment = 'Left';
        if (a.Width === undefined) changes.Width = fmt(r.w);
        // pin to current rendered left within the cell
        const cell = elFor(n.path).parentElement.getBoundingClientRect();
        const ex = elFor(n.path).getBoundingClientRect();
        m[0] = Math.max(0, ((ex.left - cell.left) / S.zoom));
        m[2] = 0;
      }
      m[0] = Math.max(0, snap(m[0] + dx, ev));
    }
    if (va === 'Bottom') m[3] = Math.max(0, snap(m[3] - dy, ev));
    else {
      if (va === 'Stretch' || va === 'Center') {
        changes.VerticalAlignment = 'Top';
        if (a.Height === undefined) changes.Height = fmt(r.h);
        const cell = elFor(n.path).parentElement.getBoundingClientRect();
        const ex = elFor(n.path).getBoundingClientRect();
        m[1] = Math.max(0, ((ex.top - cell.top) / S.zoom));
        m[3] = 0;
      }
      m[1] = Math.max(0, snap(m[1] + dy, ev));
    }
    changes.Margin = thicknessToString(m);
    return changes;
  }

  function finishResize(d) {
    const n = d.node;
    const res = d.result;
    if (!res) return;
    const r = d.rect;
    const changes = { Width: fmt(res.w), Height: fmt(res.h) };
    if (d.dir === 'n' || d.dir === 's') delete changes.Width;
    if (d.dir === 'e' || d.dir === 'w') delete changes.Height;
    const kind = d.parentKind;
    const dxl = res.x - r.x, dyt = res.y - r.y;
    if (kind === 'canvas') {
      if (dxl) changes['Canvas.Left'] = fmt(Math.max(0, (parseNum(n.attrs['Canvas.Left']) || 0) + dxl));
      if (dyt) changes['Canvas.Top'] = fmt(Math.max(0, (parseNum(n.attrs['Canvas.Top']) || 0) + dyt));
    } else if (kind === 'grid') {
      const m = parseThickness(n.attrs.Margin);
      let mchanged = false;
      if (dxl) { m[0] = Math.max(0, m[0] + dxl); mchanged = true; if (!n.attrs.HorizontalAlignment || n.attrs.HorizontalAlignment === 'Stretch' || n.attrs.HorizontalAlignment === 'Center') changes.HorizontalAlignment = 'Left'; }
      if (dyt) { m[1] = Math.max(0, m[1] + dyt); mchanged = true; if (!n.attrs.VerticalAlignment || n.attrs.VerticalAlignment === 'Stretch' || n.attrs.VerticalAlignment === 'Center') changes.VerticalAlignment = 'Top'; }
      if (d.dir.includes('e') && (!n.attrs.HorizontalAlignment || n.attrs.HorizontalAlignment === 'Stretch' || n.attrs.HorizontalAlignment === 'Center')) changes.HorizontalAlignment = 'Left';
      if (d.dir.includes('s') && (!n.attrs.VerticalAlignment || n.attrs.VerticalAlignment === 'Stretch' || n.attrs.VerticalAlignment === 'Center')) changes.VerticalAlignment = 'Top';
      if (n.attrs.HorizontalAlignment === 'Right' && d.dir.includes('e')) { m[2] = Math.max(0, m[2] - (res.w - r.w)); mchanged = true; }
      if (n.attrs.VerticalAlignment === 'Bottom' && d.dir.includes('s')) { m[3] = Math.max(0, m[3] - (res.h - r.h)); mchanged = true; }
      if (mchanged) changes.Margin = thicknessToString(m);
      // pin the axis that keeps its size when only one dimension was dragged
    }
    setProps([n.path], changes);
  }

  // ------------------------------------------------------------------ toolbox drag and drop (HTML5)
  function onDragOver(ev) {
    if (!ev.dataTransfer || !([...ev.dataTransfer.types].includes('application/x-avalonia-tool') || [...ev.dataTransfer.types].includes('application/x-avalonia-field'))) return;
    ev.preventDefault();
    ev.dataTransfer.dropEffect = 'copy';
    const target = dropTargetAt(ev.clientX, ev.clientY, null);
    S.dropTarget = target;
    clearMarkers();
    if (target) {
      if (['stack', 'wrap', 'dock', 'uniform', 'items'].includes(target.kind)) {
        const horiz = target.el.dataset.orient === 'h' || (target.kind === 'wrap' && target.el.dataset.orient !== 'v');
        markerForIndex(target.el, target.node, flowIndexAt(target.el, target.node, ev.clientX, ev.clientY), horiz);
      } else showTargetMarker(target, ev.clientX, ev.clientY);
    }
  }
  function onDrop(ev) {
    const field = ev.dataTransfer && ev.dataTransfer.getData('application/x-avalonia-field');
    if (field) {
      ev.preventDefault();
      clearMarkers();
      insertField(field, dropTargetAt(ev.clientX, ev.clientY, null), { x: ev.clientX, y: ev.clientY, ev });
      return;
    }
    const tag = ev.dataTransfer && ev.dataTransfer.getData('application/x-avalonia-tool');
    if (!tag) return;
    ev.preventDefault();
    clearMarkers();
    const target = dropTargetAt(ev.clientX, ev.clientY, null);
    insertControl(tag, target, { x: ev.clientX, y: ev.clientY, ev });
  }

  // ------------------------------------------------------------------ keyboard
  function onKeyDown(ev) {
    const tag = ev.target && ev.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
      if (ev.key === 'Escape' && ev.target.blur) ev.target.blur();
      return;
    }
    // keys inside a dialog or the toolbox card belong to it, not to the canvas
    if (ev.target && ev.target.closest && ev.target.closest('.res-dialog-wrap, #tool-peek')) return;
    const mod = ev.ctrlKey || ev.metaKey;
    const sel = selectedNodes().filter((n) => n !== S.tree);
    if (mod && !ev.shiftKey && !ev.altKey && (ev.key === '0' || ev.code === 'Digit0' || ev.code === 'Numpad0')) {
      fitZoom(); applyZoom(); ev.preventDefault(); return;
    }
    if (mod && !ev.shiftKey && !ev.altKey && (ev.key === '1' || ev.code === 'Digit1' || ev.code === 'Numpad1')) {
      zoomTo(1); ev.preventDefault(); return;
    }
    // Space held pans with the left button, when the keyboard is on the canvas and not in a field or a panel
    if ((ev.code === 'Space' || ev.key === ' ') && !mod && !ev.altKey) {
      const t = ev.target;
      if (t === document.body || t === document.documentElement || (canvasWrap && canvasWrap.contains(t))) { setSpace(true); ev.preventDefault(); }
      return;
    }
    if (ev.key === 'F12' && !mod && !ev.altKey && !ev.shiftKey) {
      const at = selectedNodes()[0];
      if (at) { bridge.send({ type: 'goToCode', path: at.path }); ev.preventDefault(); }
      return;
    }
    if (ev.key === 'Delete' || ev.key === 'Backspace') {
      if (sel.length) { sendOps([{ type: 'remove', paths: sel.map((n) => n.path) }], { selectParent: true }); ev.preventDefault(); }
    } else if (mod && ev.key.toLowerCase() === 'd') {
      if (sel.length) { sendOps([{ type: 'duplicate', paths: sel.map((n) => n.path) }], {}); ev.preventDefault(); }
    } else if (mod && ev.shiftKey && ev.key.toLowerCase() === 'g') {
      if (sel.length === 1) { unwrapControl(sel[0]); ev.preventDefault(); }
    } else if (mod && ev.key.toLowerCase() === 'g') {
      if (sel.length) { openWrapDialog(sel); ev.preventDefault(); }
    } else if (mod && ev.key.toLowerCase() === 'c') {
      if (sel.length) { bridge.send({ type: 'copy', paths: sel.map((n) => n.path), cut: false }); ev.preventDefault(); }
    } else if (mod && ev.key.toLowerCase() === 'x') {
      if (sel.length) { bridge.send({ type: 'copy', paths: sel.map((n) => n.path), cut: true }); ev.preventDefault(); }
    } else if (mod && ev.key.toLowerCase() === 'v') {
      pasteInto(primary()); ev.preventDefault();
    } else if (mod && ev.key.toLowerCase() === 'a') {
      const p = primary();
      const par = p ? parentOf(p.path) : S.tree;
      if (par) { setSelection(par.children.map((c) => c.path)); ev.preventDefault(); }
    } else if (ev.key === 'Escape') {
      hideContextMenu();
      // a drawer opened in the designer closes first
      if (S.drawerPeek.size) { S.drawerPeek.clear(); renderSurface(); return; }
      setSelection([]);
    } else if (ev.key.startsWith('Arrow') && sel.length) {
      nudge(sel, ev);
      ev.preventDefault();
    } else if (ev.key === 'Enter' && sel.length === 1) {
      wireDefaultEvent(sel[0]);
    }
  }

  function nudge(nodes, ev) {
    const step = ev.shiftKey ? S.gridSize : 1;
    const dx = ev.key === 'ArrowLeft' ? -step : ev.key === 'ArrowRight' ? step : 0;
    const dy = ev.key === 'ArrowUp' ? -step : ev.key === 'ArrowDown' ? step : 0;
    const ops = [];
    for (const n of nodes) {
      const kind = parentKindOf(n.path);
      if (kind === 'canvas') {
        ops.push({ type: 'setProps', paths: [n.path], changes: { 'Canvas.Left': fmt(Math.max(0, (parseNum(n.attrs['Canvas.Left']) || 0) + dx)), 'Canvas.Top': fmt(Math.max(0, (parseNum(n.attrs['Canvas.Top']) || 0) + dy)) } });
      } else if (kind === 'grid') {
        const e = elFor(n.path);
        if (!e) continue;
        const fake = { shiftKey: true, altKey: true };
        const ch = gridReposition(n, e, e.parentElement, dx, dy, fake);
        ops.push({ type: 'setProps', paths: [n.path], changes: ch });
      } else if ((kind === 'stack' || kind === 'wrap' || kind === 'dock' || kind === 'uniform') && (dx || dy)) {
        const par = parentOf(n.path);
        const i = indexIn(par, n);
        const horiz = (par.attrs.Orientation === 'Horizontal') || (kind === 'wrap' && par.attrs.Orientation !== 'Vertical');
        const back = horiz ? dx < 0 : dy < 0;
        const along = horiz ? dx !== 0 : dy !== 0;
        if (along) ops.push({ type: 'move', path: n.path, parent: par.path, index: back ? i - 1 : i + 2 });
      }
    }
    if (ops.length) sendOps(ops.filter((o) => !(o.type === 'move' && o.index < 0)), { keepSelection: true });
  }

  function pasteInto(node) {
    const target = node || S.tree;
    // a container receives the paste; a leaf control gets it right after itself
    const self = settleFor(target);
    if (self) { bridge.send({ type: 'paste', parent: self.node.path }); return; }
    let cur = target;
    while (cur) {
      const par = parentOf(cur.path);
      if (!par) break;
      const s = settleFor(par);
      if (s && s.node === par) { bridge.send({ type: 'paste', parent: par.path, index: indexIn(par, cur) + 1 }); return; }
      cur = par;
    }
    bridge.send({ type: 'paste', parent: S.tree.path });
  }

  function wireDefaultEvent(node) {
    const info = typeInfo(node.local);
    const ev = info ? info.defaultEvent : 'Loaded';
    wireEvent(node, ev);
  }
  function wireEvent(node, evName, handler) {
    bridge.send({ type: 'wireEvent', path: node.path, event: evName, handler: handler || undefined });
  }

  // ------------------------------------------------------------------ context menu
  function hideContextMenu() {
    const m = $('#ctxmenu');
    if (m) m.classList.remove('show');
  }
  // ------------------------------------------------------------------ page bar
  /** The serif title of the top bar: the project, else the file being designed. */
  function setTopTitle() {
    const t = $('#top-title');
    if (!t) return;
    const name = (S.pages && S.pages.project) || (S.file || '').replace(/\.axaml$/i, '');
    t.textContent = name;
    t.hidden = !name;
  }
  /** Tabs for every Window and UserControl of the project; the current file is highlighted. */
  function buildPageBar() {
    const bar = $('#pagebar');
    if (!bar) return;
    setTopTitle();
    const tabs = $('#pagetabs');
    tabs.textContent = '';
    const info = S.pages;
    bar.classList.toggle('hidden', !info || !!S.template);
    if (!info) return;
    for (const pg of info.items) {
      const cur = pg.file === info.current;
      const tab = el('button', 'page-tab' + (cur ? ' current' : ''), pg.name);
      tab.dataset.file = pg.file;
      tab.title = pg.rel + ' (' + pg.kind + ')';
      tab.insertBefore(el('span', 'page-kind', pg.kind === 'Window' ? 'W' : pg.kind === 'Page' ? 'P' : 'UC'), tab.firstChild);
      if (!cur) tab.addEventListener('click', () => bridge.send({ type: 'openPage', file: pg.file }));
      tabs.appendChild(tab);
    }
    const current = tabs.querySelector('.current');
    if (current && current.scrollIntoView) current.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  /**
   * The + of the page bar: a gallery of what can be added to the project, each drawn as a small wireframe of the
   * layout it starts with. A card is picked with a click or Enter; Escape or a click outside closes the gallery.
   */
  const PAGE_GALLERY = [
    ['New view', [
      ['Window', 'Window', 'A top level window with a title bar', () => bridge.send({ type: 'newPage', kind: 'Window' })],
      ['Page', 'Page', 'A page for a NavigationPage', () => bridge.send({ type: 'newPage', kind: 'Page' })],
      ['TabbedPage', 'Tabbed Page', 'Pages shown as tabs', () => bridge.send({ type: 'newPage', kind: 'TabbedPage' })],
      ['CarouselPage', 'Carousel Page', 'Pages swiped one at a time', () => bridge.send({ type: 'newPage', kind: 'CarouselPage' })],
      ['DrawerPage', 'Drawer Page', 'A page with a side menu', () => bridge.send({ type: 'newPage', kind: 'DrawerPage' })],
      ['Model', 'UserControl', 'A reusable control, with a model if you want one', () => openControlDialog()],
      ['Dialog', 'Dialog', 'A small window that asks something', () => bridge.send({ type: 'newPage', kind: 'Dialog' })],
      ['Component', 'Component (WIP)', 'Work in progress: a part with classes of its own and recorded states', () => bridge.send({ type: 'createComponent' })],
    ]],
    ['Start from something', [
      ['Form', 'Form from a class', 'Fields of a C# class become inputs', () => openFormDialog()],
      ['Duplicate', 'Duplicate this page', 'A copy of the page open now', () => bridge.send({ type: 'duplicatePage' })],
    ]],
  ];
  /**
   * A search box over a gallery: each card is matched on its text and its data-kind, a group heading with no card
   * left is hidden with its grid, and a note says when nothing matches. Returns the input.
   */
  function gallerySearch(host, placeholder) {
    const input = el('input', 'pg-input gallery-search');
    input.type = 'search';
    input.placeholder = placeholder;
    input.setAttribute('aria-label', placeholder);
    const none = el('div', 'gallery-none', 'Nothing matches.');
    none.hidden = true;
    const apply = () => {
      const q = input.value.trim().toLowerCase();
      let shown = 0;
      host.querySelectorAll('.pg-card, .rd-kind').forEach((c) => {
        const hit = !q || c.textContent.toLowerCase().includes(q) || (c.dataset.kind || '').toLowerCase().includes(q);
        c.hidden = !hit;
        if (hit) shown++;
      });
      host.querySelectorAll('.pg-gallery-grid').forEach((g) => {
        const empty = !g.querySelector('.pg-card:not([hidden])');
        g.hidden = empty;
        const head = g.previousElementSibling;
        if (head && head.classList.contains('nc-group-head')) head.hidden = empty;
      });
      none.hidden = shown > 0;
    };
    input.addEventListener('input', apply);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { const first = host.querySelector('.pg-card:not([hidden]), .rd-kind:not([hidden])'); if (first) { e.preventDefault(); first.click(); } }
    });
    input.refilter = apply;
    input.noneNote = none;
    return input;
  }
  /** A small wireframe of the layout a kind of view starts with. */
  function pageWireframe(kind) {
    const f = el('span', 'wf wf-' + kind.toLowerCase());
    f.setAttribute('aria-hidden', 'true');
    const add = (cls, parent) => { const b = el('span', cls); (parent || f).appendChild(b); return b; };
    if (kind === 'Window') { add('wf-title'); const body = add('wf-body'); add('wf-line w60', body); add('wf-line w80', body); add('wf-block', body); }
    else if (kind === 'Dialog') {
      // the window behind, dimmed, and the dialog over it with its question and two answers
      const back = add('wf-dim'); add('wf-line w60', back); add('wf-block', back);
      const d = add('wf-modal'); add('wf-modal-title', d); add('wf-line w80', d); add('wf-line w60', d);
      const r = add('wf-row', d); add('wf-btn', r); add('wf-btn pri', r);
    }
    else if (kind === 'Component') { const body = add('wf-body'); const r = add('wf-row', body); add('wf-dot on', r); add('wf-line w60', r); add('wf-btn pri', r); add('wf-line w80', body); }
    else if (kind === 'Page') { add('wf-bar'); const body = add('wf-body'); add('wf-line w60', body); add('wf-block', body); add('wf-line w80', body); }
    else if (kind === 'TabbedPage') { const t = add('wf-tabs'); add('wf-tab on', t); add('wf-tab', t); add('wf-tab', t); const body = add('wf-body'); add('wf-block', body); add('wf-line w60', body); }
    else if (kind === 'CarouselPage') { const body = add('wf-body'); add('wf-slide', body); const d = add('wf-dots', body); add('wf-dot on', d); add('wf-dot', d); add('wf-dot', d); }
    else if (kind === 'DrawerPage') { const side = add('wf-side'); add('wf-line w80', side); add('wf-line w60', side); add('wf-line w80', side); const body = add('wf-body'); add('wf-line w60', body); add('wf-block', body); }
    else if (kind === 'UserControl') { const box = add('wf-dashed'); add('wf-line w60', box); add('wf-field', box); }
    else if (kind === 'Model') {
      // the control, with values from its model, and the model class beside it
      const card = add('wf-mcard');
      const top = add('wf-mrow', card); add('wf-avatar', top); const tl = add('wf-mtext', top); add('wf-line w80 dark', tl); add('wf-line w60', tl);
      const tg = add('wf-mrow', card); add('wf-line w60', tg); add('wf-toggle', tg);
      add('wf-link', f);
      const code = add('wf-class');
      [['k', 'c'], ['p', 's'], ['p', 's'], ['p', 'b']].forEach(([a, b], i) => { const l = add('wf-cl' + (i ? ' in' : ''), code); add('tok ' + a, l); add('tok ' + b, l); });
    }
    else if (kind === 'Form') { const body = add('wf-body'); for (let i = 0; i < 3; i++) { const r = add('wf-row', body); add('wf-label', r); add('wf-field', r); } }
    else if (kind === 'Duplicate') { add('wf-sheet back'); const fr = add('wf-sheet'); add('wf-line w60', fr); add('wf-block', fr); }
    return f;
  }
  function showPageMenu() {
    const old = document.querySelector('.page-gallery-wrap');
    if (old) old.remove();
    const wrap = el('div', 'res-dialog-wrap page-gallery-wrap');
    const dlg = el('div', 'res-dialog page-gallery');
    dlg.setAttribute('role', 'dialog');
    dlg.setAttribute('aria-modal', 'true');
    dlg.setAttribute('aria-label', 'Add to the project');
    wrap.appendChild(dlg);
    const close = () => wrap.remove();
    wrap.addEventListener('mousedown', (ev) => { if (ev.target === wrap) close(); });
    wrap.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); close(); } });
    const head = el('div', 'rd-head');
    const titles = el('div', 'rd-titles');
    titles.appendChild(el('div', 'rd-title', 'Add to the project'));
    titles.appendChild(el('div', 'rd-sub', 'Each one is a new AXAML file with its code-behind, opened in the designer.'));
    head.appendChild(titles);
    const x = el('button', 'rd-close', '\u00d7');
    x.setAttribute('aria-label', 'Close');
    x.addEventListener('click', close);
    head.appendChild(x);
    dlg.appendChild(head);
    const body = el('div', 'pg-gallery-body');
    for (const [group, cards] of PAGE_GALLERY) {
      body.appendChild(el('div', 'nc-group-head', group));
      const grid = el('div', 'pg-gallery-grid');
      for (const [kind, name, hint, run] of cards) {
        const card = el('button', 'pg-card');
        card.type = 'button';
        card.dataset.kind = kind;
        card.appendChild(pageWireframe(kind));
        card.appendChild(el('span', 'pg-card-name', name));
        card.appendChild(el('span', 'pg-card-hint', hint));
        card.addEventListener('click', () => { close(); run(); });
        grid.appendChild(card);
      }
      body.appendChild(grid);
    }
    const search = gallerySearch(body, 'Search windows, pages and controls');
    dlg.appendChild(search);
    body.appendChild(search.noneNote);
    dlg.appendChild(body);
    document.getElementById('app').appendChild(wrap);
    search.focus();
  }

  function showContextMenu(x, y, items) {
    const m = $('#ctxmenu');
    m.textContent = '';
    for (const it of items) {
      if (it === '-') { m.appendChild(el('div', 'ctx-sep')); continue; }
      const row = el('div', 'ctx-item' + (it.disabled ? ' disabled' : '') + (it.danger ? ' danger' : ''), it.label);
      if (it.hint) row.appendChild(el('span', 'ctx-hint', it.hint));
      if (!it.disabled) row.addEventListener('click', (e) => { e.stopPropagation(); hideContextMenu(); it.run(); });
      else row.addEventListener('click', (e) => e.stopPropagation());
      m.appendChild(row);
    }
    m.style.left = Math.min(x, window.innerWidth - 220) + 'px';
    m.style.top = Math.min(y, window.innerHeight - items.length * 26 - 10) + 'px';
    m.classList.add('show');
  }

  function onContextMenu(ev) {
    ev.preventDefault();
    const c = nearestCtl(ev.target);
    const frame = ev.target.closest ? ev.target.closest('.win') : null;
    if (!c && !frame) return;
    const path = c ? c.dataset.path : S.tree.path;
    if (!S.selection.includes(path)) setSelection([path]);
    const nodes = selectedNodes();
    const n = findByPath(S.tree, path);
    const isRoot = n === S.tree;
    const items = [];
    items.push(...compMenuItems(n));
    // the AXAML with the cursor on this control's tag; the root goes to its tag too
    items.push({ label: 'Go to code', hint: 'F12', run: () => bridge.send({ type: 'goToCode', path: n.path }) }, '-');
    const sel = nodes.filter((x) => x !== S.tree);
    items.push({ label: 'Cut', hint: 'Ctrl+X', disabled: !sel.length, run: () => bridge.send({ type: 'copy', paths: sel.map((x) => x.path), cut: true }) });
    items.push({ label: 'Copy', hint: 'Ctrl+C', disabled: !sel.length, run: () => bridge.send({ type: 'copy', paths: sel.map((x) => x.path), cut: false }) });
    items.push({ label: 'Paste', hint: 'Ctrl+V', run: () => pasteInto(n) });
    items.push({ label: 'Duplicate', hint: 'Ctrl+D', disabled: !sel.length, run: () => sendOps([{ type: 'duplicate', paths: sel.map((x) => x.path) }]) });
    items.push({ label: 'Delete', hint: 'Del', disabled: !sel.length, run: () => sendOps([{ type: 'remove', paths: sel.map((x) => x.path) }], { selectParent: true }) });
    items.push('-');
    if (!isRoot) {
      items.push({ label: 'Bring to Front', run: () => sendOps([{ type: 'zorder', path: n.path, where: 'front' }]) });
      items.push({ label: 'Send to Back', run: () => sendOps([{ type: 'zorder', path: n.path, where: 'back' }]) });
      const par = parentOf(n.path);
      if (par) items.push({ label: 'Select Parent', run: () => setSelection([par.path]) });
      items.push('-');
      items.push({ label: sel.length > 1 ? 'Wrap ' + sel.length + ' controls in...' : 'Wrap in...', hint: 'Ctrl+G', run: () => openWrapDialog(sel) });
      if (n.children.length && typeInfo(n.local) && typeInfo(n.local).container !== 'none') items.push({ label: 'Remove ' + n.local + ', keep its content', hint: 'Ctrl+Shift+G', run: () => unwrapControl(n) });
      items.push('-');
    }
    const info = typeInfo(n.local);
    // fixed items of a list: on the list, and beside an item
    if (LIST_ITEM_TAG[n.local]) {
      const dt = listDataType(n);
      const word = dt ? 'Add ' + dt.name : 'Add Item';
      if (n.attrs.ItemsSource && !n.resourceItems) {
        // items come from a binding: say so, and offer to switch the list to items written here
        items.push({ label: word + ' (the list takes its items from ItemsSource)', disabled: true });
        items.push({ label: 'Use items written here instead of ItemsSource', run: () => setProps([n.path], { ItemsSource: null }) });
      } else items.push({ label: word, run: () => addListItem(n) });
      // an enum property of the page's data: its values as the items, the property as the selection (a form's Status)
      if (!n.itemTemplateType) {
        const enumNames = new Set((S.projectEnums || []).map((en) => en.name));
        const short = (t) => String(t || '').replace(/\?$/, '').split('.').pop();
        const members = ((S.bindables && S.bindables.members) || []).filter((m) => enumNames.has(short(m.type)));
        for (const m of members) items.push({ label: 'Choose ' + m.name + ' from ' + short(m.type) + ' Values', run: () => bridge.send({ type: 'fillWithEnum', path: n.path, name: short(m.type), bind: m.name }) });
      }
      // the values of an enum of the project as the items (a ComboBox of NavPage values)
      if (!n.attrs.ItemsSource && !n.itemTemplateType) {
        for (const en of (S.projectEnums || []).slice(0, 12)) items.push({ label: 'Fill with ' + en.name + ' Values', run: () => bridge.send({ type: 'fillWithEnum', path: n.path, name: en.name }) });
      }
      // shared items: move this list's items to a resource, or show the items of one the file has
      if (!n.attrs.ItemsSource) {
        items.push(n.itemTemplateType
          ? { label: 'Share Items as a Resource...', run: () => bridge.send({ type: 'shareListItems', path: n.path }) }
          : { label: 'Share Items as a Resource (give the list an item template first)', disabled: true });
        for (const r of S.listResources || []) {
          const fits = !n.itemTemplateType || !r.itemType || r.itemType.split(':').pop() === n.itemTemplateType;
          if (fits) items.push({ label: 'Show Items of ' + r.key, run: () => bridge.send({ type: 'useListResource', path: n.path, key: r.key }) });
        }
      }
      items.push('-');
    } else if (!isRoot && parentOf(n.path) && (LIST_ITEM_TAG[parentOf(n.path).local] === n.local || dataItemType(n))) {
      const list = parentOf(n.path);
      items.push({ label: 'Add Item After', run: () => addListItem(list, listItemsOf(list).indexOf(n) + 1) });
      items.push('-');
    }
    // add a control without aiming at the container on the canvas
    const places = addPlacesFor(n);
    if (places.length) {
      for (const pl of places) items.push({ label: pl.label, run: () => openAddPicker(pl, ev.clientX, ev.clientY) });
      items.push('-');
    }
    if (info && info.contentProp) items.push({ label: 'Edit Text...', run: () => editText(n, info.contentProp) });
    if (info && info.contentProp) {
      const prop = info.contentProp;
      const bs = S.bindables;
      const targets = nodes.map((x) => x.path);
      const cur = BINDING_RE.exec(n.attrs[prop] || '');
      items.push(bs && bs.props.length
        ? { label: 'Bind ' + prop + '...', run: () => {
            const list = [{ label: 'Bind ' + prop + ' to ' + bs.className + ':', disabled: true }];
            for (const name of bs.props) list.push({ label: (cur && cur[1] === name ? '> ' : '') + name, run: () => setProps(targets, { [prop]: '{Binding ' + name + '}' }, { bind: name }) });
            if (cur) { list.push('-'); list.push({ label: 'Clear binding', run: () => setProps(targets, { [prop]: null }) }); }
            showContextMenu(ev.clientX, ev.clientY, list);
          } }
        : { label: 'Bind ' + prop + '... (no string properties found)', disabled: true });
    }
    // on a TabbedPage or CarouselPage, or on one of its pages
    const pageHost = n.local === 'TabbedPage' || n.local === 'CarouselPage' ? n : (() => { const p = parentOf(n.path); return p && (p.local === 'TabbedPage' || p.local === 'CarouselPage') ? p : null; })();
    if (pageHost) {
      const word = pageHost.local === 'TabbedPage' ? 'Tab' : 'Page';
      const count = pageHost.children.length;
      // the new page is shown, so it can be filled in straight away
      items.push({ label: 'Add Page', run: () => sendOps([
        { type: 'insert', parent: pageHost.path, tag: 'ContentPage', snippet: '<ContentPage Header="' + word + ' ' + (count + 1) + '">\n</ContentPage>' },
        { type: 'setProps', paths: [pageHost.path], changes: { SelectedIndex: count === 0 ? null : String(count) } },
      ]) });
    }
    if (n.local === 'TabControl') items.push({ label: 'Add Tab', run: () => sendOps([{ type: 'insert', parent: n.path, tag: 'TabItem', snippet: '<TabItem Header="Tab ' + (n.children.length + 1) + '">\n</TabItem>' }]) });
    if (n.local === 'Menu' || n.local === 'MenuItem') items.push({ label: 'Add MenuItem', run: () => sendOps([{ type: 'insert', parent: n.path, tag: 'MenuItem', snippet: '<MenuItem Header="New Item" />' }]) });
    if (n.local === 'ListBox' || n.local === 'ComboBox') items.push({ label: 'Add Item', run: () => sendOps([{ type: 'insert', parent: n.path, tag: n.local + 'Item', snippet: `<${n.local}Item Content="New Item" />` }]) });
    if (n.local === 'TreeView' || n.local === 'TreeViewItem') items.push({ label: 'Add Node', run: () => sendOps([{ type: 'insert', parent: n.path, tag: 'TreeViewItem', snippet: '<TreeViewItem Header="New Node" />' }]) });
    if (['ListBox', 'ComboBox', 'ItemsControl'].includes(n.local)) {
      const bound = parseBinding(n.attrs.ItemsSource);
      const mem = bound ? memberFor(bound.path) : null;
      if (n.propElements && n.propElements.includes('ItemTemplate')) items.push({ label: 'Edit Item Template...', run: () => bridge.send({ type: 'openTemplate', path: n.path }) });
      else if (mem && mem.kind === 'collection' && mem.itemType) items.push({ label: 'Create Item Template...', run: () => bridge.send({ type: 'createItemTemplate', path: n.path, itemType: mem.itemType, edit: true }) });
      else items.push({ label: 'Create Item Template...', run: () => bridge.send({ type: 'createItemTemplate', path: n.path, itemType: '', edit: true }) });
    }
    items.push({ label: 'Wire Default Event', hint: 'Enter / dbl-click', run: () => wireDefaultEvent(n) });
    items.push({ label: 'Properties', run: () => { setTab('props'); } });
    items.push({ label: 'Events', run: () => { setTab('events'); } });
    showContextMenu(ev.clientX, ev.clientY, items);
  }

  // ------------------------------------------------------------------ wrap in a container
  /** Ready-made wrappers, each a container with settings that make it look and lay out well at once. */
  const WRAP_PRESETS = [
    { id: 'card', tag: 'Border', label: 'Card', desc: 'A rounded box with padding, a fill and a soft border', attrs: { Padding: '16', CornerRadius: '8', BorderThickness: '1', BorderBrush: '#E0E0E0', Background: '{DynamicResource SystemControlBackgroundAltHighBrush}' } },
    { id: 'vstack', tag: 'StackPanel', label: 'Column', desc: 'One under the other, with space between', attrs: { Spacing: '8' } },
    { id: 'hstack', tag: 'StackPanel', label: 'Row', desc: 'Side by side, with space between', attrs: { Orientation: 'Horizontal', Spacing: '8' } },
    { id: 'grid', tag: 'Grid', label: 'Grid', desc: 'One row each, ready for columns and sizing', attrs: {}, rows: true },
    { id: 'scroll', tag: 'ScrollViewer', label: 'Scroll area', desc: 'Scrolls when the content is taller than the space', attrs: {} },
    { id: 'expander', tag: 'Expander', label: 'Expander', desc: 'A header that opens and closes the content', attrs: { Header: 'Details', IsExpanded: 'True' } },
    { id: 'border', tag: 'Border', label: 'Border', desc: 'A plain outline with a little padding', attrs: { BorderBrush: '#B9B9B9', BorderThickness: '1', Padding: '8' } },
    { id: 'wrap', tag: 'WrapPanel', label: 'Wrap', desc: 'Side by side, flowing to the next line when full', attrs: {} },
    { id: 'dock', tag: 'DockPanel', label: 'Dock', desc: 'Pin to the edges, the last one fills the rest', attrs: {} },
    { id: 'panel', tag: 'Panel', label: 'Layers', desc: 'On top of each other, filling the same space', attrs: {} },
    { id: 'viewbox', tag: 'Viewbox', label: 'Scale to fit', desc: 'Grows or shrinks the content to fill the space', attrs: {} },
    { id: 'button', tag: 'Button', label: 'Clickable', desc: 'Makes the content one button', attrs: {} },
  ];
  /** The XAML change a preset makes for these controls: the op, ready to send. */
  function wrapOp(preset, nodes) {
    const op = { type: 'wrap', paths: nodes.map((n) => n.path), tag: preset.tag, attrs: Object.assign({}, preset.attrs) };
    if (preset.rows && nodes.length > 1) {
      op.attrs.RowDefinitions = nodes.map(() => 'Auto').join(',');
      op.childAttrs = nodes.map((n, i) => (i ? { 'Grid.Row': String(i) } : {}));
    }
    return op;
  }
  /** A copy of a node for the preview, with its own paths so it is never mistaken for the canvas control. */
  function previewClone(node, path) {
    return Object.assign({}, node, { path, attrs: Object.assign({}, node.attrs), children: node.children.map((c, i) => previewClone(c, path + '.' + i)) });
  }
  /** The selected controls inside the preset's container, drawn as the canvas would draw the result. */
  function wrapPreview(preset, nodes) {
    const stage = el('div', 'class-stage wrap-stage');
    const op = wrapOp(preset, nodes);
    const strip = /^(Grid\.(Row|Column|RowSpan|ColumnSpan)|DockPanel\.Dock|Canvas\.(Left|Top|Right|Bottom))$/;
    let kids = nodes.map((n, i) => {
      const c = previewClone(n, 'wp.k' + i);
      for (const k of Object.keys(c.attrs)) if (strip.test(k)) delete c.attrs[k];
      if (op.childAttrs && op.childAttrs[i]) Object.assign(c.attrs, op.childAttrs[i]);
      return c;
    });
    const info = typeInfo(preset.tag);
    if (info && info.container === 'single' && kids.length > 1) {
      kids = [{ local: 'StackPanel', tag: 'StackPanel', path: 'wp.s', attrs: { Spacing: '8' }, children: kids, text: '' }];
    }
    const wrapper = { local: preset.tag, tag: preset.tag, path: 'wp', attrs: op.attrs, children: kids, text: '' };
    try { stage.appendChild(renderNode(wrapper, 'single')); }
    catch (err) { stage.appendChild(el('div', 'class-none', 'No preview for ' + preset.tag + '.')); }
    return stage;
  }
  /**
   * "Wrap in": pick a container for the selected controls, see them inside it, and wrap. The controls must sit
   * side by side in one panel; their place in it (Grid.Row, DockPanel.Dock...) moves to the new container.
   */
  function openWrapDialog(nodes) {
    nodes = (nodes || []).filter((n) => n !== S.tree);
    if (!nodes.length) { toast('Select the controls to wrap.'); return; }
    const parents = new Set(nodes.map((n) => { const p = parentOf(n.path); return p ? p.path : ''; }));
    if (parents.size > 1) { toast('Select controls that sit side by side in the same panel.'); return; }
    closeResourceDialog();
    const known = S.catalog ? S.catalog.types : {};
    const presets = WRAP_PRESETS.filter((p) => known[p.tag]);
    // every other control that can hold content, reachable by search
    const others = Object.keys(known).filter((t) => known[t].container !== 'none' && !presets.some((p) => p.tag === t)).sort()
      .map((t) => ({ id: 'tag:' + t, tag: t, label: t, desc: known[t].desc || '', attrs: {} }));
    let pick = presets[0];
    let q = '';
    const wrap = el('div', 'res-dialog-wrap wrap-dialog-wrap');
    const dlg = el('div', 'res-dialog wrap-dialog');
    dlg.setAttribute('role', 'dialog');
    dlg.setAttribute('aria-modal', 'true');
    dlg.setAttribute('aria-label', 'Wrap in a container');
    wrap.appendChild(dlg);
    const close = () => wrap.remove();
    wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) close(); });
    const head = el('div', 'rd-head');
    const titles = el('div', 'rd-titles');
    const what = nodes.length === 1 ? (nodes[0].attrs.Name ? nodes[0].attrs.Name + ' (' + nodes[0].local + ')' : 'this ' + nodes[0].local) : nodes.length + ' controls';
    titles.appendChild(el('div', 'rd-title', 'Wrap ' + what));
    titles.appendChild(el('div', 'rd-sub', 'Pick what to put around it. It keeps its place on the page.'));
    head.appendChild(titles);
    const x = el('button', 'rd-close', '×');
    x.setAttribute('aria-label', 'Close');
    x.addEventListener('click', close);
    head.appendChild(x);
    dlg.appendChild(head);
    const search = el('input', 'pg-input wrap-search');
    search.type = 'search';
    search.placeholder = 'Search containers, such as Border or TabControl';
    search.setAttribute('aria-label', 'Search containers');
    dlg.appendChild(search);
    const body = el('div', 'rd-body wrap-body');
    const list = el('div', 'wrap-list');
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', 'Containers');
    const side = el('div', 'rd-preview wrap-preview');
    body.appendChild(list);
    body.appendChild(side);
    dlg.appendChild(body);
    const code = el('pre', 'rd-code wrap-code');
    dlg.appendChild(code);
    const foot = el('div', 'rd-foot');
    const cancel = el('button', 'pg-btn', 'Cancel');
    cancel.addEventListener('click', close);
    const go = el('button', 'pg-btn rd-create wrap-go', 'Wrap');
    foot.appendChild(cancel);
    foot.appendChild(go);
    dlg.appendChild(foot);
    const shown = () => {
      const s = q.trim().toLowerCase();
      const all = presets.concat(s ? others : []);
      return all.filter((p) => !s || p.label.toLowerCase().includes(s) || p.tag.toLowerCase().includes(s) || p.desc.toLowerCase().includes(s));
    };
    const drawSide = () => {
      side.textContent = '';
      if (!pick) { side.appendChild(el('div', 'class-none', 'No container matches.')); code.textContent = ''; go.disabled = true; return; }
      go.disabled = false;
      go.textContent = 'Wrap in ' + pick.label;
      side.appendChild(wrapPreview(pick, nodes));
      side.appendChild(el('span', 'rd-preview-label', pick.desc));
      const op = wrapOp(pick, nodes);
      const attrs = Object.entries(op.attrs).map(([k, v]) => ' ' + k + '="' + v + '"').join('');
      const holdsOne = known[pick.tag] && known[pick.tag].container === 'single' && nodes.length > 1;
      const lines = (pad) => nodes.map((n, i) => pad + '<' + n.tag + (op.childAttrs && op.childAttrs[i] && op.childAttrs[i]['Grid.Row'] ? ' Grid.Row="' + op.childAttrs[i]['Grid.Row'] + '"' : '') + ' ... />').join('\n');
      code.textContent = '<' + pick.tag + attrs + '>\n' + (holdsOne ? '    <StackPanel Spacing="8">\n' + lines('        ') + '\n    </StackPanel>' : lines('    ')) + '\n</' + pick.tag + '>';
    };
    const drawList = () => {
      list.textContent = '';
      const items = shown();
      if (!items.includes(pick)) pick = items[0] || null;
      for (const p of items) {
        const row = el('button', 'wrap-item' + (p === pick ? ' on' : ''));
        row.type = 'button';
        row.dataset.id = p.id;
        row.setAttribute('role', 'option');
        row.setAttribute('aria-selected', p === pick ? 'true' : 'false');
        row.appendChild(el('span', 'wrap-item-name', p.label));
        row.appendChild(el('span', 'wrap-item-tag', p.tag));
        row.title = p.desc;
        row.addEventListener('click', () => { pick = p; drawList(); drawSide(); });
        row.addEventListener('dblclick', () => { pick = p; submit(); });
        list.appendChild(row);
      }
      drawSide();
    };
    const submit = () => {
      if (!pick) return;
      sendOps([wrapOp(pick, nodes)]);
      close();
    };
    go.addEventListener('click', submit);
    search.addEventListener('input', () => { q = search.value; drawList(); });
    // arrows move through the list, Enter wraps, Escape closes
    wrap.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); close(); return; }
      if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') { e.preventDefault(); submit(); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const items = shown();
        const i = items.indexOf(pick);
        const n = items[Math.max(0, Math.min(items.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
        if (n && n !== pick) { pick = n; drawList(); const b = list.querySelector('.wrap-item.on'); if (b && e.target !== search) b.focus(); if (b && b.scrollIntoView) b.scrollIntoView({ block: 'nearest' }); }
        e.preventDefault();
      }
    });
    drawList();
    document.getElementById('app').appendChild(wrap);
    search.focus();
  }
  /** Takes a container away and keeps what is inside it in its place. */
  function unwrapControl(node) {
    if (!node || node === S.tree) return;
    if (!node.children.length) { toast(node.local + ' has nothing inside to keep.'); return; }
    sendOps([{ type: 'unwrap', path: node.path }]);
  }

  // ------------------------------------------------------------------ icon picker
  // ------------------------------------------------------------------ new form from a class
  const FORM_KIND_NAMES = { text: 'TextBox', multi: 'Multiline', password: 'Password', date: 'Date', time: 'Time', combo: 'ComboBox', number: 'Number', toggle: 'Toggle switch', check: 'CheckBox', readonly: 'Read-only' };
  /** The nodes the form would have, drawn by the canvas renderer, so the preview is the form and not a sketch. */
  function formPreviewTree(cols, title, rows, buttons) {
    const n = (local, attrs, children, text) => ({ local, tag: local, path: 'fm.' + Math.random().toString(36).slice(2, 7), attrs: attrs || {}, children: children || [], text: text || '' });
    const on = rows.filter((r) => r.on);
    const placed = [];
    let row = 0, col = 0;
    for (const r of on) {
      const wide = cols === 1 || r.span === 2;
      if (wide && col !== 0) { row++; col = 0; }
      placed.push({ r, row, col, wide });
      if (wide || col === 1) { row++; col = 0; } else col = 1;
    }
    const rowCount = Math.max(1, col === 0 ? row : row + 1);
    const control = (r) => {
      const ph = r.placeholder || '';
      switch (r.kind) {
        case 'multi': return n('TextBox', { PlaceholderText: ph, AcceptsReturn: 'True', TextWrapping: 'Wrap', Height: '88' });
        case 'password': return n('TextBox', { PlaceholderText: ph, PasswordChar: '*' });
        case 'date': return n('DatePicker');
        case 'time': return n('TimePicker');
        case 'combo': return n('ComboBox', { PlaceholderText: ph || 'Choose...', HorizontalAlignment: 'Stretch' });
        case 'number': return n('NumericUpDown', { Value: '0' });
        case 'toggle': return n('ToggleSwitch');
        case 'check': return n('CheckBox', { Content: r.label });
        case 'readonly': return n('TextBlock', { Text: 'value' });
        default: return n('TextBox', { PlaceholderText: ph });
      }
    };
    const cells = placed.map((p) => {
      const attrs = { 'Grid.Row': String(p.row), Spacing: '4' };
      if (cols === 2) { attrs['Grid.Column'] = String(p.col); if (p.wide) attrs['Grid.ColumnSpan'] = '2'; }
      const kids = p.r.kind === 'check' ? [] : [n('TextBlock', { Text: p.r.label + (p.r.required ? ' *' : '') })];
      return n('StackPanel', attrs, kids.concat([control(p.r)]));
    });
    const gridAttrs = { RowDefinitions: Array.from({ length: rowCount }, () => 'Auto').join(','), ColumnSpacing: '16', RowSpacing: '14' };
    if (cols === 2) gridAttrs.ColumnDefinitions = '*,*';
    const kids = [n('TextBlock', { Text: title, FontSize: '22', FontWeight: 'SemiBold' }), n('Grid', gridAttrs, cells)];
    if (buttons) kids.push(n('StackPanel', { Orientation: 'Horizontal', HorizontalAlignment: 'Right', Spacing: '8' }, [n('Button', { Content: 'Cancel' }), n('Button', { Content: 'Save' })]));
    return n('StackPanel', { Spacing: '20', Width: cols === 2 ? '460' : '300', Margin: '12' }, kids);
  }
  /**
   * "New form from a class": pick a C# class of the project and its properties become the fields of a new view. Each
   * field gets the control its type suggests (a bool is a switch, an enum a ComboBox, a date a DatePicker) and can be
   * changed, relabelled, marked required or given the full width. The host writes the AXAML bound to the class.
   */
  function openFormDialog() {
    closeResourceDialog();
    let models = S.formModels || null;
    let cur = null;
    let rows = [];
    let cols = 2;
    let title = '';
    let buttons = true;
    let q = '';
    let name = '';
    let nameTouched = false;
    const wrap = el('div', 'res-dialog-wrap form-dialog-wrap');
    const dlg = el('div', 'res-dialog form-dialog');
    dlg.setAttribute('role', 'dialog');
    dlg.setAttribute('aria-modal', 'true');
    dlg.setAttribute('aria-label', 'New form from a class');
    wrap.appendChild(dlg);
    const close = () => { S.formRefresh = null; wrap.remove(); };
    wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) close(); });
    const head = el('div', 'rd-head');
    const titles = el('div', 'rd-titles');
    titles.appendChild(el('div', 'rd-title', 'New form from a class'));
    titles.appendChild(el('div', 'rd-sub', 'Pick a class. Its properties become the fields, each with the control its type suggests.'));
    head.appendChild(titles);
    const x = el('button', 'rd-close', '×');
    x.setAttribute('aria-label', 'Close');
    x.addEventListener('click', close);
    head.appendChild(x);
    dlg.appendChild(head);
    const body = el('div', 'rd-body fm-body');
    const left = el('div', 'fm-left');
    const search = el('input', 'pg-input fm-search');
    search.type = 'search';
    search.placeholder = 'Search classes';
    search.setAttribute('aria-label', 'Search classes');
    const list = el('div', 'fm-models');
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', 'Classes');
    left.appendChild(search);
    left.appendChild(list);
    const mid = el('div', 'fm-mid');
    const opts = el('div', 'fm-opts');
    const fieldsHost = el('div', 'fm-fields');
    mid.appendChild(opts);
    mid.appendChild(fieldsHost);
    const side = el('div', 'rd-preview fm-preview');
    body.appendChild(left);
    body.appendChild(mid);
    body.appendChild(side);
    dlg.appendChild(body);
    const foot = el('div', 'rd-foot fm-foot');
    const nameWrap = el('label', 'fm-namewrap');
    nameWrap.appendChild(el('span', '', 'View name'));
    const nameIn = el('input', 'pg-input fm-name');
    nameIn.type = 'text';
    nameIn.spellcheck = false;
    nameWrap.appendChild(nameIn);
    const formFolder = folderPicker('(beside this page)', '');
    formFolder.wrap.classList.add('fp-inline');
    nameWrap.appendChild(formFolder.wrap);
    const warn = el('span', 'fm-warn');
    const cancel = el('button', 'pg-btn', 'Cancel');
    cancel.addEventListener('click', close);
    const go = el('button', 'pg-btn rd-create fm-create', 'Create form');
    foot.appendChild(nameWrap);
    foot.appendChild(warn);
    foot.appendChild(cancel);
    foot.appendChild(go);
    dlg.appendChild(foot);

    const pageNames = () => new Set(((S.pages && S.pages.items) || []).map((p) => p.name));
    const uniqueName = (base) => { const used = pageNames(); let n = base, i = 2; while (used.has(n)) n = base + i++; return n; };
    const nameProblem = () => {
      { const kp = csNameProblem(name, 'Profile'); if (kp) return kp; }
      if (pageNames().has(name)) return name + '.axaml already exists.';
      return '';
    };
    const chosen = () => rows.filter((r) => r.on);
    const validate = () => {
      const p = cur ? (chosen().length ? nameProblem() : 'Pick at least one property.') : 'Pick a class.';
      warn.textContent = p;
      go.disabled = !!p;
    };
    const drawPreview = () => {
      side.textContent = '';
      if (!cur || !chosen().length) { side.appendChild(el('div', 'class-none', cur ? 'Turn on at least one property.' : 'Pick a class to see the form.')); return; }
      const stage = el('div', 'class-stage wrap-stage fm-stage');
      try { stage.appendChild(renderNode(formPreviewTree(cols, title || (cur ? cur.name : ''), rows, buttons), 'single')); }
      catch (err) { stage.appendChild(el('div', 'class-none', 'No preview.')); }
      side.appendChild(stage);
      side.appendChild(el('span', 'rd-preview-label', chosen().length + ' of ' + rows.length + ' properties, ' + (cols === 2 ? 'two columns' : 'one column')));
    };
    const drawOpts = () => {
      opts.textContent = '';
      if (!cur) return;
      const t = el('label', 'fm-opt fm-opt-title');
      t.appendChild(el('span', '', 'Form title'));
      const ti = el('input', 'pg-input fm-title');
      ti.type = 'text';
      ti.value = title;
      ti.addEventListener('input', () => { title = ti.value; drawPreview(); });
      t.appendChild(ti);
      opts.appendChild(t);
      const seg = el('div', 'nav-seg fm-cols');
      for (const [n, text] of [[1, '1 column'], [2, '2 columns']]) {
        const b = el('button', 'nav-seg-btn' + (cols === n ? ' on' : ''), text);
        b.type = 'button';
        b.dataset.cols = String(n);
        b.addEventListener('click', () => { cols = n; drawOpts(); drawFields(); drawPreview(); });
        seg.appendChild(b);
      }
      opts.appendChild(seg);
      const bl = el('label', 'fm-opt fm-check');
      const bc = el('input');
      bc.type = 'checkbox';
      bc.className = 'fm-buttons';
      bc.checked = buttons;
      bc.addEventListener('change', () => { buttons = bc.checked; drawPreview(); });
      bl.appendChild(bc);
      bl.appendChild(el('span', '', 'Cancel and Save buttons'));
      opts.appendChild(bl);
    };
    const drawFields = () => {
      fieldsHost.textContent = '';
      if (!cur) { fieldsHost.appendChild(el('div', 'class-none', models ? '' : 'Reading the project...')); return; }
      const hd = el('div', 'fm-row fm-head');
      const all = el('input');
      all.type = 'checkbox';
      all.className = 'fm-all';
      all.setAttribute('aria-label', 'Use all properties');
      all.checked = rows.every((r) => r.on);
      all.addEventListener('change', () => { rows.forEach((r) => { r.on = all.checked; }); drawFields(); drawPreview(); validate(); });
      hd.appendChild(all);
      for (const h of ['Property', 'Label', 'Control', 'Req.', cols === 2 ? 'Width' : '']) hd.appendChild(el('span', '', h));
      fieldsHost.appendChild(hd);
      rows.forEach((r) => {
        const row = el('div', 'fm-row' + (r.on ? '' : ' off'));
        row.dataset.member = r.member;
        const on = el('input');
        on.type = 'checkbox';
        on.className = 'fm-on';
        on.checked = r.on;
        on.setAttribute('aria-label', 'Use ' + r.member);
        on.addEventListener('change', () => { r.on = on.checked; row.classList.toggle('off', !r.on); all.checked = rows.every((z) => z.on); drawPreview(); validate(); });
        row.appendChild(on);
        const nm = el('span', 'fm-member');
        nm.appendChild(el('span', 'fm-mname', r.member));
        nm.appendChild(el('span', 'fm-mtype', r.type));
        row.appendChild(nm);
        const lab = el('input', 'pg-input fm-label');
        lab.type = 'text';
        lab.value = r.label;
        lab.setAttribute('aria-label', 'Label of ' + r.member);
        lab.addEventListener('input', () => { r.label = lab.value; drawPreview(); });
        row.appendChild(lab);
        const kind = el('select', 'pg-input fm-kind');
        kind.setAttribute('aria-label', 'Control of ' + r.member);
        for (const k of r.kinds) { const o = el('option', '', FORM_KIND_NAMES[k] || k); o.value = k; if (k === r.kind) o.selected = true; kind.appendChild(o); }
        kind.addEventListener('change', () => { r.kind = kind.value; if (r.kind === 'multi') r.span = 2; drawFields(); drawPreview(); });
        row.appendChild(kind);
        const req = el('input');
        req.type = 'checkbox';
        req.className = 'fm-req';
        req.checked = r.required;
        req.disabled = r.kind === 'readonly';
        req.setAttribute('aria-label', r.member + ' is required');
        req.addEventListener('change', () => { r.required = req.checked; drawPreview(); });
        row.appendChild(req);
        if (cols === 2) {
          const sp = el('select', 'pg-input fm-span');
          sp.setAttribute('aria-label', 'Width of ' + r.member);
          for (const [v, t] of [[1, 'Half'], [2, 'Full']]) { const o = el('option', '', t); o.value = String(v); if (r.span === v) o.selected = true; sp.appendChild(o); }
          sp.addEventListener('change', () => { r.span = Number(sp.value); drawPreview(); });
          row.appendChild(sp);
        } else row.appendChild(el('span'));
        fieldsHost.appendChild(row);
      });
      const skipped = cur.skipped || [];
      if (skipped.length) fieldsHost.appendChild(el('div', 'fm-skipped', 'Not in the form: ' + skipped.join(', ') + ' (lists and other classes need their own controls).'));
    };
    const pick = (m) => {
      cur = m;
      rows = m.fields.map((f) => Object.assign({}, f, { on: true }));
      title = m.name.replace(/([a-z0-9])([A-Z])/g, '$1 $2');
      if (!nameTouched) { name = uniqueName(m.name + 'Form'); nameIn.value = name; }
      drawList();
      drawOpts();
      drawFields();
      drawPreview();
      validate();
    };
    const drawList = () => {
      list.textContent = '';
      if (!models) { list.appendChild(el('div', 'class-none', 'Reading the project...')); return; }
      const s = q.trim().toLowerCase();
      const shown = models.filter((m) => !s || m.name.toLowerCase().includes(s) || (m.ns || '').toLowerCase().includes(s));
      if (!models.length) { list.appendChild(el('div', 'class-none', 'No class with editable properties found in the .cs files of this project.')); return; }
      if (!shown.length) { list.appendChild(el('div', 'class-none', 'No class matches "' + q + '".')); return; }
      for (const m of shown) {
        const isCur = !!cur && m.name === cur.name && m.ns === cur.ns;
        const b = el('button', 'fm-model' + (isCur ? ' on' : ''));
        b.type = 'button';
        b.dataset.name = m.name;
        b.setAttribute('role', 'option');
        b.setAttribute('aria-selected', isCur ? 'true' : 'false');
        b.appendChild(el('span', 'fm-model-name', m.name));
        b.appendChild(el('span', 'fm-model-meta', m.fields.length + (m.fields.length === 1 ? ' field' : ' fields') + (m.ns ? ' · ' + m.ns : '')));
        b.addEventListener('click', () => pick(m));
        list.appendChild(b);
      }
    };
    const submit = () => {
      if (go.disabled) return;
      const fields = chosen().map((r) => ({ member: r.member, label: r.label.trim() || r.member, kind: r.kind, required: r.required, span: r.span, placeholder: r.placeholder || '' }));
      if (formFolder.problem()) return;
      const msg = { type: 'createForm', model: { name: cur.name, ns: cur.ns }, folder: formFolder.value(), name, title: title.trim(), columns: cols, buttons, fields };
      close();
      bridge.send(msg);
    };
    go.addEventListener('click', submit);
    nameIn.addEventListener('input', () => { name = nameIn.value.trim(); nameTouched = true; validate(); });
    search.addEventListener('input', () => { q = search.value; drawList(); });
    wrap.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); close(); return; }
      if (e.key === 'Enter' && e.target === nameIn) { e.preventDefault(); submit(); }
    });
    S.formRefresh = () => {
      models = S.formModels;
      drawList();
      if (models && models.length && !cur) pick(models[0]); else { drawFields(); validate(); }
    };
    drawList();
    drawOpts();
    drawFields();
    drawPreview();
    validate();
    document.getElementById('app').appendChild(wrap);
    // cached classes show at once; the project is read again in case they changed
    if (models) S.formRefresh();
    bridge.send({ type: 'loadFormModels' });
    search.focus();
  }

  /** The types a property of a new model can have. */
  const CC_TYPES = ['string', 'int', 'bool', 'DateTime', 'decimal'];

  /** What a property is drawn as in the starting layout of a control. */
  function ccShape(type) {
    const t = String(type).replace(/\?$/, '').replace(/^System\./, '');
    if (t === 'string') return 'string';
    if (t === 'bool' || t === 'Boolean') return 'bool';
    if (/^DateTime(Offset)?$/.test(t)) return 'date';
    if (/^(decimal|double|float)$/.test(t)) return 'money';
    return 'other';
  }
  function ccLabel(member) {
    const h = member.replace(/^Is(?=[A-Z])/, '').replace(/([a-z0-9])([A-Z])/g, '$1 $2');
    return h.charAt(0).toUpperCase() + h.slice(1).toLowerCase();
  }

  /** New user control: a name, and the model it shows (a new class, a class of the project, or none). */
  function openControlDialog() {
    closeResourceDialog();
    const IDENT = { test: (n) => !csNameProblem(n) };
    const used = new Set(((S.pages && S.pages.items) || []).map((p) => p.name));
    let models = S.formModels || null;
    let name = 'MyControl';
    for (let i = 2; used.has(name); i++) name = 'MyControl' + i;
    let modelName = name + 'Model';
    let modelTouched = false;
    let mode = 'none';
    let obs = true;
    let existing = null;
    let nextId = 4;
    let props = [{ id: 1, name: 'Title', type: 'string' }, { id: 2, name: 'Description', type: 'string' }, { id: 3, name: 'IsCompleted', type: 'bool' }];

    const wrap = el('div', 'res-dialog-wrap form-dialog-wrap');
    const dlg = el('div', 'res-dialog form-dialog cc-dialog');
    dlg.setAttribute('role', 'dialog');
    dlg.setAttribute('aria-modal', 'true');
    dlg.setAttribute('aria-label', 'New user control');
    wrap.appendChild(dlg);
    const close = () => { S.formRefresh = null; wrap.remove(); };
    wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) close(); });
    const head = el('div', 'rd-head');
    const titles = el('div', 'rd-titles');
    titles.appendChild(el('div', 'rd-title', 'New user control'));
    titles.appendChild(el('div', 'rd-sub', 'A reusable piece of UI. Give it a model and its properties become bindings you can drop onto the canvas.'));
    head.appendChild(titles);
    const x = el('button', 'rd-close', '×');
    x.setAttribute('aria-label', 'Close');
    x.addEventListener('click', close);
    head.appendChild(x);
    dlg.appendChild(head);

    const body = el('div', 'rd-body cc-body');
    const left = el('div', 'cc-left');
    const right = el('div', 'rd-preview cc-right');
    body.appendChild(left);
    body.appendChild(right);
    dlg.appendChild(body);

    // the name
    const nameBox = el('div', 'cc-field');
    const nameLabel = el('label', 'cc-label', 'Control name');
    nameLabel.htmlFor = 'cc-name';
    const nameIn = el('input', 'pg-input cc-name');
    nameIn.id = 'cc-name';
    nameIn.type = 'text';
    nameIn.spellcheck = false;
    nameIn.value = name;
    const hint = el('div', 'cc-hint');
    nameBox.appendChild(nameLabel);
    nameBox.appendChild(nameIn);
    nameBox.appendChild(hint);
    left.appendChild(nameBox);
    const folderBox = el('div', 'cc-field');
    const folderPick = folderPicker('(beside this page)', '');
    folderBox.appendChild(folderPick.wrap);
    left.appendChild(folderBox);

    // the model
    const modelBox = el('div', 'cc-field');
    modelBox.appendChild(el('div', 'cc-label', 'Model'));
    modelBox.appendChild(el('div', 'cc-hint', 'The class the control shows. It becomes the control\'s DataContext.'));
    const seg = el('div', 'nav-seg cc-modes');
    const modeBtns = {};
    for (const [k, text] of [['none', 'No model'], ['new', 'New class'], ['existing', 'Existing class']]) {
      const b = el('button', 'nav-seg-btn', text);
      b.type = 'button';
      b.dataset.mode = k;
      b.addEventListener('click', () => { mode = k; if (k === 'existing' && !existing && models && models.length) existing = models[0]; drawAll(); });
      seg.appendChild(b);
      modeBtns[k] = b;
    }
    modelBox.appendChild(seg);
    const modelHost = el('div', 'cc-model');
    modelBox.appendChild(modelHost);
    left.appendChild(modelBox);

    const foot = el('div', 'rd-foot fm-foot');
    const warn = el('span', 'fm-warn cc-warn');
    const cancel = el('button', 'pg-btn', 'Cancel');
    cancel.addEventListener('click', close);
    const go = el('button', 'pg-btn rd-create cc-create', 'Create control');
    foot.appendChild(warn);
    foot.appendChild(cancel);
    foot.appendChild(go);
    dlg.appendChild(foot);

    const curProps = () => (mode === 'new' ? props.map((p) => ({ name: p.name, type: p.type })) : mode === 'existing' && existing ? existing.fields.map((f) => ({ name: f.member, type: f.type })) : []);
    const curModel = () => (mode === 'new' ? modelName : mode === 'existing' && existing ? existing.name : '');
    const problem = () => {
      if (!IDENT.test(name)) return 'Use a valid C# class name for the control.';
      if (used.has(name)) return name + '.axaml already exists.';
      if (mode === 'none') return '';
      if (mode === 'existing') return existing ? '' : (models && !models.length ? 'No class with properties found in this project.' : 'Pick a class.');
      if (!IDENT.test(modelName)) return 'Use a valid C# class name for the model.';
      if (modelName === name) return 'The model and the control need different names.';
      if ((models || []).some((m) => m.name === modelName)) return modelName + ' already exists in the project.';
      const seen = new Set();
      for (const p of props) {
        if (!IDENT.test(p.name)) return '"' + p.name + '" is not a valid property name.';
        if (p.name === modelName) return 'A property cannot have the name of its class.';
        if (seen.has(p.name)) return p.name + ' is listed twice.';
        seen.add(p.name);
      }
      return '';
    };
    const validate = () => {
      const p = problem();
      warn.textContent = p;
      go.disabled = !!p;
      hint.textContent = 'Creates ' + name + '.axaml and ' + name + '.axaml.cs beside this page.';
    };

    const drawModel = () => {
      modelHost.textContent = '';
      for (const k of Object.keys(modeBtns)) { modeBtns[k].classList.toggle('on', k === mode); modeBtns[k].setAttribute('aria-pressed', k === mode ? 'true' : 'false'); }
      if (mode === 'none') {
        modelHost.appendChild(el('div', 'cc-note', 'No model. The control is plain layout, and bindings can be added later.'));
        return;
      }
      if (mode === 'existing') {
        modelHost.appendChild(el('div', 'cc-hint', 'Classes found in this project'));
        if (!models) { modelHost.appendChild(el('div', 'cc-note', 'Reading the project...')); return; }
        if (!models.length) { modelHost.appendChild(el('div', 'cc-note', 'No class with editable properties found in the .cs files of this project.')); return; }
        const list = el('div', 'fm-models cc-models');
        list.setAttribute('role', 'listbox');
        for (const m of models) {
          const on = !!existing && existing.name === m.name && existing.ns === m.ns;
          const b = el('button', 'fm-model' + (on ? ' on' : ''));
          b.type = 'button';
          b.dataset.name = m.name;
          b.setAttribute('role', 'option');
          b.setAttribute('aria-selected', on ? 'true' : 'false');
          b.appendChild(el('span', 'fm-model-name', m.name));
          b.appendChild(el('span', 'fm-model-meta', m.fields.length + (m.fields.length === 1 ? ' property' : ' properties') + (m.ns ? ' · ' + m.ns : '')));
          b.addEventListener('click', () => { existing = m; drawAll(); });
          list.appendChild(b);
        }
        modelHost.appendChild(list);
        return;
      }
      const top = el('div', 'cc-modelrow');
      const mw = el('label', 'cc-modelname');
      mw.appendChild(el('span', 'cc-hint', 'Class name'));
      const mi = el('input', 'pg-input cc-mname');
      mi.type = 'text';
      mi.spellcheck = false;
      mi.value = modelName;
      mi.addEventListener('input', () => { modelName = mi.value.trim(); modelTouched = true; drawRight(); validate(); });
      mw.appendChild(mi);
      top.appendChild(mw);
      const ow = el('label', 'cc-obs');
      const oc = el('input');
      oc.type = 'checkbox';
      oc.className = 'cc-obs-box';
      oc.checked = obs;
      oc.addEventListener('change', () => { obs = oc.checked; drawRight(); });
      ow.appendChild(oc);
      ow.appendChild(el('span', '', 'Update the UI when it changes'));
      top.appendChild(ow);
      modelHost.appendChild(top);
      const table = el('div', 'cc-props');
      const hd = el('div', 'cc-prop cc-prop-head');
      hd.appendChild(el('span', '', 'Property'));
      hd.appendChild(el('span', '', 'Type'));
      hd.appendChild(el('span'));
      table.appendChild(hd);
      for (const p of props) {
        const row = el('div', 'cc-prop');
        const ni = el('input', 'pg-input cc-pname');
        ni.type = 'text';
        ni.spellcheck = false;
        ni.value = p.name;
        ni.setAttribute('aria-label', 'Property name');
        ni.addEventListener('input', () => { p.name = ni.value.trim(); drawRight(); validate(); });
        const ty = el('select', 'pg-input cc-ptype');
        ty.setAttribute('aria-label', 'Type of ' + p.name);
        for (const t of CC_TYPES) { const o = el('option', '', t); o.value = t; if (t === p.type) o.selected = true; ty.appendChild(o); }
        ty.addEventListener('change', () => { p.type = ty.value; drawRight(); });
        const rm = el('button', 'cc-remove', '×');
        rm.type = 'button';
        rm.setAttribute('aria-label', 'Remove ' + p.name);
        rm.addEventListener('click', () => { props = props.filter((q) => q !== p); drawAll(); });
        row.appendChild(ni);
        row.appendChild(ty);
        row.appendChild(rm);
        table.appendChild(row);
      }
      const add = el('button', 'cc-add', '+ Add property');
      add.type = 'button';
      add.addEventListener('click', () => {
        props.push({ id: nextId, name: 'Property' + nextId, type: 'string' });
        nextId++;
        drawAll();
        const ins = modelHost.querySelectorAll('.cc-pname');
        if (ins.length) { const last = ins[ins.length - 1]; last.focus(); last.select(); }
      });
      table.appendChild(add);
      modelHost.appendChild(table);
    };

    const drawRight = () => {
      right.textContent = '';
      const pr = curProps().filter((p) => p.name);
      right.appendChild(el('div', 'cc-label', 'Starting layout'));
      const card = el('div', 'cc-card');
      let titled = false;
      for (const p of pr) {
        const shape = ccShape(p.type);
        const row = el('div', 'cc-crow');
        let cell;
        if (shape === 'string' && !titled) { titled = true; cell = el('span', 'cc-c-title', 'Sample ' + ccLabel(p.name).toLowerCase()); }
        else if (shape === 'string') cell = el('span', 'cc-c-text', 'Sample ' + ccLabel(p.name).toLowerCase());
        else if (shape === 'bool') { cell = el('span', 'cc-c-bool'); cell.appendChild(el('span', 'cc-switch')); cell.appendChild(el('span', '', ccLabel(p.name))); }
        else cell = el('span', 'cc-c-other', shape === 'date' ? 'Dec 20, 2026' : shape === 'money' ? '120.00' : '3');
        row.appendChild(cell);
        row.appendChild(el('span', 'cc-bind', '{Binding ' + p.name + '}'));
        card.appendChild(row);
      }
      if (!pr.length) card.appendChild(el('div', 'cc-note', mode === 'none' ? 'Empty. Add controls from the toolbox.' : 'Add a property to see it here.'));
      right.appendChild(card);
      right.appendChild(el('div', 'cc-hint', 'One control per property, picked from its type. Change any of it in the designer afterwards.'));

      right.appendChild(el('div', 'cc-label cc-gap', 'Files'));
      const files = [[name + '.axaml', 'The layout'], [name + '.axaml.cs', 'Code behind']];
      if (mode === 'new') files.push([modelName + '.cs', 'The model class']);
      for (const [f, note] of files) {
        const r = el('div', 'cc-file');
        r.appendChild(el('span', 'cc-file-name', f));
        r.appendChild(el('span', 'cc-hint', note));
        right.appendChild(r);
      }

      right.appendChild(el('div', 'cc-label cc-gap', mode === 'new' ? 'The model' : 'Header of ' + name + '.axaml'));
      const lines = [];
      if (mode === 'new') {
        lines.push('public class ' + modelName + (obs ? ' : INotifyPropertyChanged' : ''), '{');
        for (const p of pr) lines.push('    public ' + p.type + ' ' + p.name + (obs ? ' { get; set; }  // raises PropertyChanged' : ' { get; set; }'));
        lines.push('}');
      } else if (mode === 'existing' && existing) {
        lines.push('<UserControl x:Class="…' + name + '"', '             xmlns:models="using:' + existing.ns + '"', '             x:DataType="models:' + existing.name + '">');
      } else {
        lines.push('<UserControl x:Class="…' + name + '">', '    <!-- no x:DataType, no bindings -->');
      }
      const code = el('div', 'cc-code');
      for (const l of lines) code.appendChild(el('div', 'cc-code-line', l));
      right.appendChild(code);
    };

    const drawAll = () => { drawModel(); drawRight(); validate(); };

    const submit = () => {
      if (go.disabled) return;
      const m = mode === 'existing' && existing ? { mode, name: existing.name, ns: existing.ns } : { mode, name: mode === 'new' ? modelName : '', ns: '' };
      if (mode === 'new') { m.observable = obs; m.props = props.map((p) => ({ name: p.name, type: p.type })); }
      close();
      if (folderPick.problem()) return;
      bridge.send({ type: 'createControl', name, folder: folderPick.value(), model: m });
    };
    go.addEventListener('click', submit);
    nameIn.addEventListener('input', () => {
      name = nameIn.value.trim();
      if (!modelTouched) { modelName = name + 'Model'; const mi = modelHost.querySelector('.cc-mname'); if (mi) mi.value = modelName; }
      drawRight();
      validate();
    });
    wrap.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); close(); return; }
      if (e.key === 'Enter' && e.target === nameIn) { e.preventDefault(); submit(); }
    });
    S.formRefresh = () => {
      models = S.formModels;
      // the list may have changed since it was cached: keep the pick only if that class is still there
      if (existing) existing = (models || []).find((m) => m.name === existing.name && m.ns === existing.ns) || (models || []).find((m) => m.name === existing.name) || null;
      if (mode === 'existing' && !existing && models && models.length) existing = models[0];
      drawAll();
    };
    drawAll();
    document.getElementById('app').appendChild(wrap);
    // the classes of the project are needed to pick one, and to avoid a name that is taken
    if (models) S.formRefresh();
    bridge.send({ type: 'loadFormModels' });
    nameIn.focus();
    nameIn.select();
  }

  /** The rules for a folder path, the same the host checks. */
  function folderProblemJs(f) {
    if (!f) return '';
    const segs = f.split('/');
    if (segs.length > 6) return 'Use at most 6 folder levels.';
    for (const x of segs) {
      if (!/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(x)) return '"' + x + '" is not a folder name. Use letters, digits and underscores, such as Navigation.';
      if (/^(bin|obj|node_modules|Properties)$/i.test(x)) return x + ' is a build folder. Pick another name.';
    }
    return '';
  }
  /** The namespace .NET gives a file in the folder: the root namespace and one part per folder. */
  const folderNsJs = (f) => ((S.rootNs || 'App') + (f ? '.' + f.split('/').map((x) => x.replace(/[^A-Za-z0-9_]/g, '_').replace(/^(\d)/, '_$1')).join('.') : ''));
  /**
   * A folder chooser: a dropdown of the project's folders, with a way to type a new (nested) one, such as Models/Navigation.
   * blank is the label of the empty choice. Returns { wrap, value(), problem(), onChange(fn) }.
   */
  function folderPicker(blank, initial) {
    const wrap = el('div', 'fp');
    wrap.appendChild(el('div', 'cc-label', 'Folder'));
    const row = el('div', 'fp-row');
    const sel = el('select', 'pg-input fp-sel');
    sel.setAttribute('aria-label', 'Folder');
    const fresh = el('input', 'pg-input fp-new');
    fresh.type = 'text';
    fresh.placeholder = 'New folder, such as Models/Navigation';
    fresh.setAttribute('aria-label', 'New folder');
    fresh.hidden = true;
    const note = el('div', 'cc-hint fp-ns');
    const fill = () => {
      const keep = sel.value;
      sel.textContent = '';
      const folders = (S.projectFolders || ['']).filter((f) => f !== '');
      const o0 = el('option', '', blank); o0.value = ''; sel.appendChild(o0);
      folders.forEach((f) => { const o = el('option', '', f); o.value = f; sel.appendChild(o); });
      const on = el('option', '', 'New folder...'); on.value = '__new'; sel.appendChild(on);
      sel.value = [...sel.options].some((o) => o.value === keep) ? keep : (initial && folders.includes(initial) ? initial : '');
    };
    const cur = () => (sel.value === '__new' ? fresh.value.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '') : sel.value);
    const listeners = [];
    const refresh = () => {
      fresh.hidden = sel.value !== '__new';
      const p = folderProblemJs(cur());
      fresh.classList.toggle('bad', !!p);
      note.textContent = p || ((cur() || blank === '(project folder)') ? 'Namespace: ' + folderNsJs(cur()) : 'Written beside this page, in its namespace.');
      note.classList.toggle('cs-err', !!p);
      listeners.forEach((fn) => fn());
    };
    sel.addEventListener('change', () => { refresh(); if (!fresh.hidden) fresh.focus(); });
    fresh.addEventListener('input', refresh);
    fill();
    row.appendChild(sel);
    row.appendChild(fresh);
    wrap.appendChild(row);
    wrap.appendChild(note);
    refresh();
    return { wrap, value: cur, problem: () => folderProblemJs(cur()), onChange: (fn) => listeners.push(fn), refill: () => { fill(); refresh(); } };
  }

  /** Create class: a plain item class (such as NavItem) in a folder of the project, with the properties it starts with. */
  function openModelClassDialog() {
    document.querySelectorAll('.mc-dialog-wrap').forEach((w) => w.remove());
    const wrap = el('div', 'res-dialog-wrap mc-dialog-wrap');
    const dlg = el('div', 'res-dialog cc-dialog mc-dialog');
    dlg.setAttribute('role', 'dialog');
    dlg.setAttribute('aria-modal', 'true');
    dlg.setAttribute('aria-label', 'Create class');
    wrap.appendChild(dlg);
    const close = () => wrap.remove();
    wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) close(); });
    wrap.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
    const head = el('div', 'rd-head');
    const titles = el('div', 'rd-titles');
    titles.appendChild(el('div', 'rd-title', 'Create class'));
    titles.appendChild(el('div', 'rd-sub', 'A plain class for your data, such as NavItem. It is written in the folder you pick, in that folder\'s namespace.'));
    head.appendChild(titles);
    const x = el('button', 'rd-close', '\u00d7'); x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.addEventListener('click', close);
    head.appendChild(x);
    dlg.appendChild(head);
    const body = el('div', 'cc-left');
    const nameBox = el('div', 'cc-field');
    nameBox.appendChild(el('label', 'cc-label', 'Class name'));
    const name = el('input', 'pg-input'); name.type = 'text'; name.spellcheck = false; name.placeholder = 'NavItem';
    name.setAttribute('aria-label', 'Class name');
    nameBox.appendChild(name);
    const msg = el('div', 'cs-err'); msg.hidden = true;
    nameBox.appendChild(msg);
    body.appendChild(nameBox);
    const fp = folderPicker('(project folder)', '');
    const fpBox = el('div', 'cc-field'); fpBox.appendChild(fp.wrap);
    body.appendChild(fpBox);
    const propBox = el('div', 'cc-field');
    propBox.appendChild(el('div', 'cc-label', 'Properties'));
    const rows = [];
    const list = el('div', 'mc-props');
    list.setAttribute('role', 'list');
    const addRow = (n, t) => {
      const r = { name: n || '', type: t || 'string' };
      const row = el('div', 'mc-prop');
      row.setAttribute('role', 'listitem');
      const ni = el('input', 'pg-input mc-prop-name'); ni.type = 'text'; ni.spellcheck = false; ni.placeholder = 'Name, such as Title'; ni.value = r.name;
      ni.setAttribute('aria-label', 'Property name');
      const ty = el('select', 'pg-input mc-prop-type'); ty.setAttribute('aria-label', 'Property type');
      for (const t2 of CC_TYPES) { const o = el('option', '', t2); o.value = t2; ty.appendChild(o); }
      ty.value = r.type;
      const rm = el('button', 'qe-x', '\u00d7'); rm.type = 'button'; rm.title = 'Remove this property'; rm.setAttribute('aria-label', 'Remove property');
      ni.addEventListener('input', () => { r.name = ni.value.trim(); check(); });
      ty.addEventListener('change', () => { r.type = ty.value; });
      rm.addEventListener('click', () => { rows.splice(rows.indexOf(r), 1); row.remove(); check(); });
      ni.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addRow().input.focus(); } });
      row.appendChild(ni); row.appendChild(ty); row.appendChild(rm);
      list.appendChild(row);
      rows.push(r);
      r.input = ni;
      return r;
    };
    propBox.appendChild(list);
    const addBtn = el('button', 'pg-btn mc-add', '+ Add property'); addBtn.type = 'button';
    addBtn.addEventListener('click', () => { addRow().input.focus(); check(); });
    propBox.appendChild(addBtn);
    body.appendChild(propBox);
    addRow('Title', 'string');
    addRow('Icon', 'string');
    dlg.appendChild(body);
    const foot = el('div', 'rd-foot');
    const cancel = el('button', 'pg-btn', 'Cancel'); cancel.type = 'button'; cancel.addEventListener('click', close);
    const go = el('button', 'pg-btn rd-create', 'Create class'); go.type = 'button';
    foot.appendChild(cancel); foot.appendChild(go);
    dlg.appendChild(foot);
    const taken = (n) => Object.keys((S.bindables && S.bindables.types) || {}).includes(n) || (S.formModels || []).some((m) => m.name === n);
    const check = () => {
      const n = name.value.trim();
      let p = n ? csNameProblem(n, 'NavItem') : '';
      if (!p && n && taken(n)) p = n + ' is already a class in this project.';
      if (!p) p = fp.problem();
      if (!p) {
        const seen = new Set();
        for (const r of rows) {
          if (!r.name) continue;
          const q = csNameProblem(r.name, 'Title') || (seen.has(r.name) ? r.name + ' is on the list twice.' : '');
          seen.add(r.name);
          if (q) { p = q; break; }
        }
      }
      msg.hidden = !p || !n; msg.textContent = p;
      name.classList.toggle('bad', !!p && !!n);
      go.disabled = !n || !!p;
      return p;
    };
    name.addEventListener('input', check); fp.onChange(check);
    go.addEventListener('click', () => {
      if (check() || !name.value.trim()) return;
      bridge.send({ type: 'createModelClass', name: name.value.trim(), folder: fp.value(), props: rows.filter((r) => r.name).map((r) => ({ name: r.name, type: r.type })) });
      close();
    });
    check();
    document.getElementById('app').appendChild(wrap);
    name.focus();
  }

  /** An icon as an svg of its path data, drawn in the current text colour (the set is 24 by 24 Material Design). */
  function iconSvg(d, size) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', d);
    p.setAttribute('fill', 'currentColor');
    svg.appendChild(p);
    return svg;
  }
  const ICON_PAGE = 400;
  /** The icons that match what was typed: every word must be in the name or an alias, best matches first. */
  function searchIcons(q) {
    const rows = S.icons || [];
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return rows;
    if (!S.iconIndex || S.iconIndex.length !== rows.length) S.iconIndex = rows.map((r) => (r[0] + ' ' + (r[2] || '')).toLowerCase());
    const hits = [];
    for (let i = 0; i < rows.length; i++) {
      const hay = S.iconIndex[i];
      if (!words.every((w) => hay.includes(w))) continue;
      const name = rows[i][0].toLowerCase();
      hits.push({ row: rows[i], rank: name === words.join('') ? 0 : name.startsWith(words[0]) ? 1 : 2 });
    }
    return hits.sort((a, b) => a.rank - b.rank).map((h) => h.row);
  }
  /**
   * Browse every icon of the Material Design set Avalonia apps use (7,000+) and choose one. With onPick the choice is
   * handed back as path data (the Data of a PathIcon); without it the dialog adds a PathIcon of the chosen size.
   */
  function openIconPicker(current, onPick) {
    closeResourceDialog();
    let list = [];
    let shown = 0;
    let sel = null;
    let size = 24;
    const insert = typeof onPick !== 'function';
    const wrap = el('div', 'res-dialog-wrap icon-dialog-wrap');
    const dlg = el('div', 'res-dialog icon-dialog');
    dlg.setAttribute('role', 'dialog');
    dlg.setAttribute('aria-modal', 'true');
    dlg.setAttribute('aria-label', 'Icons');
    wrap.appendChild(dlg);
    const close = () => { S.iconRefresh = null; wrap.remove(); };
    wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) close(); });
    const head = el('div', 'rd-head');
    const titles = el('div', 'rd-titles');
    titles.appendChild(el('div', 'rd-title', 'Icons'));
    const sub = el('div', 'rd-sub', 'Loading icons...');
    titles.appendChild(sub);
    head.appendChild(titles);
    const x = el('button', 'rd-close', '\u00d7');
    x.setAttribute('aria-label', 'Close');
    x.addEventListener('click', close);
    head.appendChild(x);
    dlg.appendChild(head);
    const search = el('input', 'pg-input icon-search');
    search.type = 'search';
    search.placeholder = 'Search icons, such as home, arrow, trash or settings';
    search.setAttribute('aria-label', 'Search icons');
    dlg.appendChild(search);
    const body = el('div', 'rd-body icon-body');
    const grid = el('div', 'icon-grid');
    grid.setAttribute('role', 'listbox');
    grid.setAttribute('aria-label', 'Icons');
    const side = el('div', 'icon-side');
    body.appendChild(grid);
    body.appendChild(side);
    dlg.appendChild(body);
    const foot = el('div', 'rd-foot');
    const cancel = el('button', 'pg-btn', 'Cancel');
    cancel.addEventListener('click', close);
    const use = el('button', 'pg-btn rd-create icon-use', insert ? 'Add to page' : 'Use icon');
    foot.appendChild(cancel);
    foot.appendChild(use);
    dlg.appendChild(foot);

    const cells = () => grid.querySelectorAll('.icon-cell');
    const addPage = () => {
      const end = Math.min(list.length, shown + ICON_PAGE);
      for (let i = shown; i < end; i++) {
        const r = list[i];
        const b = el('button', 'icon-cell' + (r === sel ? ' on' : ''));
        b.type = 'button';
        b.tabIndex = -1;
        b.dataset.i = String(i);
        b.dataset.name = r[0];
        b.title = r[0];
        b.setAttribute('role', 'option');
        b.setAttribute('aria-label', r[0]);
        b.setAttribute('aria-selected', r === sel ? 'true' : 'false');
        b.appendChild(iconSvg(r[1], 22));
        b.addEventListener('click', () => choose(r));
        b.addEventListener('dblclick', () => { choose(r); submit(); });
        grid.appendChild(b);
      }
      shown = end;
    };
    const drawSide = () => {
      side.textContent = '';
      use.disabled = !sel;
      if (!sel) { side.appendChild(el('div', 'class-none', S.icons ? 'Pick an icon to see it at different sizes.' : '')); return; }
      const big = el('div', 'icon-big');
      big.appendChild(iconSvg(sel[1], 96));
      side.appendChild(big);
      side.appendChild(el('div', 'icon-name', sel[0]));
      if (sel[2]) side.appendChild(el('div', 'icon-alias', 'Also: ' + sel[2].split(' ').slice(0, 8).join(', ')));
      const sizes = el('div', 'icon-sizes');
      for (const s of [16, 24, 32, 48]) {
        const cell = el('div', 'icon-size' + (s === size ? ' on' : ''));
        cell.dataset.size = String(s);
        cell.title = 'Size ' + s;
        cell.appendChild(iconSvg(sel[1], s));
        cell.appendChild(el('span', '', String(s)));
        if (insert) cell.addEventListener('click', () => { size = s; drawSide(); });
        sizes.appendChild(cell);
      }
      side.appendChild(sizes);
      const code = el('pre', 'rd-code icon-code');
      code.textContent = insert ? '<PathIcon Width="' + size + '" Height="' + size + '"\n          Data="' + sel[1] + '" />' : 'Data="' + sel[1] + '"';
      side.appendChild(code);
    };
    const choose = (r) => {
      sel = r;
      cells().forEach((c) => { const on = c.dataset.name === r[0]; c.classList.toggle('on', on); c.setAttribute('aria-selected', on ? 'true' : 'false'); });
      drawSide();
    };
    const drawGrid = () => {
      grid.textContent = '';
      shown = 0;
      if (!S.icons) { grid.appendChild(el('div', 'class-none', 'Loading icons...')); return; }
      list = searchIcons(search.value);
      sub.textContent = list.length === S.icons.length ? S.icons.length.toLocaleString('en-US') + ' Material Design icons' : list.length.toLocaleString('en-US') + ' of ' + S.icons.length.toLocaleString('en-US') + ' icons';
      if (!list.length) { grid.appendChild(el('div', 'class-none', 'No icon matches "' + search.value + '".')); return; }
      addPage();
    };
    const submit = () => {
      if (!sel) return;
      const row = sel;
      const chosen = size;
      close();
      if (insert) addByDoubleClick('PathIcon', { Data: row[1], Width: String(chosen), Height: String(chosen) });
      else onPick(row[1]);
    };
    use.addEventListener('click', submit);
    grid.addEventListener('scroll', () => { if (shown < list.length && grid.scrollTop + grid.clientHeight >= grid.scrollHeight - 240) addPage(); });
    let timer = 0;
    search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(drawGrid, 80); });
    search.addEventListener('search', () => { clearTimeout(timer); drawGrid(); });
    // arrows move through the icons, Enter uses the chosen one, Escape closes
    wrap.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); close(); return; }
      if (e.key === 'Enter' && e.target !== cancel) { if (sel) { e.preventDefault(); submit(); } return; }
      const inField = e.target === search;
      const horiz = e.key === 'ArrowLeft' || e.key === 'ArrowRight';
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key) || (inField && horiz)) return;
      if (!list.length) return;
      const first = cells()[0];
      const cols = first && first.offsetWidth ? Math.max(1, Math.floor(grid.clientWidth / (first.offsetWidth + 4))) : 8;
      const at = sel ? list.indexOf(sel) : -1;
      const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' ? -cols : cols;
      const next = Math.max(0, Math.min(list.length - 1, at < 0 ? 0 : at + step));
      while (shown <= next) addPage();
      choose(list[next]);
      const c = grid.querySelector('.icon-cell[data-i="' + next + '"]');
      if (c && c.scrollIntoView) c.scrollIntoView({ block: 'nearest' });
      e.preventDefault();
    });
    S.iconRefresh = () => {
      if (current && S.icons) { const m = S.icons.find((r) => r[1] === current); if (m) sel = m; }
      drawGrid();
      if (sel) { const i = list.indexOf(sel); while (i >= shown && shown < list.length) addPage(); drawSide(); const c = grid.querySelector('.on'); if (c && c.scrollIntoView) c.scrollIntoView({ block: 'center' }); }
      else drawSide();
    };
    drawGrid();
    drawSide();
    document.getElementById('app').appendChild(wrap);
    if (S.icons) S.iconRefresh();
    else bridge.send({ type: 'loadIcons' });
    search.focus();
  }

  function editText(node, prop) {
    const cur = node.attrs[prop] !== undefined ? node.attrs[prop] : node.text;
    const input = $('#textedit');
    const e = elFor(node.path);
    const rc = e ? e.getBoundingClientRect() : { left: 100, top: 100, width: 120, height: 24 };
    input.style.left = rc.left + 'px';
    input.style.top = rc.top + 'px';
    input.style.width = Math.max(rc.width, 100) + 'px';
    input.style.height = Math.max(rc.height, 24) + 'px';
    input.value = cur || '';
    input.classList.add('show');
    input.focus();
    input.select();
    const done = (commit) => {
      input.classList.remove('show');
      input.onkeydown = input.onblur = null;
      if (commit && input.value !== cur) {
        if (node.attrs[prop] !== undefined || !node.text) setProps([node.path], { [prop]: input.value === '' ? null : input.value });
        else sendOps([{ type: 'setText', path: node.path, value: input.value }]);
      }
    };
    input.onkeydown = (k) => {
      if (k.key === 'Enter') { k.preventDefault(); done(true); }
      else if (k.key === 'Escape') { k.preventDefault(); done(false); }
      k.stopPropagation();
    };
    input.onblur = () => done(true);
  }

  // ------------------------------------------------------------------ toolbox
  /** A control the project defines itself (a UserControl or a control class), by element name, or null. */
  function projectControl(tag) {
    return (S.projectControls || []).find((c) => c.tag === tag) || null;
  }
  /** The toolbox sections: the project's own controls first, then the built in ones. */
  function toolboxSections() {
    const own = S.projectControls || [];
    const head = [{ section: 'Project', items: own.map((c) => ({ tag: c.tag, desc: c.desc + ' (' + c.ns + ')', project: true })).concat([{ tag: 'New control...', desc: 'Create a user control, with a model if you want one', create: true }]) }];
    return head.concat(S.catalog.toolbox);
  }
  /** The small drawing of a control on its toolbox tile (media/toolPreviews.js), or the one for the project's own. */
  function toolPreview(tag, own) {
    const all = window.TOOL_PREVIEWS || {};
    const svg = own ? window.TOOL_PREVIEW_CUSTOM : all[tag];
    const box = el('span', 'tb-prev');
    box.setAttribute('aria-hidden', 'true');
    // the drawings are the extension's own markup (no colors, no scripts): the theme colors them through classes
    if (svg) box.innerHTML = svg;
    else box.appendChild(el('span', 'tb-ico', tag[0]));
    return box;
  }
  function buildToolbox() {
    const host = $('#toolbox-list');
    host.textContent = '';
    const q = S.toolboxFilter.trim().toLowerCase();
    for (const sec of toolboxSections()) {
      const own = sec.section === 'Project';
      const secHit = !!q && (sec.section.toLowerCase().includes(q) || (own && 'your components custom controls from this project'.includes(q)));
      let items = sec.items.filter((i) => !q || secHit || i.tag.toLowerCase().includes(q) || i.desc.toLowerCase().includes(q));
      if (!items.length) continue;
      const sh = el('div', 'tb-section' + (own ? ' tb-own' : ''));
      const head = el('div', 'tb-head', own ? 'Your components' : sec.section);
      const body = el('div', 'tb-body');
      head.addEventListener('click', () => { sh.classList.toggle('closed'); });
      for (const it of items) {
        if (it.create) {
          const cc = el('button', 'tb-new tb-new-comp', '+ Create component');
          cc.type = 'button';
          cc.title = 'A reusable part with classes of its own and recorded states. Work in progress.';
          cc.addEventListener('click', () => bridge.send({ type: 'createComponent' }));
          body.appendChild(cc);
          const nb = el('button', 'tb-new', '+ ' + it.tag);
          nb.type = 'button';
          nb.title = it.desc;
          nb.addEventListener('click', () => openControlDialog());
          body.appendChild(nb);
          continue;
        }
        const row = el('div', 'tb-item' + (it.project ? ' tb-proj' : ''));
        row.draggable = true;
        row.title = it.desc;
        row.dataset.tag = it.tag;
        row.setAttribute('role', 'button');
        row.setAttribute('aria-label', it.tag + (it.project ? ', your component' : '') + '. Double-click or press Enter to add it.');
        row.appendChild(toolPreview(it.tag, !!it.project));
        row.appendChild(el('span', 'tb-name', it.tag));
        row.addEventListener('dragstart', (ev) => {
          ev.dataTransfer.setData('application/x-avalonia-tool', it.tag);
          ev.dataTransfer.setData('text/plain', it.tag);
          ev.dataTransfer.effectAllowed = 'copy';
        });
        row.addEventListener('dblclick', () => addByDoubleClick(it.tag));
        // right click (or the context menu key) shows what the control looks like
        row.tabIndex = 0;
        row.addEventListener('contextmenu', (ev) => { ev.preventDefault(); ev.stopPropagation(); openToolPeek(it.tag, row, ev.clientX, ev.clientY); });
        row.addEventListener('keydown', (ev) => {
          if (ev.key === 'ContextMenu' || (ev.shiftKey && ev.key === 'F10')) { ev.preventDefault(); const r = row.getBoundingClientRect(); openToolPeek(it.tag, row, r.right, r.top); }
          else if (ev.key === 'Enter') addByDoubleClick(it.tag);
        });
        body.appendChild(row);
      }
      sh.appendChild(head);
      sh.appendChild(body);
      host.appendChild(sh);
    }
    if (!host.children.length) host.appendChild(el('div', 'empty-note', 'No controls match.'));
  }

  /**
   * The toolbox preview card: the control drawn as it will look, its description, its states to try, and the two
   * things to do with it (add it to the page, or make a styled class for it). Closes on Escape or a click elsewhere.
   */
  function openToolPeek(tag, row, x, y) {
    closeToolPeek();
    const info = typeInfo(tag);
    const card = el('div', 'tool-peek');
    card.id = 'tool-peek';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', tag + ' preview');
    card.tabIndex = -1;
    const head = el('div', 'tp-head');
    head.appendChild(el('span', 'tp-name', tag));
    const x0 = el('button', 'rd-close', '×');
    x0.setAttribute('aria-label', 'Close');
    x0.addEventListener('click', () => closeToolPeek(true));
    head.appendChild(x0);
    card.appendChild(head);
    if (info && info.desc) card.appendChild(el('div', 'tp-desc', info.desc));
    const stageHost = el('div', 'tp-stage');
    card.appendChild(stageHost);
    const states = statesFor(tag);
    let state = 'normal';
    const chips = el('div', 'tp-states');
    chips.setAttribute('role', 'radiogroup');
    chips.setAttribute('aria-label', 'State');
    const draw = () => {
      stageHost.textContent = '';
      stageHost.appendChild(previewControl(tag, '', state));
      chips.querySelectorAll('.tp-state').forEach((b) => { const on = b.dataset.state === state; b.classList.toggle('on', on); b.setAttribute('aria-checked', on ? 'true' : 'false'); });
    };
    for (const [id, , label] of states) {
      const b = el('button', 'tp-state', label);
      b.type = 'button';
      b.dataset.state = id;
      b.setAttribute('role', 'radio');
      b.addEventListener('click', () => { state = id; draw(); });
      chips.appendChild(b);
    }
    if (states.length > 1) card.appendChild(chips);
    const acts = el('div', 'tp-actions');
    const add = el('button', 'pg-btn tp-add', 'Add to page');
    add.title = 'Add a ' + tag + ' to the selected panel';
    add.addEventListener('click', () => { closeToolPeek(); addByDoubleClick(tag); });
    const style = el('button', 'pg-btn tp-style', 'New styled class');
    style.title = 'Make a style class for ' + tag;
    style.addEventListener('click', () => { closeToolPeek(); openNewClassDialog({ type: tag }); });
    acts.appendChild(add);
    if (tag === 'PathIcon') {
      const icons = el('button', 'pg-btn tp-icons', 'Browse icons');
      icons.title = 'Choose from every icon and add it to the page';
      icons.addEventListener('click', () => { closeToolPeek(); openIconPicker(''); });
      acts.appendChild(icons);
    }
    if (!projectControl(tag)) acts.appendChild(style);
    card.appendChild(acts);
    card.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeToolPeek(true); } });
    document.getElementById('app').appendChild(card);
    draw();
    // beside the pointer, kept inside the window
    const w = card.offsetWidth || 300, h = card.offsetHeight || 260;
    const vw = window.innerWidth || 1000, vh = window.innerHeight || 800;
    card.style.left = Math.max(8, Math.min(x + 12, vw - w - 8)) + 'px';
    card.style.top = Math.max(8, Math.min(y - 20, vh - h - 8)) + 'px';
    card._from = row;
    setTimeout(() => document.addEventListener('mousedown', peekOutside, true), 0);
    card.focus();
  }
  function peekOutside(e) {
    const card = document.getElementById('tool-peek');
    if (card && !card.contains(e.target)) closeToolPeek();
  }
  function closeToolPeek(refocus) {
    document.removeEventListener('mousedown', peekOutside, true);
    const card = document.getElementById('tool-peek');
    if (!card) return;
    const from = card._from;
    card.remove();
    if (refocus && from && from.isConnected) from.focus();
  }

  // ------------------------------------------------------------------ properties panel
  const SKIP_ATTR = /^(xmlns(:.*)?|x:Class|x:Name|x:Key|x:DataType|x:CompileBindings|mc:Ignorable|d:.*|Design\..*)$/;

  /** The editor a property of a project control gets, from its C# type. */
  function kindForClr(type) {
    const t = String(type || '').replace(/\?$/, '').split('.').pop();
    if (t === 'bool') return 'bool';
    if (/^(int|long|short|byte|uint|ulong|float|double|decimal)$/.test(t)) return 'number';
    if (/^(IBrush|Brush|ISolidColorBrush|SolidColorBrush|Color)$/.test(t)) return 'color';
    if (t === 'Thickness') return 'thickness';
    if (t === 'CornerRadius') return 'corner';
    if (t === 'FontFamily') return 'font';
    return 'string';
  }

  function propsForNode(node) {
    const info = typeInfo(node.local);
    const list = info ? info.props.slice() : S.catalog.commonProps.slice();
    // the properties the project's own control registers (StyledProperty, DirectProperty) come first
    const own = !info ? projectControl(node.local) : null;
    if (own && own.props) {
      const mine = own.props.filter((p) => !list.some((x) => x.name === p.name)).map((p) => ({ name: p.name, kind: kindForClr(p.type), category: own.tag + ' properties', desc: 'Property of ' + own.tag + ' (' + p.type + ').' }));
      list.unshift(...mine);
    }
    const have = new Set(list.map((p) => p.name));
    const par = parentOf(node.path);
    const pk = par ? (par === S.tree ? 'single' : kindOf(par)) : 'single';
    const attached = S.catalog.attached[pk] || [];
    for (const a of attached) if (!have.has(a.name)) { list.push(a); have.add(a.name); }
    // existing attributes that the catalog does not know about
    const evNames = new Set(eventsForNode(node).map((e) => e.name));
    for (const k of Object.keys(node.attrs)) {
      if (have.has(k) || SKIP_ATTR.test(k) || evNames.has(k)) continue;
      list.push({ name: k, kind: 'string', category: 'Other', desc: 'Attribute not described by the catalog.' });
      have.add(k);
    }
    return list;
  }
  function eventsForNode(node) {
    const info = typeInfo(node.local);
    return info ? info.events : S.catalog.commonEvents;
  }

  function propSignature() {
    const values = S.tab === 'bindings' ? '|' + selectedNodes().map((n) => Object.keys(n.attrs).filter((k) => !SKIP_ATTR.test(k)).map((k) => k + '=' + n.attrs[k]).join('~') + '#' + (n.propElements || []).join('+')).join(';') + '|' + (S.bindables ? S.bindables.members.length : 0) : '';
    return S.tab + '|' + S.propsAlpha + '|' + S.selection.join(',') + '|' + selectedNodes().map((n) => n.tag + ':' + n.locked.join('+') + ':' + Object.keys(n.attrs).filter((k) => !SKIP_ATTR.test(k)).join('+')).join(';') + values;
  }

  /**
   * The text box (or list) the keyboard is in, inside root, as something that outlives a redraw: the row it sits in
   * (its data-prop or data-event), which of the row's fields it is, and the caret. Null when focus is elsewhere.
   */
  function focusMark(root) {
    const a = document.activeElement;
    if (!root || !a || !root.contains(a) || !/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return null;
    const row = a.closest('[data-prop], [data-event]');
    if (!row || !root.contains(row)) return null;
    const attr = row.dataset.prop !== undefined ? 'prop' : 'event';
    const fields = [...row.querySelectorAll('input, textarea, select')];
    const mark = { attr, key: row.dataset[attr], rowClass: row.className.split(/\s+/)[0], index: fields.indexOf(a), start: null, end: null };
    try { mark.start = a.selectionStart; mark.end = a.selectionEnd; } catch { /* no caret in this field */ }
    return mark;
  }
  /** Puts the keyboard back in the field focusMark remembered, in the redrawn panel, with its caret. */
  function focusRestore(root, mark) {
    if (!root || !mark || mark.index < 0) return;
    const rows = [...root.querySelectorAll('[data-' + mark.attr + ']')].filter((r) => r.dataset[mark.attr] === mark.key);
    const row = rows.find((r) => r.classList.contains(mark.rowClass)) || rows[0];
    const f = row ? row.querySelectorAll('input, textarea, select')[mark.index] : null;
    if (!f || f.disabled) return;
    f.focus();
    if (mark.start !== null && typeof f.setSelectionRange === 'function') {
      const n = String(f.value || '').length;
      try { f.setSelectionRange(Math.min(mark.start, n), Math.min(mark.end ?? mark.start, n)); } catch { /* no caret in this field */ }
    }
  }

  function refreshProps() {
    const host = $('#props-body');
    if (!host) return;
    const sig = propSignature();
    const nodes = selectedNodes();
    $('#props-title').textContent = nodes.length === 0 ? 'No selection' : nodes.length === 1 ? `${nodes[0].attrs.Name ? nodes[0].attrs.Name + ' : ' : ''}${nodes[0].local}` : `${nodes.length} controls selected`;
    if (sig === S.propsSig && host.firstChild) {
      updatePropValues(nodes);
      markSizeProps(nodes);
      markCompProps(nodes);
      return;
    }
    S.propsSig = sig;
    // the same control after an edit: the box being typed in gets the keyboard back once the rows are drawn again
    const keepFocus = S.propsFocusSel === S.selection.join(',') ? focusMark(host) : null;
    S.propsFocusSel = S.selection.join(',');
    host.textContent = '';
    if (!nodes.length) { host.appendChild(el('div', 'empty-note', 'Select a control on the canvas.')); return; }
    const keepScroll = host.scrollTop;
    const dataT = nodes.length === 1 ? dataItemType(nodes[0]) : null;
    if (dataT) { host.appendChild(dataItemForm(nodes[0], dataT)); $('#props-desc').textContent = ''; return; }
    if (S.tab === 'events') buildEvents(host, nodes);
    else if (S.tab === 'bindings') buildBindings(host, nodes);
    else buildProps(host, nodes);
    if (S.tab !== 'events' && S.tab !== 'bindings' && nodes.length === 1) {
      host.appendChild(classForm(nodes[0]));
      host.appendChild(stateStyleForm(nodes[0]));
    }
    host.scrollTop = keepScroll;
    // description pane
    $('#props-desc').textContent = '';
    applyPropFilter();
    markSizeProps(nodes);
    markCompProps(nodes);
    if (keepFocus) { focusRestore(host, keepFocus); host.scrollTop = keepScroll; }
  }

  /** Hides rows whose name does not contain the search text, and categories left with no rows. */
  function applyPropFilter() {
    const host = $('#props-body');
    const q = (S.propFilter || '').trim().toLowerCase();
    host.classList.toggle('filtering', !!q);
    let shown = 0;
    host.querySelectorAll('.pg-row').forEach((row) => {
      const name = (row.dataset.prop || row.dataset.event || '').toLowerCase();
      const hit = !q || name.includes(q);
      row.classList.toggle('filtered-out', !hit);
      if (hit) shown++;
    });
    host.querySelectorAll('.pg-cat').forEach((cat) => {
      cat.classList.toggle('filtered-out', !!q && !cat.querySelector('.pg-row:not(.filtered-out)'));
    });
    const note = host.querySelector('.no-match');
    if (note) note.remove();
    if (q && shown === 0 && host.querySelector('.pg-row')) host.appendChild(el('div', 'empty-note no-match', 'No properties match "' + S.propFilter.trim() + '".'));
  }

  function commonProps(nodes) {
    const lists = nodes.map(propsForNode);
    let first = lists[0];
    if (lists.length === 1) return first;
    return first.filter((p) => lists.every((l) => l.some((q) => q.name === p.name)));
  }

  function valueOf(nodes, name) {
    const vals = nodes.map((n) => (n.attrs[name] === undefined ? undefined : n.attrs[name]));
    const f = vals[0];
    return vals.every((v) => v === f) ? { value: f, mixed: false } : { value: '', mixed: true };
  }

  /**
   * Where a class of the selected control is edited from Properties: a component's own class in the component, an
   * app class in the file of its other rules (App.axaml when it has none). Mirrors the class studio.
   */
  function classScope(type, cls) {
    const inComp = S.comp && !S.template;
    if (inComp && Object.keys(classRules(type, cls, { only: S.comp.source })).length) {
      return { own: true, rules: classRules(type, cls, { only: S.comp.source }), file: S.comp.source, where: 'Only inside ' + S.comp.name };
    }
    const rules = classRules(type, cls, inComp ? { except: S.comp.source } : null);
    const family = Object.values(rules).find((r) => r.source);
    // a class no style has yet: inside a component it starts as the component's own, as New styled class does
    if (!family && inComp) return { own: true, rules, file: S.comp.source, where: 'Only inside ' + S.comp.name, fresh: true };
    const file = family ? family.source : 'App.axaml';
    return { own: false, rules, file, where: String(file).split(/[\\/]/).pop(), fresh: !family };
  }

  /**
   * The Styled classes section of Properties: a card per class of the control with its Normal properties to edit in
   * place (value, remove, add), and Edit in studio for its states, animations and the rest.
   */
  function classForm(node) {
    const box = el('div', 'class-form');
    const list = (node.attrs.Classes || '').split(/\s+/).filter(Boolean);
    if (!list.length) return box;
    box.appendChild(el('div', 'state-head', list.length === 1 ? 'Styled class' : 'Styled classes'));
    S.qeOpen = S.qeOpen || {};
    S.qePending = S.qePending || {};
    for (const c of list) {
      const base = node.local + '.' + c;
      const sc = classScope(node.local, c);
      const rule = sc.rules.normal;
      const setters = ((rule && rule.setters) || []).filter((s) => !s.element);
      const write = (property, value) => {
        if (rule) bridge.send({ type: 'editStyle', source: rule.source, selector: base, property, value });
        else if (!value) return;
        else if (!sc.own && sc.fresh) bridge.send({ type: 'addResource', kind: 'styleClass', name: c, control: node.local, property, value });
        else bridge.send({ type: 'editStyle', source: sc.file, selector: base, property, value });
      };
      const key = node.local + '.' + c;
      const open = S.qeOpen[key] !== undefined ? S.qeOpen[key] : true;
      const card = el('div', 'class-card qe-card' + (open ? ' open' : ''));
      card.dataset.cls = c;
      const head = el('div', 'qe-head');
      const tog = el('button', 'qe-toggle');
      tog.type = 'button';
      tog.setAttribute('aria-expanded', String(open));
      tog.setAttribute('aria-label', (open ? 'Collapse ' : 'Expand ') + base);
      tog.innerHTML = '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
      tog.addEventListener('click', () => { S.qeOpen[key] = !open; S.propsSig = null; refreshProps(); });
      head.appendChild(tog);
      const info = el('div', 'class-card-info');
      info.appendChild(el('span', 'class-card-name', base));
      info.appendChild(el('span', 'class-card-sum', classSummary(node.local, c) + ' \u00b7 ' + sc.where));
      head.appendChild(info);
      const edit = el('button', 'pg-btn class-edit', 'Edit in studio');
      edit.title = 'Open ' + base + ' in the class studio: hover, pressed and other states, animations and more';
      edit.addEventListener('click', () => openClassDialog({ type: node.local, cls: c, path: node.path, compSource: sc.own ? sc.file : null, scope: sc.own ? 'comp' : 'app' }));
      head.appendChild(edit);
      card.appendChild(head);
      if (open) {
        const body = el('div', 'qe-body');
        if (!setters.length && !S.qePending[key]) body.appendChild(el('div', 'qe-none', 'No properties yet. They apply to every ' + node.local + ' with this class.'));
        const row = (prop, value, onCommit, onRemove) => {
          const r = el('div', 'qe-row');
          r.dataset.prop = prop;
          r.appendChild(el('span', 'qe-prop', prop));
          const cell = el('div', 'qe-val');
          const isBrush = resourceKindsForProp(prop).includes('brush');
          const hex = isBrush ? rgbHex(value) : null;
          if (isBrush) cell.appendChild(colorPickButton(prop, () => value, (v) => onCommit(v), 'qe-swatch'));
          const input = el('input', 'pg-input qe-input');
          input.type = 'text';
          input.value = value || '';
          input.spellcheck = false;
          input.setAttribute('aria-label', prop + ' in ' + base);
          const def = propDefFor(node.local, prop);
          if (def && def.kind === 'bool') input.setAttribute('list', 'qe-bool');
          input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); input.dispatchEvent(new Event('change')); } if (e.key === 'Escape') { input.value = value || ''; input.blur(); } });
          // choices: enum values, or the brush resources, as a dropdown that still lets you type
          const choiceList = (def && (def.kind === 'enum' || def.kind === 'tristate') && def.values) ? def.values
            : resourceKindsForProp(prop).length ? (S.resources || []).filter((x) => resourceKindsForProp(prop).includes(x.kind)).map((x) => '{DynamicResource ' + x.key + '}') : null;
          if (choiceList && choiceList.length) {
            const dl = el('datalist');
            dl.id = 'qe-dl-' + Math.random().toString(36).slice(2, 8);
            choiceList.forEach((c) => { const o = el('option'); o.value = c; dl.appendChild(o); });
            input.setAttribute('list', dl.id);
            cell.appendChild(dl);
          }
          const qerr = el('div', 'cs-err');
          qerr.setAttribute('role', 'alert');
          qerr.hidden = true;
          input.addEventListener('change', () => {
            let v = input.value.trim(); if (isBrush) v = normalizeColorText(v);
            const msg = valueProblemFor(node.local, prop, v);
            qerr.hidden = !msg; qerr.textContent = msg; input.classList.toggle('bad', !!msg);
            if (msg) return;
            if (v !== (value || '')) { value = v; onCommit(v); }
          });
          cell.appendChild(input);
          cell.appendChild(qerr);
          if (prop === 'FontFamily') {
            const fb = el('button', 'cs-tb cs-fontpick', 'Fonts');
            fb.type = 'button';
            fb.title = 'Choose from the fonts on this computer or the project, or load a font file';
            fb.addEventListener('click', () => openFontMenu(fb, { resources: true, current: input.value, onPick: (val) => { input.value = val; onCommit(val); } }));
            cell.appendChild(fb);
          }
          r.appendChild(cell);
          const x = el('button', 'qe-x', '\u00d7');
          x.type = 'button';
          x.setAttribute('aria-label', 'Remove ' + prop + ' from ' + base);
          x.title = 'Remove ' + prop;
          x.addEventListener('click', onRemove);
          r.appendChild(x);
          return { r, input };
        };
        for (const s of setters) body.appendChild(row(s.property, s.value, (v) => write(s.property, v || null), () => write(s.property, null)).r);
        // a property picked in Add property that needs a value first
        const pend = S.qePending[key];
        if (pend && !setters.some((s) => s.property === pend)) {
          const p = row(pend, '', (v) => { if (!v) return; delete S.qePending[key]; write(pend, v); }, () => { delete S.qePending[key]; S.propsSig = null; refreshProps(); });
          p.r.classList.add('pending');
          p.input.placeholder = 'Value';
          body.appendChild(p.r);
          setTimeout(() => p.input.focus(), 0);
        }
        const add = el('button', 'qe-add', '+ Add property');
        add.type = 'button';
        add.addEventListener('click', () => openAddPropertyModal({
          type: node.local, selector: base, have: new Set(setters.map((s) => s.property)),
          onPick: (name) => {
            const v = defaultValueFor(name, propDefFor(node.local, name));
            if (v) write(name, v);
            else { S.qePending[key] = name; S.propsSig = null; refreshProps(); }
          },
        }));
        body.appendChild(add);
        card.appendChild(body);
      }
      box.appendChild(card);
    }
    if (!document.getElementById('qe-bool')) {
      const dl = el('datalist');
      dl.id = 'qe-bool';
      for (const v of ['True', 'False']) { const o = el('option'); o.value = v; dl.appendChild(o); }
      document.body.appendChild(dl);
    }
    return box;
  }

  // properties a Setter should not set from a class: identity, and data that belongs to one control
  const NOT_STYLED = new Set(['Name', 'Classes', 'DataContext', 'ItemsSource', 'SelectedItem', 'SelectedIndex', 'Text', 'Content', 'Header', 'Source', 'Value', 'IsChecked', 'IsSelected', 'Watermark']);
  /** The properties a style for this control can set, from the catalog (common ones for a type it does not know). */
  function styleablePropsFor(type) {
    const info = type ? typeInfo(type) : null;
    const list = info ? info.props : (S.catalog ? S.catalog.commonProps : []);
    return list.filter((p) => !p.attached && !NOT_STYLED.has(p.name));
  }
  function propDefFor(type, name) {
    return styleablePropsFor(type).find((p) => p.name === name) || (S.catalog && S.catalog.commonProps.find((p) => p.name === name)) || null;
  }

  /** The rules of a style, by state: Normal is the rule itself, the others add a pseudo-class. */
  /**
   * The rules of a class by state. where narrows them to one file ({ only: source }) or leaves one out
   * ({ except: source }): a component's own class and an app class of the same name are different classes.
   */
  function classRules(type, cls, where) {
    const base = (type || '') + (cls ? '.' + cls : '');
    const out = {};
    const fits = (x) => !where || (where.only ? sameSource(x.source, where.only) : !sameSource(x.source, where.except));
    for (const [st] of STATE_LABELS) {
      const r = (S.resources || []).find((x) => x.kind === 'style' && x.key === base + STATE_PSEUDO[st] && fits(x));
      if (r) out[st] = r;
    }
    return out;
  }
  /**
   * The class a style rule belongs to: Button.primary for Button.primary, Button.primary:pointerover and
   * Button.primary:pressed /template/ ContentPresenter#PART_ContentPresenter. Null for selectors the class editor
   * cannot take apart (several classes, child selectors, other pseudo-classes).
   */
  function styleFamily(key) {
    const head = String(key || '').split(/\s+\/template\//)[0].trim();
    const s = parseSimpleSelector(head);
    if (!s || s.classes.length > 1 || (!s.type && !s.classes.length)) return null;
    return { type: s.type, cls: s.classes[0] || '', state: s.state };
  }
  /** "3 properties, hover, pressed", or "Not styled yet". */
  function classSummary(type, cls) {
    const rules = classRules(type, cls);
    const n = rules.normal && rules.normal.setters ? rules.normal.setters.length : 0;
    const states = STATE_LABELS.filter(([st]) => st !== 'normal' && rules[st] && rules[st].setters && rules[st].setters.length).map((x) => x[1].toLowerCase());
    if (!n && !states.length) return 'Not styled yet';
    return [n ? n + (n === 1 ? ' property' : ' properties') : 'No base properties'].concat(states).join(', ');
  }

  /** The resource kinds that fit a style property, for the value picker. */
  function resourceKindsForProp(p) {
    if (/Background|Foreground|BorderBrush|Fill|Stroke/.test(p)) return ['brush', 'color'];
    if (p === 'CornerRadius') return ['corner'];
    if (/^(Padding|Margin|BorderThickness)$/.test(p)) return ['thickness'];
    if (p === 'FontSize' || p === 'Opacity') return ['number'];
    return [];
  }

  /**
   * The styled class editor, a modal: the state tabs (Normal, Hover, Pressed...), the properties of the state, a
   * live preview, and the values set on the control it was opened from, which can be moved into the class.
   * opts: { type, cls, path?, state? }. type is the control type (Button); cls may be empty for a control style.
   */
  function openClassDialog(opts) {
    closeClassDialog(true);
    let compSource = opts.compSource || null;
    if (!compSource && S.comp && !S.template && opts.scope !== 'app' && Object.keys(classRules(opts.type, opts.cls || '', { only: S.comp.source })).length) compSource = S.comp.source;
    S.classDialog = { type: opts.type || null, cls: opts.cls || '', path: opts.path || null, state: opts.state || 'normal', compSource };
    const wrap = el('div', 'class-dialog-wrap class-studio' + (compSource && S.comp ? ' in-comp' : ''));
    const dlg = el('div', 'class-dialog cs-page');
    dlg.setAttribute('role', 'main');
    wrap.appendChild(dlg);
    wrap.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      if (S.stateClip) { S.stateClip = null; drawClassDialog(); return; }
      if (!closeColorCard(S.classDialog)) closeClassDialog();
    });
    wrap.addEventListener('click', (e) => {
      const d = S.classDialog;
      if (!d || !d.colorOpen || !e.target.isConnected) return;
      // inside the card, or on a colour property's name (which opens or switches the card itself)
      if (e.target.closest('.style-set.on') || e.target.closest('.style-set .cs-pr-name')) return;
      closeColorCard(d);
    });
    document.getElementById('app').appendChild(wrap);
    placeCompStudio(wrap);
    drawClassDialog();
    const first = dlg.querySelector('.class-state.on') || dlg.querySelector('button');
    if (first) first.focus();
  }
  function closeClassDialog(quiet) {
    closeColorPicker();
    const w = document.querySelector('.class-dialog-wrap');
    if (w) w.remove();
    S.classDialog = null;
    if (!quiet) setClassForced(null);
  }
  // the controls offered first when making a class, then every other control the catalog knows
  const CLASS_PICK_GROUPS = [
    ['Buttons', ['Button', 'ToggleButton', 'RepeatButton', 'HyperlinkButton', 'SplitButton', 'DropDownButton']],
    ['Choices', ['CheckBox', 'RadioButton', 'ToggleSwitch', 'ComboBox', 'Slider']],
    ['Text', ['TextBlock', 'TextBox', 'Label', 'SelectableTextBlock', 'NumericUpDown', 'AutoCompleteBox']],
    ['Items in a list', ['ListBoxItem', 'ComboBoxItem', 'TabItem', 'TreeViewItem', 'MenuItem']],
    ['Lists', ['ListBox', 'ItemsControl', 'TreeView', 'TabControl']],
    ['Containers', ['Border', 'ContentControl', 'StackPanel', 'Grid', 'Expander', 'ScrollViewer', 'ProgressBar']],
    ['Windows', ['Window']],
  ];
  /**
   * New styled class: pick the control first (Button, ListBoxItem...), since that decides the states and properties
   * the class can have; then name the class, or style every control of that type. Then the class editor opens.
   */
  /** True when VS Code shows a dark theme (dark or dark high contrast), whatever the canvas theme is. */
  function editorIsDark() {
    const b = document.body.classList;
    if (b.contains('vscode-light') || b.contains('vscode-high-contrast-light')) return false;
    if (b.contains('vscode-dark') || b.contains('vscode-high-contrast')) return true;
    return S.theme === 'dark';
  }
  function openNewClassDialog(opts) {
    closeResourceDialog();
    closeClassDialog(true);
    const inComp = !!S.comp && !S.template;
    const st = { type: (opts && opts.type) || '', name: '', every: false, q: '', scope: inComp ? 'comp' : 'app' };
    const wrap = el('div', 'res-dialog-wrap new-class-wrap');
    const dlg = el('div', 'res-dialog new-class-dialog');
    dlg.setAttribute('role', 'dialog');
    dlg.setAttribute('aria-modal', 'true');
    dlg.setAttribute('aria-label', 'New styled class');
    wrap.appendChild(dlg);
    const close = () => wrap.remove();
    wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) close(); });
    wrap.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });

    const head = el('div', 'rd-head');
    if (opts && opts.back) head.appendChild(backToResources(() => wrap.remove()));
    const titles = el('div', 'rd-titles');
    titles.appendChild(el('div', 'rd-title', 'New styled class'));
    titles.appendChild(el('div', 'rd-sub', 'Pick the control it is for. Its states and properties come with it.'));
    head.appendChild(titles);
    const x = el('button', 'rd-close', '×');
    x.setAttribute('aria-label', 'Close');
    x.addEventListener('click', close);
    head.appendChild(x);
    dlg.appendChild(head);

    const search = el('input', 'pg-input nc-search');
    search.type = 'search';
    search.placeholder = 'Search controls';
    search.setAttribute('aria-label', 'Search controls');
    dlg.appendChild(search);
    const grid = el('div', 'nc-groups');
    dlg.appendChild(grid);

    const detail = el('div', 'nc-detail');
    dlg.appendChild(detail);
    const foot = el('div', 'rd-foot');
    const cancel = el('button', 'pg-btn', 'Cancel');
    cancel.addEventListener('click', close);
    const create = el('button', 'pg-btn rd-create nc-create', 'Create and edit');
    foot.appendChild(cancel);
    foot.appendChild(create);
    dlg.appendChild(foot);

    const known = S.catalog ? Object.keys(S.catalog.types) : [];
    const groups = CLASS_PICK_GROUPS.map(([g, list]) => [g, list.filter((t) => known.includes(t) || CONTROL_STATES[t])]);
    const listed = new Set(groups.flatMap((g) => g[1]));
    groups.push(['Other controls', known.filter((t) => !listed.has(t)).sort()]);

    const nameInput = el('input', 'pg-input nc-name');
    nameInput.type = 'text';
    nameInput.placeholder = 'primary';
    nameInput.setAttribute('aria-label', 'Class name');
    const everyChk = el('input');
    everyChk.type = 'checkbox';
    const problem = () => {
      if (!st.type) return 'Pick a control.';
      if (st.every) return '';
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(st.name.trim())) return 'Use letters, digits and underscores, starting with a letter, such as primary.';
      return '';
    };
    // each control drawn once and reused as the search narrows the gallery: the same drawing as its toolbox tile,
    // or, for a control the toolbox has no drawing of, the control itself in the canvas theme
    const thumbs = new Map();
    const galleryThumb = (t) => {
      if (thumbs.has(t)) return thumbs.get(t);
      const drawn = !!(window.TOOL_PREVIEWS || {})[t];
      // the card follows the editor's theme (VS Code dark or light): its background, and the drawing in its colors
      const box = el('span', 'nc-thumb ' + (editorIsDark() ? 'theme-pane-dark' : 'theme-pane-light') + (drawn ? ' nc-thumb-tool' : ''));
      box.setAttribute('aria-hidden', 'true');
      if (drawn) box.appendChild(toolPreview(t, false));
      else { try { box.appendChild(previewControl(t, null, 'normal')); } catch { box.appendChild(el('span', 'nc-thumb-none', t)); } }
      thumbs.set(t, box);
      return box;
    };
    const drawGrid = () => {
      grid.textContent = '';
      const q = st.q.trim().toLowerCase();
      for (const [g, list] of groups) {
        const shown = list.filter((t) => !q || t.toLowerCase().includes(q));
        if (!shown.length) continue;
        const sec = el('div', 'nc-group');
        sec.appendChild(el('div', 'nc-group-head', g));
        const cards = el('div', 'nc-cards');
        cards.setAttribute('role', 'radiogroup');
        cards.setAttribute('aria-label', g);
        for (const t of shown) {
          const card = el('button', 'nc-card' + (t === st.type ? ' on' : ''));
          card.type = 'button';
          card.dataset.type = t;
          card.setAttribute('role', 'radio');
          card.setAttribute('aria-checked', t === st.type ? 'true' : 'false');
          card.appendChild(galleryThumb(t));
          card.appendChild(el('span', 'nc-card-name', t));
          const states = statesFor(t).filter((s) => s[0] !== 'normal').map((s) => s[2]);
          card.appendChild(el('span', 'nc-card-states', states.slice(0, 4).join(', ') + (states.length > 4 ? ', +' + (states.length - 4) : '')));
          card.title = t + ': ' + (typeInfo(t) ? typeInfo(t).desc + ' ' : '') + 'States: ' + states.join(', ');
          card.addEventListener('click', () => { st.type = t; drawGrid(); drawDetail(); nameInput.focus(); });
          cards.appendChild(card);
        }
        sec.appendChild(cards);
        grid.appendChild(sec);
      }
      if (!grid.firstChild) grid.appendChild(el('div', 'class-none', 'No control matches "' + st.q.trim() + '".'));
    };
    const drawDetail = () => {
      detail.textContent = '';
      if (!st.type) { detail.appendChild(el('div', 'class-none', 'Pick a control above.')); }
      else {
        const states = statesFor(st.type);
        const props = styleablePropsFor(st.type);
        const sum = el('div', 'nc-summary');
        sum.appendChild(el('div', 'nc-summary-title', st.type));
        const chips = el('div', 'nc-chips');
        for (const s of states) chips.appendChild(el('span', 'nc-chip', s[2]));
        sum.appendChild(chips);
        sum.appendChild(el('div', 'class-none', props.length + ' properties it can set, such as ' + props.slice(0, 5).map((p) => p.name).join(', ') + '.'));
        detail.appendChild(sum);
        const row = el('div', 'nc-name-row');
        const lab = el('label', 'rd-field');
        lab.appendChild(el('span', '', 'Class name'));
        lab.appendChild(nameInput);
        row.appendChild(lab);
        const ev = el('label', 'rd-apply nc-every');
        ev.appendChild(everyChk);
        ev.appendChild(el('span', '', 'Style every ' + st.type + ' instead, no class needed'));
        row.appendChild(ev);
        detail.appendChild(row);
        if (inComp) {
          const sc = el('div', 'nc-scope');
          sc.setAttribute('role', 'radiogroup');
          sc.setAttribute('aria-label', 'Where the class works');
          sc.appendChild(el('span', 'nc-scope-label', 'Works'));
          for (const [k, label, tip] of [['comp', 'Only inside ' + S.comp.name, 'Saved in ' + S.comp.name + '.axaml. It styles controls inside ' + S.comp.name + ' and nothing else.'], ['app', 'In the whole app', 'Saved in App.axaml. Every page can use it.']]) {
            const b = el('button', 'nc-scope-opt' + (st.scope === k ? ' on' : ''), label);
            b.type = 'button';
            b.dataset.scope = k;
            b.title = tip;
            b.setAttribute('role', 'radio');
            b.setAttribute('aria-checked', String(st.scope === k));
            b.addEventListener('click', () => { st.scope = k; drawDetail(); });
            sc.appendChild(b);
          }
          detail.appendChild(sc);
          detail.appendChild(el('div', 'class-none nc-scope-why', st.scope === 'comp' ? 'Saved in ' + S.comp.name + '.axaml. Pages that use ' + S.comp.name + ' cannot give this class to their own controls.' : 'Saved in App.axaml, so every page can use it. Inside ' + S.comp.name + ', a class of the same name made only for it wins.'));
        }
        nameInput.disabled = st.every;
        const sel = st.every ? st.type : st.type + '.' + (st.name.trim() || 'name');
        const code = el('pre', 'rd-code');
        code.textContent = '<Style Selector="' + sel + '"> ... </Style>\n<Style Selector="' + sel + ':' + (states[1] ? states[1][1].slice(1) : 'pointerover') + '"> ... </Style>';
        detail.appendChild(code);
        const where = !inComp ? null : st.scope === 'comp' ? { only: S.comp.source } : { except: S.comp.source };
        const exists = Object.keys(classRules(st.type, st.every ? '' : st.name.trim(), where)).length > 0;
        if (exists && (st.every || st.name.trim())) detail.appendChild(el('div', 'class-none', sel + ' already exists. It opens to be edited.'));
      }
      const p = problem();
      create.disabled = !!p;
      create.title = p || '';
    };
    search.addEventListener('input', () => { st.q = search.value; drawGrid(); });
    nameInput.addEventListener('input', () => { st.name = nameInput.value; drawDetail(); nameInput.focus(); });
    nameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    everyChk.addEventListener('change', () => { st.every = everyChk.checked; drawDetail(); });
    const go = () => {
      if (problem()) return;
      close();
      openClassDialog({ type: st.type, cls: st.every ? '' : st.name.trim(), scope: st.scope, compSource: inComp && st.scope === 'comp' ? S.comp.source : null });
    };
    create.addEventListener('click', go);
    drawGrid();
    drawDetail();
    document.getElementById('app').appendChild(wrap);
    (st.type ? nameInput : search).focus();
  }

  // ------------------------------------------------------------------ class editor preview
  // Sample content per control: realistic text, the items a list holds and the items shown around an item control.
  const PREVIEW_TEXT = {
    Button: 'Button', RepeatButton: 'Repeat', ToggleButton: 'Toggle', HyperlinkButton: 'Open link', SplitButton: 'Split', DropDownButton: 'Options', ToggleSplitButton: 'Bold',
    CheckBox: 'Remember me', RadioButton: 'Option', Label: 'Email address', TextBlock: 'The quick brown fox', SelectableTextBlock: 'The quick brown fox',
    ListBoxItem: 'Drafts', ComboBoxItem: 'Medium', TabItem: 'Details', TreeViewItem: 'Photos', MenuItem: 'Edit', Expander: 'Shipping options',
  };
  /** The items of a list control: its item type, then the sample items. */
  const PREVIEW_ITEMS = {
    ListBox: ['ListBoxItem', ['Inbox', 'Drafts', 'Sent']], ComboBox: ['ComboBoxItem', ['Small', 'Medium', 'Large']],
    ItemsControl: ['TextBlock', ['Apples', 'Oranges', 'Pears']], TabControl: ['TabItem', ['General', 'Details', 'History']],
    TreeView: ['TreeViewItem', ['Documents', 'Photos', 'Music']],
  };
  /** An item control is shown in its list, between two plain items: the list, then the two items' text. */
  const PREVIEW_LISTS = { ListBoxItem: ['ListBox', 'Inbox', 'Sent'], ComboBoxItem: ['ListBox', 'Small', 'Large'], TreeViewItem: ['TreeView', 'Documents', 'Music'], TabItem: ['TabControl', 'General', 'History'], MenuItem: ['Menu', 'File', 'View'] };
  /** The error message a control shows under it in the error state, as Avalonia's DataValidationErrors does. */
  const PREVIEW_ERRORS = { TextBox: 'Enter a valid email address.', MaskedTextBox: 'Enter a full phone number.', AutoCompleteBox: 'Pick a city from the list.', ComboBox: 'Choose a size.', NumericUpDown: 'Enter a number from 1 to 99.' };
  const pvNode = (local, attrs, children, path, text) => ({ local, tag: local, path, attrs: attrs || {}, children: children || [], text: text || '' });
  /** The child items of a sample item: tree nodes under a tree item, the commands of a menu, the page of a tab. */
  function previewKids(type, label, path) {
    if (type === 'TreeViewItem') {
      const kids = { Documents: ['Report.docx', 'Budget.xlsx'], Photos: ['Holidays', 'Family'], Music: ['Albums'] }[label] || ['Child'];
      return kids.map((k, i) => pvNode('TreeViewItem', { Header: k }, [], path + '.' + (i + 1)));
    }
    if (type === 'MenuItem') {
      const kids = { File: [['New', 'Ctrl+N'], ['Open', 'Ctrl+O']], Edit: [['Undo', 'Ctrl+Z'], ['Redo', 'Ctrl+Y'], null, ['Cut', 'Ctrl+X'], ['Copy', 'Ctrl+C'], ['Paste', 'Ctrl+V']], View: [['Zoom in', 'Ctrl++']] }[label] || [['Command', '']];
      return kids.map((k, i) => (k ? pvNode('MenuItem', Object.assign({ Header: k[0] }, k[1] ? { InputGesture: k[1] } : {}), [], path + '.' + (i + 1)) : pvNode('Separator', {}, [], path + '.' + (i + 1))));
    }
    if (type === 'TabItem') return [pvNode('TextBlock', { Text: { General: 'Name, language and start page.', Details: 'Size, owner and the date it was made.', History: 'Every change, newest first.' }[label] || 'Tab content', TextWrapping: 'Wrap' }, [], path + '.c')];
    return [];
  }
  /** A sample node of a control, with the class, content and the state shown (checked, selected, empty...). */
  function previewNode(type, cls, state, path) {
    const info = typeInfo(type);
    const kind = info ? info.container : 'none';
    const attrs = {};
    if (cls) attrs.Classes = cls;
    const text = PREVIEW_TEXT[type] || type;
    const prop = info ? info.contentProp : RENDER[type] && /Button$/.test(type) ? 'Content' : null;
    let children = [];
    if (/^(TextBox|AutoCompleteBox|MaskedTextBox)$/.test(type)) {
      attrs.Watermark = { TextBox: 'Email', AutoCompleteBox: 'City', MaskedTextBox: 'Phone' }[type];
      attrs.Text = state === 'error' ? { TextBox: 'jane@', AutoCompleteBox: 'Atlantis', MaskedTextBox: '(555) 01' }[type] : { TextBox: 'jane@example.com', AutoCompleteBox: 'Amsterdam', MaskedTextBox: '(555) 0123-4567' }[type];
    } else if (prop) attrs[prop] = text;
    if (/^(TextBox|AutoCompleteBox|MaskedTextBox|ComboBox|ListBox|TreeView|ItemsControl|NumericUpDown|DatePicker|TimePicker|CalendarDatePicker)$/.test(type)) attrs.Width = '200';
    if (type === 'TabControl') attrs.Width = '280';
    if (type === 'Expander') attrs.Width = '240';
    if (type === 'Slider' || type === 'ProgressBar') { attrs.Width = '180'; attrs.Value = '60'; }
    if (type === 'NumericUpDown') attrs.Value = state === 'error' ? '120' : '42';
    if (type === 'DatePicker' || type === 'CalendarDatePicker') attrs.SelectedDate = '3/14/2026';
    if (type === 'TimePicker') attrs.SelectedTime = '9:30 AM';
    // a list keeps the same height with or without items, so Empty reads as an empty list
    if (type === 'ListBox' || type === 'ItemsControl') attrs.Height = '112';
    if (type === 'TreeView') attrs.Height = '150';
    if (state === 'checked') { attrs.IsChecked = 'True'; if (type === 'MenuItem') attrs.ToggleType = 'CheckBox'; }
    if (state === 'unchecked') attrs.IsChecked = 'False';
    if (state === 'indeterminate') { if (type === 'ProgressBar') attrs.IsIndeterminate = 'True'; else attrs.IsChecked = ''; }
    if (state === 'selected') attrs.IsSelected = 'True';
    if (state === 'expanded') attrs.IsExpanded = 'True';
    if (state === 'disabled') attrs.IsEnabled = 'False';
    if (state === 'dropdownopen') attrs.IsDropDownOpen = 'True';
    if (state === 'open') attrs.IsSubMenuOpen = 'True';
    const items = PREVIEW_ITEMS[type];
    if (items) {
      // Empty: a list with no items at all
      if (state !== 'empty') {
        const [item, labels] = items;
        const key = item === 'TextBlock' ? 'Text' : (typeInfo(item) && typeInfo(item).contentProp) || 'Content';
        children = labels.map((l, i) => {
          const p = path + '.' + (i + 1);
          const a = { [key]: l };
          if (type === 'TreeView' && i === 0) a.IsExpanded = 'True';
          if (item === 'TextBlock') a.Margin = '8,4';
          return pvNode(item, a, type === 'TreeView' && i === 2 ? [] : previewKids(item, l, p), p);
        });
      }
      if (type === 'ComboBox') attrs.SelectedIndex = '1';
      if (type === 'TabControl') attrs.SelectedIndex = '0';
    } else if (type === 'TreeViewItem' || type === 'MenuItem' || type === 'TabItem') {
      // a tree item in the Empty state has no child items, so no arrow either
      if (state !== 'empty') children = previewKids(type, text, path);
    } else if (type === 'Expander') {
      children = [pvNode('TextBlock', { Text: 'Free delivery on orders over 50.', TextWrapping: 'Wrap' }, [], path + '.c')];
    } else if (/^(stack|wrap|uniform|relative|dock|grid)$/.test(kind)) {
      // a panel holds a small form, so its layout shows; the text box is where focus sits for Focus inside
      const kids = [
        pvNode('TextBlock', { Text: 'Sign in', FontWeight: 'SemiBold' }, [], path + '.1'),
        pvNode('TextBox', { Watermark: 'Email', Width: '180' }, [], path + '.2'),
        pvNode('Button', { Content: 'Continue', HorizontalAlignment: 'Left' }, [], path + '.3'),
      ];
      if (kind === 'grid') { attrs.RowDefinitions = 'Auto,Auto,Auto'; kids.forEach((k, i) => { k.attrs['Grid.Row'] = String(i); k.attrs.Margin = '4'; }); }
      if (kind === 'stack') attrs.Spacing = '8';
      if (kind === 'dock') kids.forEach((k) => { k.attrs['DockPanel.Dock'] = 'Top'; k.attrs.Margin = '0,0,0,8'; });
      if (kind === 'wrap' || kind === 'uniform') kids.forEach((k) => { k.attrs.Margin = '4'; });
      attrs.Width = '220';
      children = kids;
    } else if (kind === 'canvas') {
      attrs.Width = '200'; attrs.Height = '100';
      children = [pvNode('TextBlock', { Text: 'Placed at 16, 16', 'Canvas.Left': '16', 'Canvas.Top': '16' }, [], path + '.c')];
    } else if (info && kind !== 'none' && !prop) {
      // Border, ScrollViewer and other single-child hosts; a text box inside when focus is inside
      if (type === 'Border') attrs.Padding = '12';
      children = [state === 'focuswithin' ? pvNode('TextBox', { Watermark: 'Email', Width: '160' }, [], path + '.c') : pvNode('TextBlock', { Text: 'Content' }, [], path + '.c')];
    }
    return pvNode(type, attrs, children, path);
  }
  /** The sample, and for an item the list around it with two plain items. */
  function previewHost(type, cls, state) {
    const node = previewNode(type, cls, state, 'pv');
    const list = PREVIEW_LISTS[type];
    if (!list) return node;
    const info = typeInfo(type);
    const key = (info && info.contentProp) || 'Content';
    const sib = (label, i) => {
      const p = 'pvx' + i;
      return pvNode(type, { [key]: label }, previewKids(type, label, p), p);
    };
    const host = pvNode(list[0], {}, [sib(list[1], 1), node, sib(list[2], 3)], 'pvl');
    if (list[0] === 'ListBox' || list[0] === 'TreeView') host.attrs.Width = '220';
    if (list[0] === 'TabControl') { host.attrs.Width = '280'; host.attrs.SelectedIndex = state === 'selected' ? '1' : '0'; }
    return host;
  }
  /** The element that draws the sample control itself: a tab's header, not its page. */
  function previewTarget(e, type) {
    if (type === 'TabItem') return e.querySelector('.tabhead[data-path="pv"]');
    return e.dataset.path === 'pv' ? e : e.querySelector('.ctl[data-path="pv"]');
  }
  /** For Focus inside: the element inside the control that holds focus. */
  function previewFocusInside(e, type) {
    if (type === 'TabControl') return e.querySelector('.tabhead.sel');
    if (type === 'TreeView') return e.querySelector('.tvi-head');
    if (type === 'ListBox' || type === 'ItemsControl') return e.querySelector('.itemsbox > .ctl');
    return e.querySelector('.t-TextBox, .btn, .chk');
  }
  /**
   * The state's look as the Fluent theme draws it, where the sample's attributes cannot carry it: a CSS class
   * (pv-st-hover, pv-st-focus...) on the control for class-stage rules, a focus mark on the focused part, the error
   * message under the control, the open drop-down of a ComboBox. Returns what goes on the stage.
   */
  /**
   * The values of the Dropdown or Items panel on the drawn items: every item, the chosen one, and one more item in the
   * hover or pressed state while that is edited (the chosen one shows Selected hover then).
   */
  function paintItemParts(list, items, sel, pa) {
    const paint = (ce, a) => {
      if (!a) return;
      applyBox(ce, a);
      if (a.Foreground) applyBrush(ce, 'color', a.Foreground);
      if (a.Opacity) ce.style.opacity = a.Opacity;
      if (a.FontSize) ce.style.fontSize = a.FontSize + 'px';
      if (a.FontWeight) ce.style.fontWeight = /bold/i.test(a.FontWeight) ? '700' : /semi/i.test(a.FontWeight) ? '600' : '';
      if (a.Margin) { const m = parseThickness(a.Margin); ce.style.margin = `${m[1]}px ${m[2]}px ${m[3]}px ${m[0]}px`; }
    };
    const shown = pa.part === 'pointerover' || pa.part === 'pressed' ? pa.part : null;
    let marked = false;
    items.forEach((ce, i) => {
      paint(ce, pa.item);
      if (i === sel) { paint(ce, pa.selected); if (pa.part === 'selectedhover') { ce.classList.add('pv-dd-pointerover'); paint(ce, pa.selectedhover); } }
      else if (shown && !marked) { marked = true; ce.classList.add('pv-dd-' + shown); paint(ce, pa[shown]); }
    });
    if (list) { list.classList.add('pv-dd-styled'); paint(list, pa.list); }
  }
  function decoratePreview(e, type, state, node, stage, popupAttrs) {
    const target = previewTarget(e, type) || e;
    if (state !== 'normal') target.classList.add('pv-st-' + state);
    if (type === 'ComboBoxItem') e.classList.add('pv-popup');
    if (state === 'focuswithin') {
      const inner = previewFocusInside(target, type);
      if (inner) inner.classList.add(inner.classList.contains('t-TextBox') ? 'pv-st-focus' : 'pv-focus-ring');
    }
    if (state === 'open' && type === 'MenuItem') stage.classList.add('pv-stage-popup');
    let out = e;
    if (state === 'dropdownopen' && type === 'ComboBox') {
      out = el('div', 'pv-field');
      out.appendChild(e);
      const pop = el('div', 'itemsbox pv-popup pv-dropdown');
      const sel = parseNum(node.attrs.SelectedIndex);
      node.children.forEach((c, i) => {
        const ce = renderNode(c, 'items');
        if (i === sel) ce.classList.add('selected-item');
        pop.appendChild(ce);
      });
      if (popupAttrs) paintItemParts(pop, [...pop.children], sel, popupAttrs);
      out.appendChild(pop);
    }
    // the Items panel of a ListBox class: its second item chosen, and the class's item values on each
    if (popupAttrs && type === 'ListBox') {
      const box = target.querySelector('.itemsbox') || target;
      const items = [...box.children].filter((c) => c.classList.contains('ctl'));
      if (items[1]) items[1].classList.add('selected-item');
      paintItemParts(null, items, 1, popupAttrs);
    }
    if (state === 'error') {
      const f = el('div', 'pv-field');
      f.appendChild(out);
      f.appendChild(el('div', 'pv-error-msg', PREVIEW_ERRORS[type] || 'This field is required.'));
      out = f;
    }
    return out;
  }
  /**
   * The class's control drawn as the canvas draws it, in the state being edited. An item (ListBoxItem...) is shown
   * between two plain items of a list, so it reads in place. Hover and pressed rules work on it with the pointer.
   */
  /**
   * A Window class drawn as a small window: its title bar (Title, minimize, maximize, close) over a client area with
   * sample content, so Background, Foreground, the font, Padding and the border of the class read as on a real window.
   */
  function previewWindow(cls, state, extra) {
    const frame = el('div', 'win is-window pv-window');
    frame.dataset.path = 'pv';
    let node = previewNode('Window', cls, state, 'pv');
    const client = el('div', 'client lay-single ctl t-Window pv-win-client');
    client.dataset.path = 'pv';
    node = styledNode(node, client);
    if (extra) node = Object.assign({}, node, { attrs: Object.assign({}, node.attrs, extra) });
    const a = node.attrs;
    const tb = el('div', 'titlebar');
    tb.appendChild(el('span', 'title', a.Title && !/^\{/.test(a.Title) ? a.Title : 'Notes'));
    const btns = el('span', 'tbtns');
    const noResize = /^false$/i.test(a.CanResize || '') || a.ResizeMode === 'NoResize';
    btns.appendChild(el('span', 'tbtn' + (/^false$/i.test(a.CanMinimize || '') ? ' off' : ''), '\u2014'));
    btns.appendChild(el('span', 'tbtn' + (noResize || /^false$/i.test(a.CanMaximize || '') ? ' off' : ''), '\u25a1'));
    btns.appendChild(el('span', 'tbtn', '\u2715'));
    tb.appendChild(btns);
    if ((a.WindowDecorations || a.SystemDecorations) === 'None') tb.style.display = 'none';
    frame.appendChild(tb);
    if (a.BorderBrush) applyBrush(frame, 'borderColor', a.BorderBrush);
    if (a.BorderThickness !== undefined) { const t = parseThickness(a.BorderThickness); frame.style.borderWidth = t[1] + 'px ' + t[2] + 'px ' + t[3] + 'px ' + t[0] + 'px'; frame.style.borderStyle = 'solid'; }
    applyBrush(client, 'background', a.Background);
    if (a.Foreground) applyBrush(client, 'color', a.Foreground);
    if (parseNum(a.FontSize) !== null) client.style.fontSize = parseNum(a.FontSize) + 'px';
    if (a.FontFamily) { const fc = fontCss(a.FontFamily); if (fc) client.style.fontFamily = fc; }
    if (a.FontWeight) client.style.fontWeight = /bold/i.test(a.FontWeight) ? '600' : '';
    if (a.Padding !== undefined) { const p = parseThickness(a.Padding); client.style.padding = p[1] + 'px ' + p[2] + 'px ' + p[3] + 'px ' + p[0] + 'px'; }
    if (parseNum(a.Opacity) !== null) frame.style.opacity = String(parseNum(a.Opacity));
    // sample content that takes the window's text colour and font
    const body = el('div', 'pv-win-body');
    body.appendChild(el('div', 'pv-win-h', 'Welcome back'));
    body.appendChild(el('div', 'pv-win-p', 'Pick up where you left off.'));
    const row = el('div', 'pv-win-row');
    row.appendChild(el('span', 'pv-win-field', 'Search notes'));
    row.appendChild(el('span', 'pv-win-btn', 'Open'));
    body.appendChild(row);
    client.appendChild(body);
    frame.appendChild(client);
    if (state === 'disabled' || /^false$/i.test(a.IsEnabled || '')) frame.classList.add('pv-st-disabled');
    return frame;
  }

  function previewControl(type, cls, state, extra, popupAttrs) {
    const stage = el('div', 'class-stage');
    if (type === 'Window') {
      stage.classList.add('pv-stage-window');
      const w = previewWindow(cls, state || 'normal', extra);
      w.classList.add('class-stage-ctl');
      stage.appendChild(w);
      return stage;
    }
    // the canvas's own hover and pressed CSS for the preview, replaced on every draw
    if (stateSheet) stateSheet.textContent = stateSheet.textContent.split('\n').filter((l) => !l.includes('data-sx="pv')).join('\n');
    const t = type || 'Button';
    const st = state || 'normal';
    let e;
    try {
      const host = previewHost(t, cls, st);
      const node = host.path === 'pv' ? host : host.children[1];
      // a state of the component being recorded, over the class
      if (extra) node.attrs = Object.assign({}, node.attrs, extra);
      e = decoratePreview(renderNode(host, 'single'), t, st, node, stage, popupAttrs);
    } catch (err) {
      e = el('div', 'class-none', 'No preview for ' + t + '.');
    }
    e.classList.add('class-stage-ctl');
    stage.appendChild(e);
    return stage;
  }

  /** Draws (or redraws, after the file changed) the open class editor. */
  // words that find a property in the class editor's search, besides its name
  const PROP_WORDS = {
    Background: 'fill', Foreground: 'text color', BorderBrush: 'border color outline', BorderThickness: 'border outline width',
    CornerRadius: 'round radius corner border', Padding: 'space inner', Margin: 'space outer', FontSize: 'text size',
    FontWeight: 'bold text', Opacity: 'transparent fade', MinHeight: 'size', MinWidth: 'size', RenderTransform: 'scale grow move rotate',
  };

  /** A value to start a new property from, or '' when the user has to type one. */
  function defaultValueFor(name, def) {
    const known = { Background: '#2F6FED', Foreground: '#FFFFFF', BorderBrush: '#6C8CFF', BorderThickness: '1', CornerRadius: '8', Padding: '12,8', Margin: '4', FontSize: '15', Opacity: '1', MinHeight: '36', MinWidth: '96' };
    if (known[name]) return known[name];
    if (resourceKindsForProp(name).includes('brush')) return '#6C8CFF';
    if (def && def.kind === 'bool') return 'True';
    return '';
  }

  const hex6 = (v) => (/^#[0-9a-f]{6}$/i.test(String(v || '').trim()) ? String(v).trim().toUpperCase() : null);
  /**
   * A colour typed as Avalonia writes it: #RGB, #ARGB, #RRGGBB or #AARRGGBB (alpha first), with or without the #.
   * Returns it as #UPPERCASE, or null when it is no hex colour.
   */
  const colorHex = (v) => {
    const s = String(v || '').trim().replace(/^#/, '');
    return /^([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(s) ? '#' + s.toUpperCase() : null;
  };
  /** A typed colour as the user wrote it, with the # added when it was left out (14FFFFFF is #14FFFFFF). */
  const withHash = (t) => (colorHex(t) && !/^#/.test(t) ? '#' + t : t);

  // ---- shared input rules: one place decides what a value or a C# name may be, so every box says the same thing
  const CS_KEYWORDS = new Set('abstract as base bool break byte case catch char checked class const continue decimal default delegate do double else enum event explicit extern false finally fixed float for foreach goto if implicit in int interface internal is lock long namespace new null object operator out override params private protected public readonly ref return sbyte sealed short sizeof static string struct switch this throw true try typeof uint ulong unchecked unsafe ushort using virtual void volatile while'.split(' '));
  /** The value that shows a control only while its DrawerPage drawer is open (a closed Compact drawer hides it). */
  const WHEN_OPEN = '{Binding $parent[DrawerPage].IsOpen}';
  /** null outside a drawer; while a drawer's content is drawn, whether that drawer is open. */
  let dpOpenCtx = null;
  /** True when the node is inside a DrawerPage (its drawer or page), or when an item template is being edited. */
  function inDrawerPage(node) {
    if (S.template) return true;
    const segs = String(node.path || '').split('.');
    for (let i = 1; i < segs.length; i++) { const a = findByPath(S.tree, segs.slice(0, i).join('.')); if (a && (a.local || a.type) === 'DrawerPage') return true; }
    return false;
  }
  const OBJECT_MEMBERS = /^(ToString|GetType|Equals|GetHashCode|MemberwiseClone|Finalize)$/;
  /** What is wrong with a C# member or class name, or an empty string. example is shown in the message. */
  function csNameProblem(n, example) {
    n = String(n || '').trim();
    if (!n) return 'Type a name.';
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(n)) return 'Use letters, digits and underscores, not starting with a digit' + (example ? ', such as ' + example : '') + '.';
    if (CS_KEYWORDS.has(n)) return n + ' is a C# keyword. Pick another name.';
    if (OBJECT_MEMBERS.test(n)) return n + ' is already a member of every class. Pick another name.';
    return '';
  }
  const isMarkupRef = (v) => /^\{\s*(DynamicResource|StaticResource|Binding|CompiledBinding|ReflectionBinding|TemplateBinding|x:Static|x:Null|RelativeSource|OnPlatform|OnFormFactor)\b[^]*\}$/.test(String(v).trim());
  const NUM_RE = /^-?(\d+(\.\d+)?|\.\d+)$/;
  /** What is wrong with a value of a resource kind (brush, color, corner, thickness, number) or a property kind (bool, enum). */
  function valueProblemKind(kind, v, def, prop) {
    v = String(v == null ? '' : v).trim();
    if (!v) return '';
    if (isMarkupRef(v)) return '';
    if (/^\{/.test(v)) return 'A value starting with { must be a binding or resource, such as {DynamicResource Key}.';
    if (kind === 'brush' || kind === 'color') {
      if (v[0] === '<') return '';
      if (colorHex(v) && /^#/.test(v)) return '';
      const names = (S.catalog && S.catalog.namedColors) || [];
      if (/^[A-Za-z]+$/.test(v) && names.some((n) => n.toLowerCase() === v.toLowerCase())) return '';
      return 'Use a color such as #2D6CDF or #802D6CDF, a color name such as Red, or a resource.';
    }
    if (kind === 'corner' || kind === 'thickness') {
      const parts = v.split(/[\s,]+/).filter(Boolean);
      if (parts.every((x) => NUM_RE.test(x)) && [1, 2, 4].includes(parts.length)) return '';
      return (prop || (kind === 'corner' ? 'CornerRadius' : 'This value')) + ' needs 1, 2 or 4 numbers, such as 8 or 16,8.';
    }
    if (kind === 'number') {
      if (!NUM_RE.test(v)) return 'Use a number, such as 14.';
      if (prop === 'Opacity' && (Number(v) < 0 || Number(v) > 1)) return 'Opacity must be between 0 and 1.';
      if (prop === 'FontSize' && Number(v) <= 0) return 'FontSize must be greater than 0.';
      return '';
    }
    if (kind === 'bool') return /^(true|false)$/i.test(v) ? '' : 'Use True or False.';
    if (kind === 'enum' || kind === 'tristate') {
      const vals = (def && def.values) || [];
      if (!vals.length || vals.some((x) => String(x).toLowerCase() === v.toLowerCase())) return '';
      return 'Pick one of: ' + vals.slice(0, 8).join(', ') + (vals.length > 8 ? '...' : '') + '.';
    }
    return '';
  }
  /** The same, for a property of a control type: picks the kind from the property. */
  function valueProblemFor(type, prop, v) {
    const def = propDefFor(type, prop);
    const rk = resourceKindsForProp(prop)[0];
    const kind = rk === 'brush' ? 'brush' : rk || (def && def.kind) || '';
    return valueProblemKind(kind, v, def, prop);
  }
  /** The #RRGGBB part of a hex colour (what a colour picker shows), or null. */
  const rgbHex = (v) => {
    const h = colorHex(v);
    if (!h) return null;
    const s = h.slice(1);
    if (s.length === 8) return '#' + s.slice(2);
    if (s.length === 6) return h;
    const t = s.length === 4 ? s.slice(1) : s;
    return '#' + t.split('').map((c) => c + c).join('');
  };
  /** The alpha of a hex colour as two digits (FF when it has none). */
  const alphaHex = (v) => {
    const s = (colorHex(v) || '').slice(1);
    return s.length === 8 ? s.slice(0, 2) : s.length === 4 ? s[0] + s[0] : 'FF';
  };
  /** A colour picked as #RRGGBB, keeping the alpha the old value had: #14FFFFFF stays 8% when the picker moves. */
  const withRgb = (old, rgb) => {
    const a = alphaHex(old);
    return a === 'FF' ? rgb.toUpperCase() : '#' + a + rgb.slice(1).toUpperCase();
  };
  /** The #RRGGBB a colour value stands for (resources resolved), or a blue when it is no colour. */
  function hexOfValue(v) {
    const direct = colorHex(v);
    if (direct) return direct;
    const css = colorToCss(v) || '';
    if (hex6(css)) return css.toUpperCase();
    const m = /^rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)/.exec(css);
    if (m) return '#' + [m[1], m[2], m[3]].map((n) => Math.min(255, Number(n)).toString(16).padStart(2, '0')).join('').toUpperCase();
    return '#2F6FED';
  }
  /** A dark theme tone for a light one: saturated colours get lighter, neutrals are inverted. */
  function suggestDarkTone(light) { return suggestTone(light, true); }
  /** A light theme tone for a dark one: the way back, saturated colours get darker, neutrals are inverted. */
  function suggestLightTone(dark) { return suggestTone(dark, false); }
  function suggestTone(light, toDark) {
    // a colour with alpha keeps it: the tone changes, how see-through it is does not
    if (colorHex(light) && alphaHex(light) !== 'FF') return withRgb(light, suggestTone(rgbHex(light), toDark));
    const h = hex6(rgbHex(light) || light);
    if (!h) return light;
    const r = parseInt(h.slice(1, 3), 16) / 255, g = parseInt(h.slice(3, 5), 16) / 255, b = parseInt(h.slice(5, 7), 16) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    let hh = 0, s = 0;
    const l = (mx + mn) / 2;
    if (mx !== mn) {
      const dd = mx - mn;
      s = l > 0.5 ? dd / (2 - mx - mn) : dd / (mx + mn);
      hh = mx === r ? (g - b) / dd + (g < b ? 6 : 0) : mx === g ? (b - r) / dd + 2 : (r - g) / dd + 4;
      hh /= 6;
    }
    const nl = s > 0.35 ? (toDark ? Math.min(0.78, l + 0.16) : Math.max(0.22, l - 0.16)) : 1 - l;
    const f = (p, q, t) => { if (t < 0) t += 1; if (t > 1) t -= 1; if (t < 1 / 6) return p + (q - p) * 6 * t; if (t < 1 / 2) return q; if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6; return p; };
    let rr, gg, bb;
    if (s === 0) rr = gg = bb = nl;
    else {
      const q2 = nl < 0.5 ? nl * (1 + s) : nl + s - nl * s;
      const p2 = 2 * nl - q2;
      rr = f(p2, q2, hh + 1 / 3); gg = f(p2, q2, hh); bb = f(p2, q2, hh - 1 / 3);
    }
    const x = (v) => Math.round(v * 255).toString(16).padStart(2, '0');
    return ('#' + x(rr) + x(gg) + x(bb)).toUpperCase();
  }

  /** The brush resource with both a Light and a Dark colour that a value points at, or null. */
  function themedBrush(value) {
    const m = /^\{\s*(?:DynamicResource|StaticResource)\s+([^}\s]+)\s*\}$/.exec(String(value || '').trim());
    if (!m) return null;
    const r = (S.resources || []).find((x) => x.key === m[1] && (x.kind === 'brush' || x.kind === 'color') && x.themes && x.themes.Light && x.themes.Dark);
    return r ? { key: m[1], res: r } : null;
  }


  /**
   * The Add property window: every property the control can have, found by name or by what it does. Picking one
   * calls onPick(name); one the state already sets only closes the window.
   */
  function openAddPropertyModal(o) {
    document.querySelectorAll('.add-prop-wrap').forEach((w) => w.remove());
    const wrap = el('div', 'add-prop-wrap');
    const dlg = el('div', 'add-prop-dialog');
    dlg.setAttribute('role', 'dialog');
    dlg.setAttribute('aria-modal', 'true');
    dlg.setAttribute('aria-label', 'Add property');
    wrap.appendChild(dlg);
    const close = () => wrap.remove();
    wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) close(); });
    wrap.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
    const head = el('div', 'rd-head');
    const titles = el('div', 'rd-titles');
    titles.appendChild(el('div', 'rd-title', 'Add property'));
    titles.appendChild(el('div', 'rd-sub', 'To ' + o.selector));
    head.appendChild(titles);
    const x = el('button', 'rd-close', '×');
    x.setAttribute('aria-label', 'Close');
    x.addEventListener('click', close);
    head.appendChild(x);
    dlg.appendChild(head);
    const inp = el('input', 'add-prop-search');
    inp.type = 'text';
    inp.placeholder = 'Search all properties, for example border';
    inp.setAttribute('aria-label', 'Search all properties');
    dlg.appendChild(inp);
    const list = el('div', 'add-prop-list');
    dlg.appendChild(list);
    // the usual look properties first, then the control's own, as the Properties panel groups them
    const typeProps = styleablePropsFor(o.type);
    const names = new Set(typeProps.map((p) => p.name));
    const groups = new Map([['Look', STYLE_PROPS.filter((p) => names.has(p) || !o.type)]]);
    for (const p of typeProps) {
      if (groups.get('Look').includes(p.name)) continue;
      const g = p.category || 'Other';
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(p.name);
    }
    const draw = () => {
      list.textContent = '';
      const q = inp.value.trim().toLowerCase();
      let count = 0;
      for (const [g, props] of groups) {
        const hits = props.filter((p) => !q || (p + ' ' + (PROP_WORDS[p] || '') + ' ' + g).toLowerCase().includes(q));
        if (!hits.length) continue;
        list.appendChild(el('div', 'add-prop-group', g));
        for (const p of hits) {
          count++;
          const set = o.have.has(p);
          const b = el('button', 'add-prop-item' + (set ? ' set' : ''));
          b.type = 'button';
          b.dataset.prop = p;
          const def = propDefFor(o.type, p);
          b.appendChild(el('span', 'add-prop-name', p));
          b.appendChild(el('span', 'add-prop-kind', def && def.kind ? String(def.kind) : ''));
          b.appendChild(el('span', 'add-prop-tag', set ? 'Already set' : 'Add'));
          b.addEventListener('click', () => { close(); if (!set) o.onPick(p); });
          list.appendChild(b);
        }
      }
      if (!count) list.appendChild(el('div', 'class-none add-prop-none', 'No property matches "' + inp.value.trim() + '". Try a shorter word.'));
    };
    inp.addEventListener('input', draw);
    draw();
    document.getElementById('app').appendChild(wrap);
    inp.focus();
  }

  const PRESET_LABELS = [['none', 'None'], ['pulse', 'Pulse'], ['shake', 'Shake'], ['fade', 'Fade in'], ['slide', 'Slide up']];
  const EASE_LABELS = ['LinearEasing', 'CubicEaseOut', 'CubicEaseInOut', 'BackEaseOut'];
  const EASE_PROPS = ['Background', 'Foreground', 'BorderBrush', 'Opacity', 'RenderTransform'];
  const TONE_PALETTE = ['#2F6FED', '#4F86F7', '#1F55C4', '#8DB0FF', '#B3261E', '#E5534B', '#2E7D32', '#5CB85C', '#F2B01E', '#FFFFFF', '#202124', '#8A8F98'];
  // the same animations the host writes, as frames for the Replay button
  const PRESET_FRAMES = {
    pulse: [{ opacity: 1, transform: 'scale(1)' }, { opacity: 0.85, transform: 'scale(1.14)' }, { opacity: 1, transform: 'scale(1)' }],
    shake: [0, -12, 12, -8, 8, 0].map((x) => ({ transform: 'translateX(' + x + 'px)' })),
    fade: [{ opacity: 0 }, { opacity: 1 }],
    slide: [{ opacity: 0, transform: 'translateY(40px)' }, { opacity: 1, transform: 'translateY(0)' }],
  };
  const PRESET_LANES = { pulse: [['Scale', [0, 50, 100]], ['Opacity', [0, 50, 100]]], shake: [['Translate X', [0, 20, 40, 60, 80, 100]]], fade: [['Opacity', [0, 100]]], slide: [['Translate Y', [0, 100]], ['Opacity', [0, 100]]] };
  const stepNumbers = (v, by) => String(v).replace(/-?\d+(\.\d+)?/g, (x) => String(Math.max(0, Math.round((parseFloat(x) + by) * 100) / 100)));
  const csBtn = (cls, text, title) => { const b = el('button', cls, text); b.type = 'button'; if (title) b.title = title; return b; };

  /** Paints a colour on a swatch over a checkerboard, so a see-through colour shows as one. */
  function paintSwatch(e, css) {
    e.style.background = 'linear-gradient(' + css + ', ' + css + '), repeating-conic-gradient(#c8c8c8 0 25%, #ffffff 0 50%) 0 0 / 8px 8px';
  }
  /** A tone card: a big swatch, the theme it is for, a hex field and a palette to pick from. */
  function toneCard(label, hex, onCommit) {
    const card = el('div', 'cs-tone');
    const top = el('div', 'cs-tone-top');
    const t = el('input', 'cs-in mono class-tone-hex');
    t.type = 'text';
    t.value = hex || '';
    t.setAttribute('aria-label', label + ' hex or RGB');
    t.placeholder = '#2F6FED or 47, 111, 237';
    const big = colorPickButton(label, () => t.value, (v) => { t.value = v; onCommit(v); }, 'cs-sw big');
    top.appendChild(big);
    top.appendChild(el('span', 'cs-tone-name', label));
    const apply = (v) => { t.value = v; big.refresh(); onCommit(v); };
    // hex as Avalonia writes it, or an RGB such as 47, 111, 237
    const fromText = () => { const c = parseColorInput(t.value); if (c && (colorHex(t.value) || /\d/.test(t.value))) apply(formatColor(c)); else t.classList.add('bad'); };
    t.addEventListener('input', () => t.classList.remove('bad'));
    t.addEventListener('change', fromText);
    t.addEventListener('keydown', (e) => { if (e.key === 'Enter') fromText(); });
    top.appendChild(t);
    card.appendChild(top);
    const pal = el('div', 'cs-swatches');
    for (const c of TONE_PALETTE) {
      const s = csBtn('cs-sw' + (rgbHex(hex) === c ? ' on' : ''), '');
      s.style.background = c;
      s.setAttribute('aria-label', c);
      s.title = c;
      s.addEventListener('click', () => apply(c));
      pal.appendChild(s);
    }
    card.appendChild(pal);
    return card;
  }

  /**
   * The colour card under a colour property. A switch picks One color (the same in both themes) or Light and dark
   * (a resource with a tone per theme). Light and dark tones not saved yet are a draft the preview already shows.
   * The card closes with its x, Escape, or a click anywhere outside it.
   */
  function colorEditor(c, st) {
    const { d, rule, file, selector, tab, edit, send, rules } = c;
    const box = el('div', 'cs-color class-color');
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', st.property + ' color');
    const themed = themedBrush(st.value);
    const usedBy = (key) => { let n = 0; for (const r of Object.values(rules)) for (const s of (r.setters || [])) if (s.value === '{DynamicResource ' + key + '}') n++; return n; };
    const cur = hexOfValue(themed ? themed.res.themes.Light.value : st.value);
    // the draft of a light and dark pair, kept while the card is open
    if (!themed && (!d.draft || d.draft.prop !== st.property || d.draft.tab !== tab)) {
      const label = STATE_LABELS.find((s) => s[0] === tab);
      const keys = new Set((S.resources || []).map((r) => r.key));
      const stem = (d.cls ? d.cls[0].toUpperCase() + d.cls.slice(1) : d.type || 'Style') + st.property + (tab === 'normal' ? '' : String(label ? label[1] : tab).replace(/\s+/g, ''));
      let name = stem;
      for (let n = 2; keys.has(name); n++) name = stem + n;
      d.draft = { prop: st.property, tab, name, light: cur, dark: suggestDarkTone(cur), mode: 'one' };
    }
    const mode = themed ? 'themes' : d.draft.mode;

    // head: what it is, the switch, and the close button
    const head = el('div', 'cs-color-top');
    head.appendChild(el('span', 'cs-color-title', st.property));
    const seg = el('div', 'cs-seg cs-color-mode');
    seg.setAttribute('role', 'radiogroup');
    seg.setAttribute('aria-label', 'Color for the themes');
    for (const [k, text, tip] of [['one', 'One color', 'The same color in the light and the dark theme'], ['themes', 'Light and dark', 'A tone for each theme, saved as a resource']]) {
      const sb = csBtn('cs-segb class-color-mode' + (mode === k ? ' on' : ''), text, tip);
      sb.dataset.mode = k;
      sb.setAttribute('role', 'radio');
      sb.setAttribute('aria-checked', String(mode === k));
      sb.addEventListener('click', () => {
        if (k === mode) return;
        if (themed) { d.draft = null; edit(st.property, cur); return; }
        d.draft.mode = k;
        drawClassDialog();
      });
      seg.appendChild(sb);
    }
    head.appendChild(seg);
    const x = csBtn('cs-ib class-color-close', '\u00d7', 'Close');
    x.setAttribute('aria-label', 'Close the ' + st.property + ' color');
    x.addEventListener('click', () => closeColorCard(d));
    head.appendChild(x);
    box.appendChild(head);

    if (themed) {
      const src = themed.res.source || 'App.axaml';
      const meta = el('div', 'cs-color-head');
      const nm = el('div', 'cs-res-line');
      nm.appendChild(document.createTextNode('Resource '));
      nm.appendChild(el('b', 'mono', themed.key));
      meta.appendChild(nm);
      const n = usedBy(themed.key);
      meta.appendChild(el('div', 'cs-muted', 'Used by ' + n + (n === 1 ? ' property' : ' properties') + '. A change here changes every one.'));
      box.appendChild(meta);
      const pair = el('div', 'cs-tone-pair');
      for (const theme of ['Light', 'Dark']) {
        pair.appendChild(toneCard(theme + ' theme', themed.res.themes[theme].value, (v) => send({ type: 'setBrushTone', key: themed.key, theme, value: v, source: src }, themed.key + ' ' + theme.toLowerCase() + ' tone is now ' + v)));
      }
      box.appendChild(pair);
      const row = el('div', 'cs-actions');
      const sug = csBtn('cs-tb class-suggest', 'Suggest dark from light');
      sug.addEventListener('click', () => { const v = suggestDarkTone(hexOfValue(themed.res.themes.Light.value)); send({ type: 'setBrushTone', key: themed.key, theme: 'Dark', value: v, source: src }, themed.key + ' dark tone suggested as ' + v); });
      row.appendChild(sug);
      const sugL = csBtn('cs-tb class-suggest-light', 'Suggest light from dark');
      sugL.addEventListener('click', () => { const v = suggestLightTone(hexOfValue(themed.res.themes.Dark.value)); send({ type: 'setBrushTone', key: themed.key, theme: 'Light', value: v, source: src }, themed.key + ' light tone suggested as ' + v); });
      row.appendChild(sugL);
      const one = csBtn('cs-tb class-detach', 'Use one fixed color');
      one.addEventListener('click', () => edit(st.property, hexOfValue(themed.res.themes.Light.value)));
      row.appendChild(one);
      box.appendChild(row);
    } else if (mode === 'one') {
      box.appendChild(el('div', 'cs-muted', 'The same in the light and the dark theme.'));
      box.appendChild(toneCard('Both themes', cur, (v) => { d.draft = null; edit(st.property, v); }));
    } else {
      const dr = d.draft;
      box.appendChild(el('div', 'cs-muted', 'Each theme gets its own tone. The preview shows them now; they are written when you save.'));
      const pair = el('div', 'cs-tone-pair');
      pair.appendChild(toneCard('Light theme', dr.light, (v) => { dr.light = v; drawClassDialog(); }));
      pair.appendChild(toneCard('Dark theme', dr.dark, (v) => { dr.dark = v; drawClassDialog(); }));
      box.appendChild(pair);
      const sug = csBtn('cs-tb class-suggest-draft', 'Suggest dark from light');
      sug.addEventListener('click', () => { dr.dark = suggestDarkTone(dr.light); drawClassDialog(); });
      const sugL = csBtn('cs-tb class-suggest-light-draft', 'Suggest light from dark');
      sugL.addEventListener('click', () => { dr.light = suggestLightTone(dr.dark); drawClassDialog(); });
      const sugRow = el('div', 'cs-actions');
      sugRow.appendChild(sug);
      sugRow.appendChild(sugL);
      box.appendChild(sugRow);
      const nameRow = el('div', 'cs-name-row');
      const nl = el('label', 'cs-name-label');
      nl.appendChild(el('span', 'cs-muted', 'Resource name'));
      const ni = el('input', 'cs-in mono class-res-name');
      ni.type = 'text';
      ni.value = dr.name;
      ni.dataset.focusKey = 'color-res-name';
      ni.setAttribute('aria-label', 'Resource name');
      ni.addEventListener('input', () => { dr.name = ni.value.replace(/[^A-Za-z0-9_]/g, ''); });
      nl.appendChild(ni);
      nameRow.appendChild(nl);
      const err = el('div', 'class-color-err cs-err');
      const go = csBtn('cs-tb pri class-save-res', 'Save as resource');
      go.addEventListener('click', () => {
        const taken = (S.resources || []).some((r) => r.key === dr.name && r.source !== 'Fluent theme');
        if (!/^[A-Za-z_]\w*$/.test(dr.name)) { err.textContent = 'Use a name of letters and digits, such as PrimaryBackground.'; return; }
        if (taken) { err.textContent = dr.name + ' is already a resource. Pick another name.'; return; }
        const name = dr.name;
        d.draft = null;
        send({ type: 'saveColorResource', name, light: dr.light, dark: dr.dark, source: rule ? rule.source : file, selector, property: st.property }, st.property + ' now uses resource ' + name + ', light ' + dr.light + ', dark ' + dr.dark);
      });
      nameRow.appendChild(go);
      box.appendChild(nameRow);
      box.appendChild(err);
    }
    return box;
  }
  /** Closes the colour card of the class studio; a light and dark draft not saved is dropped. */
  function closeColorCard(d) {
    if (!d || !d.colorOpen) return false;
    d.colorOpen = null;
    d.draft = null;
    drawClassDialog();
    const f = document.querySelector('.class-dialog .style-set .style-prop');
    if (f && document.activeElement === document.body) f.focus();
    return true;
  }

  /** The Animate changes panel: a duration and an easing for each property a state changes. */
  function transitionsPanel(c, host) {
    const { d, rules, base, file, send } = c;
    const normal = rules.normal;
    if (!normal) { host.appendChild(el('div', 'cs-muted', 'Set a property on the class first, then its changes can be eased.')); return; }
    const rows = (normal.transitions || []).map((r) => ({ property: r.property, ms: r.ms, easing: r.easing }));
    const sendRows = (next, text) => send({ type: 'editStyle', source: normal.source || file, selector: base, transitions: next }, text);
    host.appendChild(el('div', 'cs-muted', 'Properties your states change ease to the new value over this time.'));
    for (const [i, r] of rows.entries()) {
      const line = el('div', 'pr cs-trans class-trans');
      line.dataset.prop = r.property;
      line.appendChild(el('span', 'style-prop cs-grow', r.property));
      const less = csBtn('cs-ib', '-', 'Shorter');
      less.setAttribute('aria-label', 'Shorter');
      const ms = el('input', 'cs-in class-trans-ms cs-ms');
      ms.type = 'number'; ms.min = '20'; ms.max = '5000'; ms.step = '50';
      ms.value = String(r.ms);
      ms.setAttribute('aria-label', r.property + ' duration in milliseconds');
      const more = csBtn('cs-ib', '+', 'Longer');
      more.setAttribute('aria-label', 'Longer');
      const setMs = (v) => sendRows(rows.map((x, j) => (j === i ? { ...x, ms: Math.max(20, Math.round(v)) } : x)), r.property + ' eases over ' + Math.max(20, Math.round(v)) + ' ms');
      ms.addEventListener('change', () => setMs(Number(ms.value) || r.ms));
      less.addEventListener('click', () => setMs(r.ms - 50));
      more.addEventListener('click', () => setMs(r.ms + 50));
      line.appendChild(less); line.appendChild(ms); line.appendChild(el('span', 'cs-unit', 'ms')); line.appendChild(more);
      const ez = el('select', 'cs-in class-trans-ease');
      ez.setAttribute('aria-label', r.property + ' easing');
      for (const e of EASE_LABELS) { const o = el('option', '', e); o.value = e; ez.appendChild(o); }
      ez.value = EASE_LABELS.includes(r.easing) ? r.easing : 'CubicEaseOut';
      ez.addEventListener('change', () => sendRows(rows.map((x, j) => (j === i ? { ...x, easing: ez.value } : x)), r.property + ' easing is now ' + ez.value));
      line.appendChild(ez);
      const rm = csBtn('cs-ib class-x', '×', 'Stop easing ' + r.property);
      rm.setAttribute('aria-label', 'Stop easing ' + r.property);
      rm.addEventListener('click', () => sendRows(rows.filter((_, j) => j !== i), r.property + ' no longer eases'));
      line.appendChild(rm);
      host.appendChild(line);
    }
    const free = EASE_PROPS.filter((p) => !rows.some((r) => r.property === p));
    if (free.length) {
      const chips = el('div', 'cs-chips');
      for (const p of free) {
        const ch = csBtn('cs-chip dash class-chip', '+ ' + p, 'Ease ' + p + ' when a state changes it');
        ch.addEventListener('click', () => sendRows(rows.concat([{ property: p, ms: 200, easing: 'CubicEaseOut' }]), p + ' now eases over 200 ms'));
        chips.appendChild(ch);
      }
      host.appendChild(chips);
    }
    if (rows.length && d.cls) host.appendChild(el('div', 'cs-note', 'Written on ' + base + '. A control that code gives or takes this class eases in only; to ease both ways, put the transition on ' + (d.type || 'the control') + ' instead.'));
  }

  /** The When class is added panel: a preset animation with its duration and repeat. */
  function animationPanel(c, host) {
    const { d, rules, base, file, send } = c;
    const normal = rules.normal;
    if (!normal) { host.appendChild(el('div', 'cs-muted', 'Set a property on the class first, then it can play an animation.')); return; }
    const anim = normal.animation;
    const sendAnim = (preset, ms, iter, text) => send({ type: 'editStyle', source: normal.source || file, selector: base, animation: preset === 'none' ? null : { preset, ms, iter } }, text);
    host.appendChild(el('div', 'cs-muted', 'Plays when a control gets this class' + (d.cls ? ', in XAML or with Classes.Add("' + d.cls + '")' : '') + '.'));
    const current = anim ? anim.preset : 'none';
    const presets = el('div', 'cs-chips class-presets');
    for (const [id, label] of PRESET_LABELS) {
      const ch = csBtn('cs-chip class-chip' + (current === id ? ' on' : ''), label);
      ch.dataset.preset = id;
      ch.setAttribute('aria-pressed', current === id ? 'true' : 'false');
      ch.addEventListener('click', () => { d.replay = true; sendAnim(id, anim ? anim.ms || 600 : 600, anim ? anim.iter : 1, id === 'none' ? 'Animation removed' : 'Animation ' + label + ' set'); });
      presets.appendChild(ch);
    }
    host.appendChild(presets);
    if (anim && anim.preset === 'custom') host.appendChild(el('div', 'cs-note', 'This class has its own animation, written in the file. Pick a preset to replace it, or None to remove it.'));
    if (!anim || anim.preset === 'custom') return;
    const line = el('div', 'cs-anim-line class-anim');
    line.appendChild(el('span', 'cs-lbl', 'Duration'));
    const less = csBtn('cs-ib', '-', 'Shorter'); less.setAttribute('aria-label', 'Shorter');
    const ms = el('input', 'cs-in cs-ms class-anim-ms');
    ms.type = 'number'; ms.min = '100'; ms.max = '10000'; ms.step = '100';
    ms.value = String(anim.ms);
    ms.setAttribute('aria-label', 'Animation duration in milliseconds');
    const more = csBtn('cs-ib', '+', 'Longer'); more.setAttribute('aria-label', 'Longer');
    const setMs = (v) => sendAnim(anim.preset, Math.max(100, Math.round(v)), anim.iter, 'Animation lasts ' + Math.max(100, Math.round(v)) + ' ms');
    ms.addEventListener('change', () => setMs(Number(ms.value) || anim.ms));
    less.addEventListener('click', () => setMs(anim.ms - 100));
    more.addEventListener('click', () => setMs(anim.ms + 100));
    line.appendChild(less); line.appendChild(ms); line.appendChild(el('span', 'cs-unit', 'ms')); line.appendChild(more);
    line.appendChild(el('span', 'cs-lbl gap', 'Repeat'));
    const rep = el('select', 'cs-in class-anim-iter');
    rep.setAttribute('aria-label', 'Repeat');
    for (const [v, label] of [[1, 'Once'], [2, '2 times'], [3, '3 times'], [0, 'Forever']]) { const o = el('option', '', label); o.value = String(v); rep.appendChild(o); }
    rep.value = String(anim.iter);
    rep.addEventListener('change', () => sendAnim(anim.preset, anim.ms, Number(rep.value), 'Animation repeats ' + rep.options[rep.selectedIndex].text.toLowerCase()));
    line.appendChild(rep);
    host.appendChild(line);
    const lanes = el('div', 'cs-lanes');
    for (const [name, cues] of PRESET_LANES[anim.preset] || []) {
      const lane = el('div', 'cs-lane');
      lane.appendChild(el('span', 'cs-lane-name', name));
      const track = el('div', 'cs-track');
      for (const q of cues) { const k = el('i', 'cs-key'); k.style.left = q + '%'; track.appendChild(k); }
      lane.appendChild(track);
      lanes.appendChild(lane);
    }
    host.appendChild(lanes);
    host.appendChild(el('div', 'cs-note', 'A preset is an ordinary animation, written as Style.Animations, that you can keep editing in the file.'));
  }

  /** Draws (or redraws, after the file changed) the open class studio page. */
  const CLASS_NAME_RE = /^[A-Za-z_][\w-]*$/;
  /** True when the type already has a rule for this class name. */
  function classExists(type, cls) {
    return (S.resources || []).some((r) => { if (r.kind !== 'style') return false; const f = styleFamily(r.key); return f && (f.type || null) === (type || null) && f.cls === cls; });
  }
  /**
   * The class name in the class studio's title as a text box: Enter renames the class (renameClass) and the studio
   * follows the new name; Escape keeps the old one.
   */
  function classRenameField(d) {
    const wrap = el('span', 'class-rename-field');
    wrap.appendChild(el('span', 'cs-dot', '.'));
    const input = el('input', 'pg-input mono');
    input.type = 'text';
    input.value = d.cls;
    input.spellcheck = false;
    input.setAttribute('aria-label', 'New name of the class ' + d.cls);
    const err = el('span', 'cs-err');
    err.hidden = true;
    const stop = () => { d.renaming = false; drawClassDialog(); };
    const commit = () => {
      const v = input.value.trim();
      if (v === d.cls) { stop(); return; }
      const msg = !CLASS_NAME_RE.test(v) ? 'Use letters, digits, hyphens and underscores.' : classExists(d.type, v) ? (d.type || '') + '.' + v + ' already exists.' : '';
      err.hidden = !msg; err.textContent = msg;
      input.classList.toggle('bad', !!msg);
      if (msg) return;
      bridge.send({ type: 'renameClass', control: d.type || '', cls: d.cls, to: v });
      d.cls = v;
      stop();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); commit(); }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); stop(); }
    });
    wrap.appendChild(input);
    wrap.appendChild(err);
    setTimeout(() => { input.focus(); input.select(); }, 0);
    return wrap;
  }
  function drawClassDialog() {
    const d = S.classDialog;
    const dlg = document.querySelector('.class-dialog');
    if (!d || !dlg) return;
    const focusKey = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.focusKey : null;
    const oldPanel = dlg.querySelector('.cs-panel');
    const panelScroll = oldPanel ? oldPanel.scrollTop : 0;
    dlg.textContent = '';
    const base = (d.type || '') + (d.cls ? '.' + d.cls : '');
    const node = d.path ? findByPath(S.tree, d.path) : null;
    const rules = classRules(d.type, d.cls, d.compSource ? { only: d.compSource } : S.comp && !S.template ? { except: S.comp.source } : null);
    const panel = d.panel || 'state';
    const stateTab = STATE_PSEUDO[d.state] !== undefined ? d.state : 'normal';
    d.opened = d.opened || [];
    if (stateTab !== 'normal' && !d.opened.includes(stateTab)) d.opened.push(stateTab);
    // the Dropdown panel of a ComboBox class edits the popup's border like a state: Border#PopupBorder in its template
    const itemSet = d.cls ? ITEM_PARTS[d.type] : null;
    const DD_PARTS = itemSet ? itemSet.parts : [];
    const dropdown = panel === 'dropdown' && !!itemSet;
    const ddPart = dropdown ? DD_PARTS.find((x) => x[0] === d.ddPart) || DD_PARTS[0] : null;
    const tab = panel === 'state' ? stateTab : dropdown ? ddPart[3] : 'normal';
    // the properties offered and checked: a Border's for the list, a ComboBoxItem's for its items, the class's control otherwise
    const pType = dropdown ? (ddPart[0] === 'list' ? 'Border' : itemSet.item) : d.type;
    // recording a state of the component: the class's values while it is on (local|SearchBar:loading TextBox.input)
    const recSel = d.compSource && S.comp && S.compRec && d.cls && d.type && panel === 'state' ? (S.comp.prefix || 'local') + '|' + S.comp.name + ':' + S.compRec + ' ' + base : null;
    placeCompStudio(dlg.parentNode);
    const selector = dropdown ? base + ddPart[1] : recSel || base + STATE_PSEUDO[tab];
    const rule = dropdown || recSel ? (S.resources || []).find((r) => r.kind === 'style' && r.key === selector) : rules[tab];
    const setters = ((rule && rule.setters) || []).filter((s) => !s.element);
    // a ListBox drops the theme look of its items: the class writes a transparent highlight for each state of ListBox.class ListBoxItem
    const listItems = d.type === 'ListBox' && !!d.cls;
    const itemSel = (st) => base + ' ListBoxItem' + st + ' /template/ ContentPresenter#PART_ContentPresenter';
    const itemBg = (st) => { const r = (S.resources || []).find((x) => x.kind === 'style' && x.key === itemSel(st)); const s = r && (r.setters || []).find((x) => x.property === 'Background'); return s ? s.value : ''; };
    const bare = listItems
      ? [':pointerover', ':pressed', ':selected', ':selected:pointerover', ':selected:pressed', ':selected:focus'].every((st) => /^transparent$/i.test(itemBg(st)))
      : !!(rules.normal && (rules.normal.setters || []).some((s) => s.element && s.property === 'Template'));
    const family = Object.values(rules).find((r) => r.source);
    const file = d.compSource || (family ? family.source : 'App.axaml');
    const stateLabel = (st) => (STATE_LABELS.find((s) => s[0] === st) || [st, st])[1];
    d.activity = d.activity || ['Editing ' + base];
    dlg.setAttribute('aria-label', 'Edit ' + base);
    // the canvas draws controls with this class in the state being edited
    setClassForced(recSel || dropdown || tab === 'normal' ? null : { type: d.type, cls: d.cls, state: tab });

    // every change goes to the extension and is noted in the activity list
    const send = (msg, text) => {
      d.activity.unshift(text || (msg.type === 'editStyle' ? 'Changed ' + (msg.selector || base) : msg.type));
      d.activity = d.activity.slice(0, 7);
      bridge.send(msg);
    };
    const edit = (property, value) => {
      const said = value ? property + ' (' + stateLabel(tab) + ') set to ' + value : property + ' removed from ' + stateLabel(tab);
      if (rule) send({ type: 'editStyle', source: rule.source, selector, property, value }, said);
      else if (!value) return;
      else if (tab === 'normal' && d.type && d.cls && !d.compSource && !S.comp) send({ type: 'addResource', kind: 'styleClass', name: d.cls, control: d.type, property, value }, said);
      else send({ type: 'editStyle', source: file, selector, property, value }, said);
    };
    const ctx = { d, rules, rule, file, selector, tab, base, edit, send };

    // a value input with a picker of the resources that fit the property
    const valueInput = (prop, v, key, onCommit) => {
      const wrapV = el('div', 'class-val');
      const def = propDefFor(pType, typeof prop === 'function' ? prop() : prop);
      const choices = def && def.kind === 'bool' ? ['True', 'False'] : def && (def.kind === 'enum' || def.kind === 'tristate') && def.values ? def.values : null;
      if (choices) {
        const sel = el('select', 'cs-in class-choice');
        sel.dataset.focusKey = key;
        sel.setAttribute('aria-label', 'Value');
        const list = v && !choices.includes(v) ? [v].concat(choices) : choices;
        if (!v) { const o0 = el('option', '', 'Choose'); o0.value = ''; sel.appendChild(o0); }
        for (const c of list) { const o = el('option', '', c); o.value = c; sel.appendChild(o); }
        sel.value = v || '';
        if (onCommit.onChange) sel.addEventListener('change', () => onCommit(sel.value));
        wrapV.appendChild(sel);
        return { wrap: wrapV, input: sel };
      }
      const sw = valueSwatch(v);
      sw.classList.add('cs-sw');
      const inp = el('input', 'cs-in mono');
      inp.type = 'text';
      inp.value = v || '';
      inp.dataset.focusKey = key;
      inp.placeholder = 'Value, or pick a resource';
      inp.addEventListener('input', () => { const n = valueSwatch(inp.value); sw.className = n.className + ' cs-sw'; sw.style.background = n.style.background; });
      // a colour is taken as Avalonia writes it, #AARRGGBB included, and without its # too
      const isColorProp = resourceKindsForProp(typeof prop === 'function' ? prop() : prop).includes('brush');
      const typed = () => { const t = inp.value.trim(); const c = isColorProp ? normalizeColorText(t) : t; if (c !== t) inp.value = c; return c; };
      const err = el('div', 'cs-err');
      err.setAttribute('role', 'alert');
      err.hidden = true;
      const guarded = () => {
        const t = typed();
        const msg = valueProblemFor(pType, typeof prop === 'function' ? prop() : prop, t);
        err.hidden = !msg; err.textContent = msg;
        inp.classList.toggle('bad', !!msg);
        if (!msg) onCommit(t);
      };
      inp.addEventListener('input', () => { if (!err.hidden) { const m = valueProblemFor(pType, typeof prop === 'function' ? prop() : prop, inp.value.trim()); err.hidden = !m; err.textContent = m; inp.classList.toggle('bad', !!m); } });
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') guarded(); });
      if (onCommit.onChange) inp.addEventListener('change', guarded);
      const th = themedBrush(v);
      // a colour that is not a light and dark resource: its swatch opens the picker
      if (isColorProp && !th) {
        const pb = colorPickButton(typeof prop === 'function' ? prop() : prop, () => inp.value, (c) => { inp.value = c; inp.dispatchEvent(new Event('input')); guarded(); }, 'cs-sw cs-sw-pick');
        inp.addEventListener('input', () => pb.refresh());
        wrapV.appendChild(pb);
      } else wrapV.appendChild(sw);
      if (th) { const dk = valueSwatch(th.res.themes.Dark.value); dk.classList.add('cs-sw'); dk.title = 'Dark: ' + th.res.themes.Dark.value; sw.title = 'Light: ' + th.res.themes.Light.value; sw.style.background = colorToCss(th.res.themes.Light.value) || sw.style.background; wrapV.appendChild(dk); }
      wrapV.appendChild(inp);
      wrapV.appendChild(err);
      if ((typeof prop === 'function' ? prop() : prop) === 'FontFamily') {
        const fb = el('button', 'cs-tb cs-fontpick', 'Fonts');
        fb.type = 'button';
        fb.title = 'Choose from the fonts on this computer or the project, or load a font file';
        fb.addEventListener('click', () => openFontMenu(fb, { resources: true, current: inp.value, onPick: (val) => { inp.value = val; inp.dispatchEvent(new Event('input')); onCommit(val); } }));
        wrapV.appendChild(fb);
      }
      const kinds = resourceKindsForProp(typeof prop === 'function' ? prop() : prop);
      const opts = (S.resources || []).filter((r) => kinds.includes(r.kind));
      if (opts.length) {
        const pick = el('select', 'cs-in class-res');
        pick.title = 'Use a resource';
        pick.setAttribute('aria-label', 'Use a resource');
        const o0 = el('option', '', 'Resource'); o0.value = ''; pick.appendChild(o0);
        for (const r of opts) { const o = el('option', '', r.key); o.value = r.key; pick.appendChild(o); }
        // the list shows the resource the value points at, and "Resource" for anything else
        const showPicked = () => {
          const m = /^\{\s*(?:Dynamic|Static)Resource\s+(?:ResourceKey=)?([^}\s]+)\s*\}$/.exec(inp.value.trim());
          pick.value = m && opts.some((r) => r.key === m[1]) ? m[1] : '';
        };
        showPicked();
        inp.addEventListener('input', showPicked);
        pick.addEventListener('change', () => {
          if (!pick.value) return;
          inp.value = '{DynamicResource ' + pick.value + '}';
          inp.dispatchEvent(new Event('input'));
          if (onCommit.onChange) onCommit(inp.value);
          else inp.focus();
        });
        wrapV.appendChild(pick);
      }
      return { wrap: wrapV, input: inp };
    };

    // ---- header
    let used = 0;
    if (S.tree && d.type) walk(S.tree, (n) => { if (n.local === d.type && (!d.cls || (n.attrs.Classes || '').split(/\s+/).includes(d.cls))) used++; });
    const head = el('header', 'cs-header');
    // back to where the studio was opened from: the designer, with the selection as it was
    const back = csBtn('cs-tb cs-back class-back', '', 'Back to the designer (Esc)');
    back.setAttribute('aria-label', 'Back to the designer');
    back.innerHTML = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M10 3L5 8l5 5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg><span>Back</span>';
    back.addEventListener('click', () => closeClassDialog());
    head.appendChild(back);
    head.appendChild(el('span', 'cs-kicker', d.cls ? 'Styled class' : 'Control style'));
    if (d.compSource && S.comp) {
      const crumb = csBtn('cs-tb cs-crumb class-crumb', S.comp.name + ' \u203a', 'Back to ' + S.comp.name);
      crumb.addEventListener('click', () => closeClassDialog());
      head.appendChild(crumb);
    }
    const title = el('div', 'cs-title');
    title.appendChild(document.createTextNode(d.type || 'Any control'));
    if (d.cls && d.renaming) title.appendChild(classRenameField(d));
    else if (d.cls) { title.appendChild(el('span', 'cs-dot', '.')); title.appendChild(document.createTextNode(d.cls)); }
    head.appendChild(title);
    head.appendChild(el('span', 'cs-pill class-used', d.type ? 'Used by ' + used + (used === 1 ? ' control' : ' controls') : 'Every control'));
    head.appendChild(el('span', 'cs-saved', d.compSource && S.comp ? 'Only inside ' + S.comp.name + ', saved in ' + file : family ? 'Saved in ' + file : 'Saved to App.axaml when you add a property'));
    head.appendChild(el('span', 'cs-spacer'));
    const everyRule = (S.resources || []).filter((r) => {
      if (r.kind !== 'style') return false;
      const f = styleFamily(r.key);
      return f && f.type === d.type && f.cls === d.cls;
    });
    if (everyRule.length && d.cls && !d.renaming) {
      const ren = csBtn('cs-tb class-rename', 'Rename', 'Rename ' + base + ': its rules, states and the controls that have it follow');
      ren.addEventListener('click', () => { d.renaming = true; drawClassDialog(); });
      head.appendChild(ren);
    }
    if (everyRule.length) {
      const what = d.cls ? 'class' : 'style';
      const del = csBtn('cs-tb dng class-delete', 'Delete ' + what, 'Remove ' + base + ' and all its states (' + everyRule.length + (everyRule.length === 1 ? ' rule' : ' rules') + ')');
      // two clicks: the first asks, the second deletes
      del.addEventListener('click', () => {
        if (!del.classList.contains('confirm')) {
          del.classList.add('confirm');
          del.textContent = 'Delete ' + everyRule.length + (everyRule.length === 1 ? ' rule' : ' rules') + '? Click again';
          return;
        }
        bridge.send({ type: 'removeStyleClass', base, sources: [...new Set(everyRule.map((r) => r.source).filter(Boolean))] });
        closeClassDialog();
      });
      del.addEventListener('blur', () => { del.classList.remove('confirm'); del.textContent = 'Delete ' + what; });
      head.appendChild(del);
    }
    const done = csBtn('cs-tb pri class-done', 'Done');
    done.addEventListener('click', () => closeClassDialog());
    head.appendChild(done);
    dlg.appendChild(head);

    const main = el('div', 'cs-main');
    dlg.appendChild(main);

    // ---- left: what the class has
    const nav = el('nav', 'cs-nav');
    nav.setAttribute('aria-label', 'Parts of the class');
    const group = (label) => nav.appendChild(el('div', 'cs-h', label));
    const node2 = (cls, label, right, on, onClick) => {
      const b = csBtn('cs-node ' + cls + (on ? ' on' : ''), '');
      b.appendChild(el('span', '', label));
      const r = el('span', 'cs-node-right', right.text);
      if (right.color) r.style.color = right.color;
      b.appendChild(r);
      b.addEventListener('click', onClick);
      nav.appendChild(b);
      return b;
    };
    // picking one of the class's own states stops recording the component's state: the class itself is edited again
    const go = (patch) => () => { if (recSel && patch.panel === 'state') compSetRec(null); Object.assign(d, patch); d.q = ''; d.pending = null; d.draft = null; drawClassDialog(); };
    const canBare = !!d.cls && (BARE_TYPES.includes(d.type) || d.type === 'ListBox');
    group('Default look');
    node2('class-default', 'Theme look', canBare ? { text: bare ? 'Removed' : 'On', color: bare ? '#e2c08d' : '#8fd19e' } : { text: 'Fixed' }, panel === 'default', go({ panel: 'default' }));
    group('States');
    const all = statesFor(d.type, Object.keys(rules));
    const listed = all.filter(([st]) => st === 'normal' || rules[st] || d.opened.includes(st));
    // Copy the properties of one state, Paste them into another (of this class or another one)
    const clip = S.stateClip;
    const isSource = (st) => clip && clip.type === d.type && clip.cls === d.cls && clip.state === st;
    const pasteInto = (st) => {
      if (!clip) return;
      const target = rules[st];
      const sel = base + STATE_PSEUDO[st];
      send({ type: 'editStyle', source: target ? target.source : file, selector: sel, setters: clip.setters.map((s) => ({ property: s.property, value: s.value })) }, 'Pasted ' + clip.setters.length + (clip.setters.length === 1 ? ' property' : ' properties') + ' from ' + clip.label + ' into ' + stateLabel(st));
      if (!d.opened.includes(st)) d.opened.push(st);
      S.stateClip = null;
      Object.assign(d, { panel: 'state', state: st, q: '', pending: null, draft: null });
      drawClassDialog();
    };
    const copyFrom = (st) => {
      const r = rules[st];
      const setters = ((r && r.setters) || []).filter((s) => !s.element && s.property);
      if (!setters.length) return;
      S.stateClip = { type: d.type, cls: d.cls, state: st, label: (d.cls ? base : d.type) + ' ' + stateLabel(st), setters: setters.map((s) => ({ property: s.property, value: s.value })) };
      drawClassDialog();
      const first = document.querySelector('.class-dialog .cs-clip .class-paste-into');
      if (first) first.focus();
    };
    const stateMenu = (st, n) => (e) => {
      e.preventDefault();
      const items = [];
      if (n) items.push({ label: 'Copy properties', hint: n + (n === 1 ? ' value' : ' values'), run: () => copyFrom(st) });
      if (clip && !isSource(st)) items.push({ label: 'Paste properties', hint: 'from ' + clip.label, run: () => pasteInto(st) });
      if (items.length) showContextMenu(e.clientX, e.clientY, items);
    };
    for (const [st] of listed) {
      const r = rules[st];
      const n = r && r.setters ? r.setters.filter((s) => !s.element).length : 0;
      const b = node2('class-state' + (n ? ' has' : ''), stateLabel(st), { text: n ? n + (n === 1 ? ' value' : ' values') : 'nothing set' }, !recSel && panel === 'state' && st === tab, go({ panel: 'state', state: st }));
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', panel === 'state' && st === tab ? 'true' : 'false');
      b.dataset.state = st;
      b.title = base + STATE_PSEUDO[st] + (n ? ' (' + n + ' set)' : ', nothing set yet');
      if (recSel) continue;
      // the row: the state, then Copy (or Paste while something is copied) on the right
      const row = el('div', 'cs-state-row' + (isSource(st) ? ' copied' : ''));
      nav.insertBefore(row, b);
      row.appendChild(b);
      b.addEventListener('contextmenu', stateMenu(st, n));
      const act = clip && !isSource(st)
        ? csBtn('cs-state-act class-state-paste', 'Paste', 'Paste ' + clip.setters.length + ' from ' + clip.label + ' into ' + stateLabel(st))
        : n ? csBtn('cs-state-act class-state-copy' + (isSource(st) ? ' on' : ''), isSource(st) ? 'Copied' : 'Copy', 'Copy the ' + n + ' properties of ' + stateLabel(st)) : null;
      if (act) {
        act.dataset.state = st;
        act.setAttribute('aria-label', act.title);
        act.addEventListener('click', (e) => { e.stopPropagation(); if (act.classList.contains('class-state-paste')) pasteInto(st); else if (!isSource(st)) copyFrom(st); });
        row.appendChild(act);
      }
    }
    // while something is copied: where it can go, the states not added yet included
    if (clip && !recSel) {
      const box = el('div', 'cs-clip');
      box.setAttribute('role', 'group');
      box.setAttribute('aria-label', 'Paste copied properties');
      const line = el('div', 'cs-clip-line');
      line.appendChild(el('span', 'cs-clip-text', 'Copied ' + clip.setters.length + (clip.setters.length === 1 ? ' property' : ' properties') + ' from ' + clip.label));
      const cancel = csBtn('cs-ib class-clip-cancel', '\u00d7', 'Forget what was copied');
      cancel.setAttribute('aria-label', 'Forget what was copied');
      cancel.addEventListener('click', () => { S.stateClip = null; drawClassDialog(); });
      line.appendChild(cancel);
      box.appendChild(line);
      const targets = el('div', 'cs-chips');
      for (const [st] of all) {
        if (isSource(st)) continue;
        const ch = csBtn('cs-chip class-paste-into', stateLabel(st), 'Paste into ' + base + STATE_PSEUDO[st]);
        ch.dataset.state = st;
        ch.addEventListener('click', () => pasteInto(st));
        targets.appendChild(ch);
      }
      box.appendChild(el('div', 'cs-clip-hint', 'Paste into'));
      box.appendChild(targets);
      nav.appendChild(box);
    }
    const more = all.filter(([st]) => !listed.some((l) => l[0] === st));
    if (more.length && !(clip && !recSel)) {
      const chips = el('div', 'cs-chips cs-nav-chips');
      for (const [st] of more) {
        const ch = csBtn('cs-chip dash class-state-add', '+ ' + stateLabel(st), 'Add a ' + stateLabel(st).toLowerCase() + ' state to ' + base);
        ch.dataset.state = st;
        ch.addEventListener('click', go({ panel: 'state', state: st }));
        chips.appendChild(ch);
      }
      nav.appendChild(chips);
    }
    // the colour resources this class points at
    const refKeys = new Set();
    for (const r of Object.values(rules)) for (const s of (r.setters || [])) { const m = /^\{\s*(?:DynamicResource|StaticResource)\s+([^}\s]+)\s*\}$/.exec(String(s.value).trim()); if (m) refKeys.add(m[1]); }
    const allColors = (S.resources || []).filter((r) => (r.kind === 'brush' || r.kind === 'color') && r.source !== 'Fluent theme');
    const colorRes = allColors.filter((r) => refKeys.has(r.key));
    const otherColors = allColors.filter((r) => !refKeys.has(r.key));
    group('Colors');
    if (itemSet) {
      const nDd = DD_PARTS.reduce((n, pt) => { const r = (S.resources || []).find((x) => x.kind === 'style' && x.key === base + pt[1]); return n + (r ? (r.setters || []).filter((x) => !x.element).length : 0); }, 0);
      node2('class-dropdown' + (nDd ? ' has' : ''), itemSet.title, { text: nDd ? nDd + (nDd === 1 ? ' value' : ' values') : 'nothing set' }, dropdown, go({ panel: 'dropdown' }));
    }
    node2('class-colors', 'Color resources', { text: String(allColors.length) }, panel === 'colors', go({ panel: 'colors' }));
    group('Motion');
    const nTrans = rules.normal && rules.normal.transitions ? rules.normal.transitions.length : 0;
    node2('class-trans-node', 'Animate changes', { text: nTrans + (nTrans === 1 ? ' property' : ' properties') }, panel === 'trans', go({ panel: 'trans' }));
    const animNow = rules.normal && rules.normal.animation ? rules.normal.animation.preset : 'none';
    node2('class-anim-node', 'When class is added', { text: animNow === 'none' ? 'None' : animNow === 'custom' ? 'Custom' : (PRESET_LABELS.find((p) => p[0] === animNow) || [0, animNow])[1] }, panel === 'added', go({ panel: 'added' }));
    main.appendChild(nav);

    // ---- centre: the control in both themes, and what was written
    const centre = el('section', 'cs-centre class-preview');
    const bar = el('div', 'cs-bar');
    // which themes are previewed: both side by side, or one with the whole width
    const view = S.studioThemes || 'both';
    const seg = el('div', 'cs-seg class-themes');
    seg.setAttribute('role', 'radiogroup');
    seg.setAttribute('aria-label', 'Preview themes');
    for (const [k, text] of [['both', 'Both'], ['light', 'Light'], ['dark', 'Dark']]) {
      const b = csBtn('cs-segb' + (view === k ? ' on' : ''), text, k === 'both' ? 'The light and the dark theme side by side' : 'Only the ' + k + ' theme');
      b.dataset.view = k;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(view === k));
      b.addEventListener('click', () => { S.studioThemes = k; persist(); drawClassDialog(); });
      seg.appendChild(b);
    }
    bar.appendChild(seg);
    const showing = el('span', 'cs-muted', 'Showing: ');
    showing.appendChild(el('b', '', tab === 'normal' ? 'Normal' : stateLabel(tab)));
    bar.appendChild(showing);
    bar.appendChild(el('span', 'cs-spacer'));
    const replay = csBtn('cs-tb class-replay', d.cls ? 'Replay: Classes.Add' : 'Replay', 'Plays the animation the class has, as it plays when a control gets the class');
    bar.appendChild(replay);
    centre.appendChild(bar);
    const panes = el('div', 'cs-panes');
    const pane = (theme, label) => {
      const p = el('div', 'cs-pane theme-pane-' + theme);
      p.appendChild(el('div', 'cs-pane-label', label));
      const prev = S.theme;
      S.theme = theme;
      const dr = d.draft && d.draft.mode === 'themes' && d.colorOpen === d.draft.prop && d.draft.tab === tab ? d.draft : null;
      const drawn = dr ? { [dr.prop]: theme === 'dark' ? dr.dark : dr.light } : {};
      // the Dropdown panel draws the ComboBox open, its values (and a colour being picked) on the list
      let popup = null;
      if (dropdown) {
        popup = { part: ddPart[0] };
        for (const pt of DD_PARTS) { const r = (S.resources || []).find((x) => x.kind === 'style' && x.key === base + pt[1]); popup[pt[0]] = r ? ruleAttrs(r) : {}; }
        popup[ddPart[0]] = Object.assign({}, popup[ddPart[0]], drawn);
      }
      const over = dropdown ? {} : Object.assign({}, recSel ? ruleAttrs(rule) : {}, drawn);
      try { p.appendChild(previewControl(d.type, d.cls, dropdown ? (d.type === 'ComboBox' ? 'dropdownopen' : 'normal') : recSel ? 'normal' : tab, Object.keys(over).length ? over : null, popup)); } finally { S.theme = prev; }
      panes.appendChild(p);
      return p;
    };
    if (view !== 'dark') pane('light', 'Light theme');
    if (view !== 'light') pane('dark', 'Dark theme');
    panes.classList.toggle('one', view !== 'both');
    centre.appendChild(panes);
    const hint = [];
    if (tab === 'normal' && (rules.hover || rules.pressed)) hint.push('Point at it or press it to try ' + [rules.hover ? 'hover' : '', rules.pressed ? 'pressed' : ''].filter(Boolean).join(' and ') + '.');
    centre.appendChild(el('div', 'cs-hint', hint.join(' ') || base + (tab === 'normal' ? '' : ', ' + stateLabel(tab).toLowerCase())));
    replay.addEventListener('click', () => {
      const a = rules.normal && rules.normal.animation;
      const frames = a && PRESET_FRAMES[a.preset];
      if (!frames) { toast('No animation to replay. Pick one in When class is added.'); return; }
      panes.querySelectorAll('.class-stage-ctl').forEach((e) => { if (e.animate) e.animate(frames, { duration: a.ms || 600, iterations: a.iter === 0 ? Infinity : a.iter || 1, easing: 'ease-out' }); });
    });
    const navGrip = el('div', 'cs-resizer');
    main.appendChild(navGrip);
    makeResizer(navGrip, { panels: () => [nav], dir: 1, key: 'csNav', min: 200, max: 520, share: 0.3, label: 'the class list' });
    main.appendChild(centre);

    // ---- right: the part being edited
    const side = el('aside', 'cs-panel');
    const PANEL_TITLES = { default: ['Theme look', 'what the theme draws'], colors: ['Color resources', 'Light and dark tones'], trans: ['Animate changes', 'Transitions'], added: ['When class is added', 'Animations'] };
    const sh = el('div', 'cs-panel-head');
    sh.appendChild(el('div', 'cs-panel-title', panel === 'state' ? stateLabel(tab) + ' state' : dropdown ? itemSet.title : PANEL_TITLES[panel][0]));
    sh.appendChild(el('div', 'cs-muted class-none', panel === 'state' ? 'Writes ' + selector : dropdown ? ddPart[4] + ' Writes ' + selector : PANEL_TITLES[panel][1]));
    side.appendChild(sh);
    if (dropdown) {
      const seg = el('div', 'cs-seg class-dd-parts');
      seg.setAttribute('role', 'radiogroup');
      seg.setAttribute('aria-label', 'Part of the dropdown');
      for (const pt of DD_PARTS) {
        const b = csBtn('cs-segb class-dd-part' + (pt === ddPart ? ' on' : ''), pt[2], pt[4]);
        b.dataset.part = pt[0];
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', String(pt === ddPart));
        b.addEventListener('click', () => { d.ddPart = pt[0]; d.q = ''; d.pending = null; d.draft = null; d.colorOpen = null; drawClassDialog(); });
        seg.appendChild(b);
      }
      side.appendChild(seg);
    }
    if (recSel) {
      const rb = el('div', 'cs-banner cs-rec class-rec');
      rb.appendChild(el('span', 'cs-banner-text', 'Recording ' + compStateLabel(S.compRec) + ': what you set here applies to ' + base + ' only while ' + S.comp.name + ' is ' + compStateLabel(S.compRec).toLowerCase() + ', over the class. Pick a state on the left to edit the class itself.'));
      side.appendChild(rb);
    }

    if (panel === 'state' || dropdown) {
      // values set on the control this was opened from: move them into the class
      const own = node ? node.compFrom || node.attrs : null;
      const locals = node && d.cls && tab === 'normal' && !recSel && !dropdown ? styleablePropsFor(d.type).map((p) => p.name).filter((p) => own[p] !== undefined && own[p] !== '') : [];
      if (locals.length) {
        const own = el('div', 'cs-banner class-locals');
        const headRow = el('div', 'cs-banner-row class-locals-head');
        headRow.appendChild(el('span', 'cs-banner-text', 'The ' + node.local + ' sets ' + locals.join(', ') + ' on itself.'));
        if (locals.length > 1) {
          const all2 = csBtn('cs-tb class-move-all', 'Move all', 'Move ' + locals.join(', ') + ' into ' + base);
          all2.addEventListener('click', () => send({ type: 'moveToClass', path: node.path, cls: d.cls, props: locals, source: rule ? rule.source : file }, 'Moved ' + locals.join(', ') + ' into ' + base));
          headRow.appendChild(all2);
        }
        own.appendChild(headRow);
        for (const p of locals) {
          const line = el('div', 'cs-banner-row class-local');
          line.appendChild(el('span', 'cs-banner-prop', p));
          line.appendChild(el('span', 'class-local-val mono', own[p]));
          const mv = csBtn('cs-tb class-move', 'Move to .' + d.cls, 'Take ' + p + ' off this ' + node.local + ' and set it on ' + base);
          mv.addEventListener('click', () => send({ type: 'moveToClass', path: node.path, cls: d.cls, props: [p], source: rule ? rule.source : file }, 'Moved ' + p + ' into ' + base));
          line.appendChild(mv);
          own.appendChild(line);
        }
        if (setters.some((st) => locals.includes(st.property))) own.appendChild(el('div', 'cs-note', 'A value set here wins over the class, so the class value for the same property does not show on this control.'));
        side.appendChild(own);
      }

      const have = new Set(setters.map((s) => s.property));
      const q = (d.q || '').trim().toLowerCase();
      const shown = q ? setters.filter((s) => (s.property + ' ' + (PROP_WORDS[s.property] || '')).toLowerCase().includes(q)) : setters;
      const bar2 = el('div', 'cs-search-bar class-search-bar');
      const si = el('input', 'cs-in cs-search class-search');
      si.type = 'text';
      si.value = d.q || '';
      si.dataset.focusKey = 'class-search';
      si.placeholder = 'Search properties set in this state';
      si.setAttribute('aria-label', 'Search properties set in this state');
      si.addEventListener('input', () => { d.q = si.value; drawClassDialog(); });
      bar2.appendChild(si);
      if (q) { const cl = csBtn('cs-tb', 'Clear'); cl.addEventListener('click', () => { d.q = ''; drawClassDialog(); }); bar2.appendChild(cl); }
      side.appendChild(bar2);
      const hrow = el('div', 'cs-hrow');
      hrow.appendChild(el('div', 'cs-h', q ? 'Matching set properties (' + shown.length + ')' : (dropdown ? 'Set on ' + ddPart[2].toLowerCase() : 'Set in ' + stateLabel(tab)) + ' (' + setters.length + ')'));
      const openAdd = csBtn('cs-tb pri class-add-open', '+ Add property', 'Choose a property to set in ' + selector);
      openAdd.addEventListener('click', () => openAddPropertyModal({
        type: pType, selector, have,
        onPick: (name) => {
          const v = defaultValueFor(name, propDefFor(pType, name));
          if (v) { d.colorOpen = resourceKindsForProp(name).includes('brush') ? name : null; d.draft = null; edit(name, v); }
          else { d.pending = name; drawClassDialog(); const f = dlg.querySelector('[data-focus-key="pending-value"]'); if (f) f.focus(); }
        },
      }));
      hrow.appendChild(openAdd);
      side.appendChild(hrow);

      // a property chosen in the Add property window that needs a value before it can be written
      if (d.pending && !have.has(d.pending)) {
        const pl = el('div', 'pr cs-pending class-pending');
        const line = el('div', 'cs-pr-line');
        line.appendChild(el('span', 'style-prop cs-grow', d.pending));
        const submitP = (v) => { if (!v) return; const p = d.pending; d.pending = null; edit(p, v); };
        const pv = valueInput(d.pending, '', 'pending-value', submitP);
        line.appendChild(pv.wrap);
        const ok = csBtn('cs-tb pri class-add-go', '+ Set');
        ok.addEventListener('click', () => submitP(pv.input.value.trim()));
        line.appendChild(ok);
        const cx = csBtn('cs-ib class-x', '×', 'Cancel');
        cx.setAttribute('aria-label', 'Cancel adding ' + d.pending);
        cx.addEventListener('click', () => { d.pending = null; drawClassDialog(); });
        line.appendChild(cx);
        pl.appendChild(line);
        side.appendChild(pl);
      }
      if (!setters.length && !d.pending) side.appendChild(el('div', 'cs-muted class-none class-empty', tab === 'normal' ? 'No properties yet. Use Add property.' : 'No ' + stateLabel(tab).toLowerCase() + ' effect yet. Use Add property.'));
      else if (setters.length && !shown.length) side.appendChild(el('div', 'cs-muted class-none class-empty', 'No property set in this state matches "' + d.q.trim() + '". Use Add property to set a new one.'));
      for (const st of shown) {
        const isColor = resourceKindsForProp(st.property).includes('brush');
        const open = isColor && d.colorOpen === st.property;
        const row = el('div', 'pr style-set' + (open ? ' on' : ''));
        const line = el('div', 'cs-pr-line');
        // the order of the setters is the order in the file: drag the grip, or Alt+Up / Alt+Down on it
        if (rule && !q) {
          const names = setters.map((s) => s.property);
          const grip = csBtn('cs-grip class-grip', '\u2807', 'Drag to change the order, or press Alt+Up or Alt+Down');
          grip.setAttribute('aria-label', 'Move ' + st.property + '. Alt+Up or Alt+Down changes its order in ' + selector);
          grip.dataset.focusKey = 'grip:' + st.property;
          grip.draggable = true;
          const moveTo = (from, to) => {
            const next = names.slice();
            next.splice(to, 0, next.splice(from, 1)[0]);
            if (next.every((n, i) => n === names[i])) return;
            send({ type: 'reorderStyle', source: rule.source, selector, order: next }, st.property + ' moved ' + (to < from ? 'up' : 'down') + ' in ' + stateLabel(tab));
          };
          const clearMarks = () => dlg.querySelectorAll('.style-set.drop-before, .style-set.drop-after').forEach((r) => r.classList.remove('drop-before', 'drop-after'));
          grip.addEventListener('dragstart', (ev) => {
            d.dragProp = st.property;
            row.classList.add('dragging');
            if (ev.dataTransfer) { ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/plain', st.property); if (ev.dataTransfer.setDragImage) ev.dataTransfer.setDragImage(row, 8, 8); }
          });
          grip.addEventListener('dragend', () => { d.dragProp = null; row.classList.remove('dragging'); clearMarks(); });
          const after = (ev) => { const r = row.getBoundingClientRect(); return ev.clientY > r.top + r.height / 2; };
          row.addEventListener('dragover', (ev) => {
            if (!d.dragProp || d.dragProp === st.property) return;
            ev.preventDefault();
            if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'move';
            clearMarks();
            row.classList.add(after(ev) ? 'drop-after' : 'drop-before');
          });
          row.addEventListener('dragleave', (ev) => { if (!row.contains(ev.relatedTarget)) row.classList.remove('drop-before', 'drop-after'); });
          row.addEventListener('drop', (ev) => {
            const from = names.indexOf(d.dragProp);
            d.dragProp = null;
            clearMarks();
            if (from < 0) return;
            ev.preventDefault();
            const at = names.indexOf(st.property);
            // the index in the list once the dragged row is taken out
            const to = (after(ev) ? at + 1 : at) - (from < at ? 1 : 0);
            moveTo(from, to);
          });
          grip.addEventListener('keydown', (e) => {
            if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
            e.preventDefault();
            const i = names.indexOf(st.property);
            const j = e.key === 'ArrowUp' ? i - 1 : i + 1;
            if (j >= 0 && j < names.length) moveTo(i, j);
          });
          line.appendChild(grip);
        }
        const nm = csBtn('cs-pr-name style-prop', st.property);
        nm.setAttribute('aria-expanded', open ? 'true' : 'false');
        if (isColor) { nm.title = 'Edit the color, or make it light and dark'; nm.addEventListener('click', () => { d.colorOpen = open ? null : st.property; d.draft = null; drawClassDialog(); }); }
        line.appendChild(nm);
        const def = propDefFor(pType, st.property);
        if (def && def.kind) line.appendChild(el('span', 'cs-pr-kind', String(def.kind)));
        const commit = (v) => { if (v && v !== st.value) edit(st.property, v); };
        commit.onChange = true;
        const vi = valueInput(st.property, st.value, 'set:' + st.property, commit);
        line.appendChild(vi.wrap);
        if (/^-?[\d.]+(\s*,\s*-?[\d.]+){0,3}$/.test(String(st.value).trim()) && !isColor) {
          const less = csBtn('cs-ib class-step', '-', 'Less'); less.setAttribute('aria-label', 'Less ' + st.property);
          const plus = csBtn('cs-ib class-step', '+', 'More'); plus.setAttribute('aria-label', 'More ' + st.property);
          const by = st.property === 'Opacity' ? 0.05 : 1;
          less.addEventListener('click', () => edit(st.property, st.property === 'Opacity' ? String(Math.min(1, Math.max(0, Math.round((parseFloat(st.value) - by) * 100) / 100))) : stepNumbers(st.value, -by)));
          plus.addEventListener('click', () => edit(st.property, st.property === 'Opacity' ? String(Math.min(1, Math.max(0, Math.round((parseFloat(st.value) + by) * 100) / 100))) : stepNumbers(st.value, by)));
          line.appendChild(less);
          line.appendChild(plus);
        }
        const rm = csBtn('cs-ib class-x', '×', 'Remove ' + st.property + ' from ' + selector);
        rm.setAttribute('aria-label', rm.title);
        rm.addEventListener('click', () => edit(st.property, null));
        line.appendChild(rm);
        row.appendChild(line);
        if (open) row.appendChild(colorEditor(ctx, st));
        side.appendChild(row);
      }
      if (rule && tab !== 'normal') {
        const rmState = csBtn('cs-tb dng class-remove', 'Remove ' + stateLabel(tab).toLowerCase() + ' effect', 'Remove the rule ' + selector + ' from ' + rule.source);
        rmState.addEventListener('click', () => { d.state = 'normal'; d.opened = d.opened.filter((s) => s !== tab); send({ type: 'editStyle', source: rule.source, selector, remove: true }, stateLabel(tab) + ' state removed'); });
        const wrapRm = el('div', 'cs-footer-actions');
        wrapRm.appendChild(rmState);
        side.appendChild(wrapRm);
      }
    }

    if (panel === 'default') {
      side.appendChild(el('div', 'cs-text', canBare
        ? (d.type === 'ListBox'
          ? 'The Fluent theme highlights the items of a ListBox on hover, press and selection, also the ones made from ItemsSource. Remove it to show no highlight, then style your own with the item template. Put this class on the ListBox.'
          : d.type === 'ComboBox'
          ? 'The Fluent theme draws the box, its border, arrow and dropdown of a ComboBox, and changes them on hover and when open. Remove it to start from a plain box with your own colors: the text, an arrow and the dropdown stay. Style the open list in Dropdown.'
          : d.type === 'TextBox'
          ? 'The Fluent theme draws a background, border, padding and minimum size on a TextBox, and changes the border on hover and focus. Remove it to keep only the text and its placeholder. Your own values and states still apply.'
          : 'The Fluent theme draws a background, border, padding and minimum size on a ' + d.type + ', and changes them on hover and press. Remove it to start from the content alone. Your own values and states still apply.')
        : 'This ' + (d.cls ? 'class' : 'style') + ' sits on top of the theme look, so values it does not set come from the Fluent theme. Only a style class of a control that shows content, such as a Button or a TextBox, can drop the theme look.'));
      if (canBare) {
        const seg = el('div', 'cs-seg');
        const keep = csBtn('cs-segb class-bare-keep' + (bare ? '' : ' on'), 'Keep theme look', 'Take the template out of ' + base + ', and the starting values it added');
        const drop = csBtn('cs-segb class-bare-go' + (bare ? ' on' : ''), 'Remove default look', 'Give ' + base + ' a template that is only its content, with no background, border or padding to start from');
        const flag = listItems ? 'itemsBare' : 'bare';
        keep.addEventListener('click', () => { if (bare) send({ type: 'editStyle', source: rule ? rule.source : file, selector: base, [flag]: false }, 'Theme look restored'); });
        drop.addEventListener('click', () => { if (!bare) send({ type: 'editStyle', source: rules.normal ? rules.normal.source : file, selector: base, [flag]: true }, listItems ? 'Item highlight removed' : 'Default look removed, a plain template was written'); });
        seg.appendChild(keep);
        seg.appendChild(drop);
        side.appendChild(seg);
        side.appendChild(el('div', 'cs-text ' + (bare ? 'warn' : 'good'), bare
          ? (listItems ? 'Done: the items of a ListBox with this class show no theme highlight on hover, press or selection.' : 'Done: the class has a template that is only its content. No theme hover, pressed or selected effect, and no theme padding or border.')
          : 'The class sits on top of the theme look, so unset values come from Fluent.'));
      }
    }

    if (panel === 'colors') {
      side.appendChild(el('div', 'cs-muted', 'Colors with a light tone and a dark tone. Properties point at them, so one change updates every state and both themes.'));
      const uses = (key) => { let n = 0; for (const r of Object.values(rules)) for (const s of (r.setters || [])) if (s.value === '{DynamicResource ' + key + '}') n++; return n; };
      const useFor = ['Background', 'Foreground', 'BorderBrush'];
      const section = (title) => side.appendChild(el('div', 'cs-h cs-res-head', title));
      const listed = colorRes.concat(otherColors);
      listed.forEach((r, i) => {
        if (i === 0 && colorRes.length) section('Used by this class');
        if (i === colorRes.length && otherColors.length) section(colorRes.length ? 'More in this project' : 'In this project');
        const open = d.resOpen === r.key;
        const row = el('div', 'pr cs-res' + (open ? ' on' : ''));
        const line = el('div', 'cs-pr-line');
        const nm = csBtn('cs-pr-name', r.key);
        nm.addEventListener('click', () => { d.resOpen = open ? null : r.key; drawClassDialog(); });
        line.appendChild(nm);
        line.appendChild(el('span', 'cs-pr-kind', 'used by ' + uses(r.key) + ' ' + (uses(r.key) === 1 ? 'property' : 'properties')));
        const sw = (v) => { const s = el('span', 'cs-sw'); s.style.background = colorToCss(v) || 'transparent'; return s; };
        if (r.themes && r.themes.Light && r.themes.Dark) { line.appendChild(sw(r.themes.Light.value)); line.appendChild(sw(r.themes.Dark.value)); }
        else line.appendChild(sw(r.value));
        // delete: the extension asks first, and says how many uses in the project would lose it
        const del = () => { if (d.resOpen === r.key) d.resOpen = null; send({ type: 'deleteResource', what: 'resource', key: r.key, source: r.source || 'App.axaml' }, 'Asked to delete ' + r.key); };
        const x = csBtn('cs-ib class-x class-res-delete', '\u00d7', 'Delete ' + r.key + ' from ' + (r.source || 'App.axaml'));
        x.setAttribute('aria-label', x.title);
        x.addEventListener('click', (e) => { e.stopPropagation(); del(); });
        line.appendChild(x);
        row.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          showContextMenu(e.clientX, e.clientY, [
            { label: open ? 'Close' : 'Edit tones', run: () => { d.resOpen = open ? null : r.key; drawClassDialog(); } },
            { label: 'Rename key...', run: () => bridge.send({ type: 'renameResource', key: r.key, source: r.source || 'App.axaml' }) },
            '-',
            { label: 'Delete ' + r.key, danger: true, run: del },
          ]);
        });
        row.appendChild(line);
        if (open) {
          const box = el('div', 'cs-color');
          if (r.themes && r.themes.Light && r.themes.Dark) {
            const src = r.source || 'App.axaml';
            for (const theme of ['Light', 'Dark']) box.appendChild(toneCard(theme + ' theme tone', r.themes[theme].value, (v) => send({ type: 'setBrushTone', key: r.key, theme, value: v, source: src }, r.key + ' ' + theme.toLowerCase() + ' tone is now ' + v)));
            const sugs = el('div', 'cs-actions');
            const sug = csBtn('cs-tb', 'Suggest dark from light');
            sug.addEventListener('click', () => { const v = suggestDarkTone(hexOfValue(r.themes.Light.value)); send({ type: 'setBrushTone', key: r.key, theme: 'Dark', value: v, source: src }, r.key + ' dark tone suggested as ' + v); });
            const sugL = csBtn('cs-tb', 'Suggest light from dark');
            sugL.addEventListener('click', () => { const v = suggestLightTone(hexOfValue(r.themes.Dark.value)); send({ type: 'setBrushTone', key: r.key, theme: 'Light', value: v, source: src }, r.key + ' light tone suggested as ' + v); });
            sugs.appendChild(sug);
            sugs.appendChild(sugL);
            box.appendChild(sugs);
          } else {
            box.appendChild(el('div', 'cs-muted', r.key + ' is one color for both themes. Give it a dark tone to make it light and dark.'));
            const mk = csBtn('cs-tb', 'Add a dark tone');
            mk.addEventListener('click', () => send({ type: 'setBrushTone', key: r.key, theme: 'Dark', value: suggestDarkTone(hexOfValue(r.value)), source: r.source || 'App.axaml' }, r.key + ' now has a dark tone'));
            box.appendChild(mk);
          }
          const use = el('div', 'cs-chips class-use-for');
          use.appendChild(el('span', 'cs-muted', 'Use for'));
          for (const p of useFor) {
            const on = rules.normal && (rules.normal.setters || []).some((s) => s.property === p && s.value === '{DynamicResource ' + r.key + '}');
            const ch = csBtn('cs-chip' + (on ? ' on' : ''), p, on ? p + ' already uses ' + r.key : 'Set ' + p + ' of the class to ' + r.key);
            ch.dataset.prop = p;
            ch.addEventListener('click', () => { if (!on) edit(p, '{DynamicResource ' + r.key + '}'); });
            use.appendChild(ch);
          }
          box.appendChild(use);
          const n = uses(r.key);
          const delRow = el('div', 'cs-actions cs-res-danger');
          const delBtn = csBtn('cs-tb dng class-res-delete-full', 'Delete resource', 'Delete ' + r.key + ' from ' + (r.source || 'App.axaml'));
          delBtn.addEventListener('click', () => { d.resOpen = null; send({ type: 'deleteResource', what: 'resource', key: r.key, source: r.source || 'App.axaml' }, 'Asked to delete ' + r.key); });
          delRow.appendChild(delBtn);
          if (n) delRow.appendChild(el('span', 'cs-muted', 'This class uses it in ' + n + (n === 1 ? ' property' : ' properties') + '; they would have no color.'));
          box.appendChild(delRow);
          row.appendChild(box);
        }
        side.appendChild(row);
      });
      if (!listed.length) side.appendChild(el('div', 'cs-muted class-empty', 'This project has no color resource yet. Open a color property and choose Save as resource, or make one here.'));
      const nr = el('div', 'cs-callout');
      nr.appendChild(el('div', 'cs-callout-title', 'New color resource'));
      const draft = d.newColor = d.newColor || { name: '', light: '#2F6FED', dark: suggestDarkTone('#2F6FED') };
      const ni = el('input', 'cs-in mono class-new-color-name');
      ni.type = 'text'; ni.placeholder = 'Name, such as PrimaryBackground'; ni.value = draft.name;
      ni.setAttribute('aria-label', 'New color name');
      ni.addEventListener('input', () => { draft.name = ni.value.replace(/[^A-Za-z0-9_]/g, ''); });
      nr.appendChild(ni);
      nr.appendChild(toneCard('Light theme tone', draft.light, (v) => { draft.light = v; }));
      nr.appendChild(toneCard('Dark theme tone', draft.dark, (v) => { draft.dark = v; }));
      const err = el('div', 'cs-err class-color-err');
      const mk = csBtn('cs-tb pri class-new-color', '+ New color resource');
      mk.addEventListener('click', () => {
        if (!/^[A-Za-z_]\w*$/.test(draft.name)) { err.textContent = 'Use a name of letters and digits, such as PrimaryBackground.'; return; }
        if ((S.resources || []).some((x) => x.key === draft.name && x.source !== 'Fluent theme')) { err.textContent = draft.name + ' is already a resource. Pick another name.'; return; }
        const name = draft.name;
        d.newColor = null;
        send({ type: 'addResources', kind: 'brush', items: [{ name, value: draft.light, theme: 'Light' }, { name, value: draft.dark, theme: 'Dark' }] }, 'Resource ' + name + ' created, light ' + draft.light + ', dark ' + draft.dark);
      });
      nr.appendChild(mk);
      nr.appendChild(err);
      side.appendChild(nr);
    }

    if (panel === 'trans') transitionsPanel(ctx, side);
    if (panel === 'added') animationPanel(ctx, side);

    const sideGrip = el('div', 'cs-resizer');
    main.appendChild(sideGrip);
    makeResizer(sideGrip, { panels: () => [side], dir: -1, key: 'csPanel', min: 320, max: 1000, share: 0.55, label: 'the edit panel' });
    main.appendChild(side);
    side.scrollTop = panelScroll;
    if (focusKey) { const f = dlg.querySelector('[data-focus-key="' + focusKey + '"]'); if (f) { f.focus(); if (f.type === 'text' && f.setSelectionRange) { try { f.setSelectionRange(f.value.length, f.value.length); } catch (e) { /* not selectable */ } } } }
  }

  /** "State style" at the end of the Properties tab: a colour or value for hover, pressed, focus, selected or disabled. */
  function stateStyleForm(node) {
    const box = el('div', 'state-form');
    box.appendChild(el('div', 'state-head', 'State style'));
    const row = el('div', 'state-row');
    const state = el('select', 'pg-input');
    for (const [v, label] of [['hover', 'Hover'], ['pressed', 'Pressed'], ['focus', 'Focus'], ['selected', 'Selected'], ['disabled', 'Disabled']]) {
      const o = el('option', '', label); o.value = v; state.appendChild(o);
    }
    const prop = el('select', 'pg-input');
    for (const p of ['Background', 'Foreground', 'BorderBrush', 'Opacity']) { const o = el('option', '', p); o.value = p; prop.appendChild(o); }
    const value = el('input', 'pg-input');
    value.type = 'text';
    value.placeholder = 'Color, number or {DynamicResource Key}. Empty clears it.';
    const apply = el('button', 'pg-btn', 'Apply');
    apply.title = 'Writes a Style for this control in its own Styles, so it changes only this control';
    const isColor = () => prop.value !== 'Opacity';
    apply.addEventListener('click', () => bridge.send({ type: 'setStateStyle', path: node.path, state: state.value, property: prop.value, value: isColor() ? normalizeColorText(value.value) : value.value.trim() }));
    const valuePick = colorPickButton('State value', () => value.value, (c) => { value.value = c; }, 'state-pick');
    value.addEventListener('input', () => valuePick.refresh());
    prop.addEventListener('change', () => { valuePick.hidden = !isColor(); });
    row.appendChild(state);
    row.appendChild(prop);
    box.appendChild(row);
    const vline = el('div', 'pg-color');
    vline.appendChild(valuePick);
    vline.appendChild(value);
    box.appendChild(vline);
    box.appendChild(apply);
    return box;
  }

  function buildProps(host, nodes) {
    const props = commonProps(nodes);
    const locked = new Set(nodes.flatMap((n) => n.locked));
    const groups = new Map();
    if (S.propsAlpha) groups.set('', props.slice().sort((a, b) => a.name.localeCompare(b.name)));
    else {
      const order = ['Design', 'Navigation bar', 'Appearance', 'Brush', 'Text', 'Layout', 'Behavior', 'Data', 'Window Style', 'Other'];
      for (const p of props) { if (!groups.has(p.category)) groups.set(p.category, []); groups.get(p.category).push(p); }
      const sorted = new Map([...groups.entries()].sort((a, b) => (order.indexOf(a[0]) + 100) % 100 - (order.indexOf(b[0]) + 100) % 100));
      groups.clear();
      sorted.forEach((v, k) => groups.set(k, v));
    }
    groups.forEach((list, cat) => {
      const sec = el('div', 'pg-cat');
      sec.dataset.cat = cat;
      if (cat) {
        const head = el('div', 'pg-cat-head', cat);
        head.addEventListener('click', () => sec.classList.toggle('closed'));
        sec.appendChild(head);
      }
      const body = el('div', 'pg-cat-body');
      if (cat === 'Navigation bar' && nodes.length === 1 && nodes[0] === S.tree && (S.tree.local === 'ContentPage' || S.tree.local === 'NavigationPage')) body.appendChild(navPreviewRow());
      for (const p of list) body.appendChild(propRow(p, nodes, locked.has(p.name)));
      sec.appendChild(body);
      host.appendChild(sec);
    });
  }

  /** Style classes the project defines that apply to a control of this type, with the setters they set. */
  function applicableClasses(typeName) {
    const out = new Map();
    for (const r of S.resources || []) {
      if (r.kind !== 'style') continue;
      const m = /^([A-Za-z_]\w*)?\.([A-Za-z_][\w-]*)(:[\w-]+)?$/.exec(r.key);
      if (!m || m[3]) continue;
      if (m[1] && m[1] !== typeName) continue;
      if (out.has(m[2])) continue;
      // where it works: only inside this component, or the file it is saved in
      const own = S.comp && !S.template && sameSource(r.source, S.comp.source);
      const where = own ? 'Only inside ' + S.comp.name : String(r.source || 'App.axaml').split(/[\\/]/).pop();
      out.set(m[2], { name: m[2], forType: m[1] || '', where, own: !!own });
    }
    return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  /**
   * The Classes field: a chip per class with its remove button, then a field to add one. Typing shows the classes
   * that fit the control, each with where it works, and offers a new name as it is typed. Returns the add field.
   */
  function classPicker(cell, row, v0, commit, typeName) {
    const box = el('div', 'cls-field');
    const chips = el('div', 'cls-chips');
    const add = el('input', 'cls-add');
    add.type = 'text';
    add.spellcheck = false;
    add.setAttribute('aria-label', 'Add a class');
    add.setAttribute('role', 'combobox');
    add.setAttribute('aria-autocomplete', 'list');
    add.setAttribute('aria-expanded', 'false');
    box.appendChild(chips);
    box.appendChild(add);
    cell.appendChild(box);
    let cur = [];
    let mixed = false;
    let pop = null;
    let active = 0;
    let opts = [];
    const set = (list) => commit(list.join(' '));
    const draw = (v) => {
      mixed = !!v.mixed;
      cur = mixed ? [] : String(v.value || '').split(/\s+/).filter(Boolean);
      chips.textContent = '';
      for (const c of cur) {
        const chip = el('span', 'cls-chip');
        chip.appendChild(el('span', 'cls-chip-name', c));
        const x = el('button', 'cls-chip-x', '\u00d7');
        x.type = 'button';
        x.setAttribute('aria-label', 'Remove class ' + c);
        x.addEventListener('click', (e) => { e.stopPropagation(); set(cur.filter((k) => k !== c)); });
        chip.appendChild(x);
        chips.appendChild(chip);
      }
      add.placeholder = mixed ? 'Mixed' : cur.length ? 'Add' : 'Add a class';
    };
    const closePop = () => {
      if (pop) pop.remove();
      pop = null;
      add.setAttribute('aria-expanded', 'false');
      add.removeAttribute('aria-activedescendant');
    };
    const pick = (name) => {
      if (!name) return;
      const next = mixed ? [name] : cur.includes(name) ? cur : cur.concat([name]);
      add.value = '';
      closePop();
      set(next);
    };
    const openPop = () => {
      const q = add.value.trim();
      const have = new Set(cur);
      const fits = applicableClasses(typeName).filter((c) => !have.has(c.name) && (!q || c.name.toLowerCase().includes(q.toLowerCase())));
      opts = fits.map((c) => ({ name: c.name, where: c.where, own: c.own, forType: c.forType }));
      if (q && /^[A-Za-z_][\w-]*$/.test(q) && !opts.some((o) => o.name === q) && !have.has(q)) opts.push({ name: q, fresh: true });
      if (!pop) {
        pop = el('div', 'cls-pop');
        pop.id = 'cls-pop';
        pop.setAttribute('role', 'listbox');
        pop.setAttribute('aria-label', 'Classes for ' + (typeName || 'this control'));
        document.getElementById('app').appendChild(pop);
      }
      pop.textContent = '';
      const r = box.getBoundingClientRect();
      // under the field, as wide as it, kept inside the window
      const w = Math.max(200, r.width);
      pop.style.width = w + 'px';
      pop.style.left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) + 'px';
      pop.style.top = r.bottom + 4 + 'px';
      if (!opts.length) pop.appendChild(el('div', 'cls-empty', q ? 'Use letters, digits and dashes.' : 'No classes for ' + (typeName || 'this control') + ' yet. Type a name to add one.'));
      active = Math.min(active, Math.max(0, opts.length - 1));
      opts.forEach((o, i) => {
        const b = el('button', 'cls-opt' + (i === active ? ' on' : '') + (o.fresh ? ' fresh' : ''));
        b.type = 'button';
        b.id = 'cls-opt-' + i;
        b.setAttribute('role', 'option');
        b.setAttribute('aria-selected', String(i === active));
        b.appendChild(el('span', 'cls-opt-name', o.fresh ? 'Add \u201c' + o.name + '\u201d' : o.name));
        b.appendChild(el('span', 'cls-opt-where' + (o.own ? ' own' : ''), o.fresh ? 'no style yet' : o.where));
        b.addEventListener('mousedown', (e) => e.preventDefault());
        b.addEventListener('click', () => pick(o.name));
        pop.appendChild(b);
      });
      add.setAttribute('aria-expanded', 'true');
      if (opts.length) add.setAttribute('aria-activedescendant', 'cls-opt-' + active);
    };
    add.addEventListener('focus', () => { active = 0; openPop(); });
    add.addEventListener('input', () => { active = 0; openPop(); });
    add.addEventListener('blur', () => setTimeout(closePop, 0));
    add.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!pop) openPop();
        if (opts.length) { active = (active + (e.key === 'ArrowDown' ? 1 : opts.length - 1)) % opts.length; openPop(); }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const typed = add.value.trim();
        if (pop && opts[active]) pick(opts[active].name);
        else if (/^[A-Za-z_][\w-]*$/.test(typed)) pick(typed);
      } else if (e.key === 'Escape') {
        if (pop) { e.stopPropagation(); closePop(); }
      } else if (e.key === 'Backspace' && !add.value && cur.length) {
        set(cur.slice(0, -1));
      } else if (e.key === ' ' || e.key === ',') {
        // a space or comma ends a class name
        const typed = add.value.trim();
        if (typed) { e.preventDefault(); if (/^[A-Za-z_][\w-]*$/.test(typed)) pick(typed); }
      }
    });
    box.addEventListener('mousedown', (e) => { if (e.target === box || e.target === chips) { e.preventDefault(); add.focus(); } });
    row.clsRefresh = (v) => draw(v);
    draw(v0);
    return add;
  }

  /**
   * The columns (or rows) of one Grid as a list: each with its size (Auto, *, 2*, 120) and its Min and Max. A change
   * sends every track (setGridTracks); the host writes them short, or as definition elements when a limit is set.
   */
  function gridTrackEditor(node, prop) {
    const isRow = prop === 'RowDefinitions';
    const what = isRow ? 'row' : 'column';
    const dim = isRow ? 'Height' : 'Width';
    const tracks = ((node.tracks && node.tracks[prop]) || []).map((t) => Object.assign({}, t));
    const box = el('div', 'gt-editor');
    box.dataset.prop = prop;
    const send = () => bridge.send({ type: 'setGridTracks', path: node.path, prop, tracks: tracks.map((t) => Object.assign({ size: t.size }, t.min ? { min: t.min } : {}, t.max ? { max: t.max } : {})) });
    const SIZE_RE = /^(auto|\d*\.?\d*\*|\d+(\.\d+)?)$/i;
    const LIM_RE = /^(\d+(\.\d+)?)?$/;
    if (tracks.length) {
      const head = el('div', 'gt-row gt-head');
      for (const h of ['', 'Size', 'Min ' + dim.toLowerCase(), 'Max ' + dim.toLowerCase(), '']) head.appendChild(el('span', '', h));
      box.appendChild(head);
    }
    tracks.forEach((t, i) => {
      const r = el('div', 'gt-row');
      r.dataset.index = String(i);
      r.appendChild(el('span', 'gt-n', String(i + 1)));
      const field = (key, ph, re, msg) => {
        const inp = el('input', 'pg-input gt-' + key);
        inp.type = 'text';
        inp.value = t[key] || '';
        inp.placeholder = ph;
        inp.spellcheck = false;
        inp.setAttribute('aria-label', (key === 'size' ? 'Size' : key === 'min' ? 'Min' + dim : 'Max' + dim) + ' of ' + what + ' ' + (i + 1));
        inp.addEventListener('change', () => {
          const v = inp.value.trim();
          if (!re.test(v) || (key === 'size' && !v)) { toast(msg); inp.value = t[key] || ''; return; }
          const next = Object.assign({}, t, { [key]: v || undefined });
          if (next.min && next.max && Number(next.min) > Number(next.max)) { toast('Min' + dim + ' of ' + what + ' ' + (i + 1) + ' is larger than its Max' + dim + '.'); inp.value = t[key] || ''; return; }
          const nv = key === 'size' && /^auto$/i.test(v) ? 'Auto' : v || undefined;
          if ((nv || '') === (t[key] || '')) return;
          t[key] = nv;
          send();
        });
        inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); inp.dispatchEvent(new Event('change')); } if (e.key === 'Escape') { inp.value = t[key] || ''; inp.blur(); } });
        r.appendChild(inp);
      };
      field('size', '*', SIZE_RE, 'A size is Auto, *, 2* or a number such as 120.');
      field('min', 'None', LIM_RE, 'Min' + dim + ' is a number of 0 or more, or empty for none.');
      field('max', 'None', LIM_RE, 'Max' + dim + ' is a number of 0 or more, or empty for none.');
      const del = el('button', 'gt-del', '\u00d7');
      del.type = 'button';
      del.title = 'Remove ' + what + ' ' + (i + 1);
      del.setAttribute('aria-label', del.title);
      del.addEventListener('click', () => { tracks.splice(i, 1); send(); });
      r.appendChild(del);
      box.appendChild(r);
    });
    const add = el('button', 'pg-btn gt-add', 'Add ' + what);
    add.type = 'button';
    add.addEventListener('click', () => { if (!tracks.length) tracks.push({ size: '*' }); tracks.push({ size: '*' }); send(); });
    add.title = tracks.length ? 'Adds a * ' + what + ' at the end' : 'Splits the Grid into two * ' + what + 's';
    box.appendChild(add);
    return box;
  }

  /** The text form of a Grid's columns or rows, "*,Auto,120", as the short attribute writes it. */
  function tracksText(node, prop) {
    return ((node.tracks && node.tracks[prop]) || []).map((t) => t.size).join(',');
  }
  /**
   * The old way: the columns or rows typed as text. Min and Max stay with their column by position, so a limit is
   * not lost by typing the sizes.
   */
  function gridTrackText(node, prop) {
    const isRow = prop === 'RowDefinitions';
    const box = el('div', 'gt-text');
    const inp = el('input', 'pg-input gt-text-input mono');
    inp.type = 'text';
    inp.spellcheck = false;
    inp.value = tracksText(node, prop);
    inp.placeholder = isRow ? 'Auto,*' : '*,Auto';
    inp.setAttribute('aria-label', isRow ? 'Row heights' : 'Column widths');
    const SIZE_RE = /^(auto|\d*\.?\d*\*|\d+(\.\d+)?)$/i;
    const commit = () => {
      const parts = inp.value.split(',').map((x) => x.trim()).filter(Boolean);
      if (inp.value.trim() === tracksText(node, prop)) return;
      const bad = parts.find((x) => !SIZE_RE.test(x));
      if (bad) { toast('"' + bad + '" is not a size. Use Auto, *, 2* or a number, separated by commas.'); inp.value = tracksText(node, prop); return; }
      const old = (node.tracks && node.tracks[prop]) || [];
      const tracks = parts.map((size, i) => Object.assign({ size: /^auto$/i.test(size) ? 'Auto' : size }, old[i] && old[i].min ? { min: old[i].min } : {}, old[i] && old[i].max ? { max: old[i].max } : {}));
      bridge.send({ type: 'setGridTracks', path: node.path, prop, tracks });
    };
    inp.addEventListener('change', commit);
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } if (e.key === 'Escape') { inp.value = tracksText(node, prop); inp.blur(); } });
    box.appendChild(inp);
    const limited = ((node.tracks && node.tracks[prop]) || []).filter((t) => t.min || t.max).length;
    if (limited) box.appendChild(el('div', 'gt-note', limited + (limited === 1 ? (isRow ? ' row has' : ' column has') : (isRow ? ' rows have' : ' columns have')) + ' a Min or Max, kept by position. Switch to List to change them.'));
    return box;
  }
  /** The Columns or Rows row of one Grid: a List | Text switch, then the list or the text box. */
  function gridTracksRow(p, node) {
    const row = el('div', 'pg-row pg-row-tracks');
    row.dataset.prop = p.name;
    const isRow = p.name === 'RowDefinitions';
    const label = el('div', 'pg-label', isRow ? 'Rows' : 'Columns');
    label.title = p.name;
    if (node.tracks && node.tracks[p.name] && node.tracks[p.name].length) label.classList.add('is-set');
    const cell = el('div', 'pg-cell');
    const seg = el('div', 'gt-mode');
    seg.setAttribute('role', 'radiogroup');
    seg.setAttribute('aria-label', (isRow ? 'Rows' : 'Columns') + ' as');
    for (const [mode, text, tip] of [['list', 'List', 'Each ' + (isRow ? 'row' : 'column') + ' with its size, Min and Max'], ['text', 'Text', 'Typed as text, such as ' + (isRow ? 'Auto,*' : '*,Auto')]]) {
      const on = (mode === 'text') === !!S.trackText;
      const b = el('button', 'gt-mode-b' + (on ? ' on' : ''), text);
      b.type = 'button';
      b.title = tip;
      b.dataset.mode = mode;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(on));
      b.addEventListener('click', () => {
        if ((mode === 'text') === !!S.trackText) return;
        S.trackText = mode === 'text';
        persist();
        document.querySelectorAll('#props-body .pg-row-tracks').forEach((r) => { if (r.refreshTracks) r.refreshTracks(true); });
      });
      seg.appendChild(b);
    }
    cell.appendChild(seg);
    let body = null;
    const draw = () => {
      const fresh = S.trackText ? gridTrackText(node, p.name) : gridTrackEditor(node, p.name);
      if (body) body.replaceWith(fresh); else cell.appendChild(fresh);
      body = fresh;
      seg.querySelectorAll('.gt-mode-b').forEach((b) => { const on = (b.dataset.mode === 'text') === !!S.trackText; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
    };
    draw();
    // after a change the node comes back new: the list is drawn again from it, unless a box in it is being typed in
    row.refreshTracks = (force, fresh) => {
      if (fresh) node = fresh;
      const mark = focusMark(row);
      const has = node.tracks && node.tracks[p.name] && node.tracks[p.name].length;
      label.classList.toggle('is-set', !!has);
      draw();
      if (mark && !force) focusRestore(row, mark);
    };
    row.appendChild(label);
    row.appendChild(cell);
    const desc = () => { $('#props-desc').textContent = ''; $('#props-desc').appendChild(el('b', '', p.name)); $('#props-desc').appendChild(el('div', '', isRow ? 'The rows: each has a height (Auto, *, 2* or a number) and can have a MinHeight and a MaxHeight.' : 'The columns: each has a width (Auto, *, 2* or a number) and can have a MinWidth and a MaxWidth.')); };
    row.addEventListener('mouseenter', desc);
    row.addEventListener('focusin', desc);
    return row;
  }

  function propRow(p, nodes, isLocked) {
    if ((p.name === 'ColumnDefinitions' || p.name === 'RowDefinitions') && nodes.length === 1 && nodes[0].local === 'Grid') return gridTracksRow(p, nodes[0]);
    const row = el('div', 'pg-row');
    row.dataset.prop = p.name;
    // the page's NavigationPage settings get short names; the tooltip keeps the property
    const label = el('div', 'pg-label', p.category === 'Navigation bar' ? (NAV_LABELS[p.name] || p.name.replace(/^NavigationPage\./, '')) : p.name);
    label.title = p.name;
    const cell = el('div', 'pg-cell');
    const v = valueOf(nodes, p.name);
    const set = v.value !== undefined && !v.mixed;
    if (set || v.mixed) label.classList.add('is-set');
    const commit = (val) => {
      const targets = selectedNodes().map((n) => n.path);
      setProps(targets, { [p.name]: val === '' || val === null ? null : val });
    };
    let input;
    const defaultText = p.default !== undefined ? p.default : '';
    const choices = p.kind === 'bool' ? ['True', 'False'] : p.kind === 'tristate' ? ['True', 'False', ''] : p.values;
    if (p.kind === 'enum' || p.kind === 'bool' || p.kind === 'tristate') {
      input = el('select', 'pg-input');
      const blank = el('option', '', v.mixed ? '' : defaultText ? `(${defaultText})` : '');
      blank.value = '';
      input.appendChild(blank);
      for (const c of choices) {
        if (c === '' && p.kind === 'tristate') continue;
        const o = el('option', '', c); o.value = c; input.appendChild(o);
      }
      input.value = v.value || '';
      if (v.value && !choices.includes(v.value)) { const o = el('option', '', v.value); o.value = v.value; input.appendChild(o); input.value = v.value; }
      input.addEventListener('change', () => commit(input.value));
    } else if (p.kind === 'color') {
      const wrap = el('div', 'pg-color');
      input = el('input', 'pg-input'); input.type = 'text'; input.value = v.value || '';
      const sw = colorPickButton(p.name, () => input.value, (c) => { input.value = c; commit(c); }, 'pg-swatch', (c) => { input.value = c; });
      input.addEventListener('input', () => sw.refresh());
      input.addEventListener('change', () => { const c = normalizeColorText(input.value); input.value = c; sw.refresh(); commit(c); });
      wrap.appendChild(sw); wrap.appendChild(input);
      cell.appendChild(wrap);
    } else if (p.name === 'Classes') {
      input = classPicker(cell, row, v, commit, nodes[0] ? nodes[0].local : '');
    } else if (p.kind === 'image') {
      const wrap = el('div', 'pg-color');
      input = el('input', 'pg-input'); input.type = 'text'; input.value = v.value || '';
      input.addEventListener('change', () => commit(input.value.trim()));
      const btn = el('button', 'pg-btn', '...');
      btn.title = 'Pick an image or icon and import it into the project Assets folder';
      btn.addEventListener('click', () => bridge.send({ type: 'pickImage', paths: selectedNodes().map((n) => n.path), prop: p.name }));
      wrap.appendChild(input); wrap.appendChild(btn);
      cell.appendChild(wrap);
    } else if (p.name === 'Data' && nodes.length === 1 && (nodes[0].local === 'PathIcon' || nodes[0].local === 'Path')) {
      const wrap = el('div', 'pg-color');
      input = el('input', 'pg-input'); input.type = 'text'; input.value = v.value || '';
      input.placeholder = 'Path geometry data';
      input.addEventListener('change', () => commit(input.value.trim()));
      const btn = el('button', 'pg-btn', 'Icons...');
      btn.title = 'Browse all 7,000+ icons';
      btn.addEventListener('click', () => openIconPicker(v.value || '', (d) => { input.value = d; commit(d); }));
      wrap.appendChild(input); wrap.appendChild(btn);
      cell.appendChild(wrap);
    } else {
      input = el('input', 'pg-input'); input.type = 'text';
      input.value = v.value || '';
      if (p.name === 'FontSize') input.setAttribute('list', 'font-sizes');
      if (p.kind === 'number') input.placeholder = defaultText && defaultText !== 'NaN' ? defaultText : 'Auto';
      else if (defaultText) input.placeholder = defaultText;
      input.addEventListener('change', () => {
        const val = input.value.trim();
        if (p.kind === 'number' && val !== '') {
          const revert = (msg) => { toast(msg); input.value = v.value || ''; };
          // Avalonia has no "Auto" for sizes (that is WPF); an empty value means automatic, so clear the property
          if (/^auto$/i.test(val) && /^(Min|Max)?(Width|Height)$/.test(p.name)) { commit(''); return; }
          const wholeMin = /^Grid\.(RowSpan|ColumnSpan)$/.test(p.name) ? 1 : /^Grid\.(Row|Column)$/.test(p.name) ? 0 : null;
          if (wholeMin !== null) {
            if (!/^\d+$/.test(val) || +val < wholeMin) { revert(`${p.name} must be a whole number of at least ${wholeMin}.`); return; }
          } else if (!/^(-?\d+(\.\d+)?|NaN|Infinity)$/i.test(val)) { revert(`${p.name} must be a number.`); return; }
        }
        commit(val);
      });
    }
    if (p.kind === 'text' && S.bindables && S.bindables.props.length && !isLocked) {
      // binding picker: public string properties of the data class
      const wrap = el('div', 'pg-color');
      cell.appendChild(wrap);
      wrap.appendChild(input);
      wrap.appendChild(bindSelect(v));
    }
    // brushes, colors and corner radii can reference a resource from the project or the Fluent theme
    if (!isLocked && input && (p.kind === 'color' || p.kind === 'corner' || p.kind === 'font')) {
      let wrap = input.parentElement && input.parentElement.classList.contains('pg-color') ? input.parentElement : null;
      if (!wrap) { wrap = el('div', 'pg-color'); cell.appendChild(wrap); wrap.appendChild(input); }
      wrap.appendChild(p.kind === 'color' ? colorTrigger(p, v, commit) : p.kind === 'font' ? fontTrigger(p, v, commit) : resourceSelect(p, v, commit));
    }
    // "make this a resource": opens the new resource dialog with the value, a name and this property filled in
    const resKind = !isLocked && input && input.tagName === 'INPUT' ? resourceKindFor(p) : null;
    if (resKind) {
      let wrap = input.parentElement && input.parentElement.classList.contains('pg-color') ? input.parentElement : null;
      if (!wrap) { wrap = el('div', 'pg-color'); cell.appendChild(wrap); wrap.appendChild(input); }
      const mk = el('button', 'pg-mkres');
      mk.type = 'button';
      mk.title = 'Make ' + p.name + ' a resource you can reuse';
      mk.setAttribute('aria-label', mk.title);
      mk.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 13l9 5 9-5"/></svg>';
      mk.addEventListener('click', () => {
        const cur = input.value.trim();
        if (resKind === 'font') openFontsDialog({ prop: p.name, value: cur.startsWith('{') ? '' : cur, paths: nodes.map((x) => x.path) });
        else if (resKind === 'brush') openBulkDialog({ kind: 'brush', prop: p.name, value: cur.startsWith('{') ? '' : cur, paths: nodes.map((x) => x.path) });
        else openResourceDialog({ prop: p.name, kind: resKind, value: cur.startsWith('{') ? '' : cur });
      });
      wrap.appendChild(mk);
    }
    if (v.mixed && input && input.tagName === 'INPUT') input.placeholder = '(mixed)';
    const gradProp = p.kind === 'color' && nodes.length > 0 && /^(Background|Foreground|BorderBrush|Fill|Stroke|\w*Brush)$/.test(p.name);
    if (gradProp) {
      let wrap = input && input.parentElement && input.parentElement.classList.contains('pg-color') ? input.parentElement : cell;
      const gb = el('button', 'pg-grad');
      gb.type = 'button';
      gb.title = 'Edit ' + p.name + ' as a gradient';
      gb.setAttribute('aria-label', gb.title);
      gb.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 12h18M3 8h18M3 16h18" stroke-dasharray="1 3"/></svg>';
      gb.addEventListener('click', () => openGradientDialog(p.name, nodes));
      wrap.appendChild(gb);
    }
    const isGrad = nodes.length === 1 && nodes[0].gradients && nodes[0].gradients[p.name];
    if (isLocked && input) { input.disabled = true; input.title = isGrad ? 'A gradient. Use the gradient button to edit it.' : 'Defined through a property element. Edit it in the AXAML source.'; }
    if (!cell.contains(input)) cell.appendChild(input);
    // IsVisible inside a drawer: one switch for "only while the drawer is open", for icon only compact drawers
    if (p.name === 'IsVisible' && nodes.length && nodes.every(inDrawerPage) && !isLocked) {
      const lab = el('label', 'pg-whenopen');
      const chk = el('input'); chk.type = 'checkbox';
      chk.checked = !v.mixed && String(v.value || '').replace(/\s/g, '') === WHEN_OPEN.replace(/\s/g, '');
      chk.addEventListener('change', () => setProps(selectedNodes().map((n) => n.path), { IsVisible: chk.checked ? WHEN_OPEN : null }));
      lab.appendChild(chk);
      lab.appendChild(document.createTextNode(' Only while the drawer is open'));
      lab.title = 'Hides it when a Compact drawer is closed, so a title can disappear and leave just the icon';
      cell.appendChild(lab);
    }
    row.appendChild(label);
    row.appendChild(cell);
    const desc = () => { $('#props-desc').textContent = ''; $('#props-desc').appendChild(el('b', '', p.name)); $('#props-desc').appendChild(el('div', '', p.desc + (p.default !== undefined ? ` Default: ${p.default}.` : ''))); };
    row.addEventListener('mouseenter', desc);
    row.addEventListener('focusin', desc);
    return row;
  }

  // ------------------------------------------------------------------ colour picker
  // One picker for every colour field: a saturation and brightness square, a hue and an alpha slider, and two
  // boxes that take a colour as hex (Avalonia's #AARRGGBB), as rgb(47, 111, 237) or 47, 111, 237, or as a name.
  // Typing in either box moves the picker there. A pick is written as #RRGGBB, or #AARRGGBB when see-through.

  /** A colour as {r, g, b, a} (0 to 255), from hex, rgb()/rgba(), bare "r, g, b[, a]", a name or a resource; or null. */
  function parseColorInput(text) {
    const s = String(text ?? '').trim();
    if (!s) return null;
    const hx = colorHex(s);
    if (hx) {
      let h = hx.slice(1);
      if (h.length <= 4) h = h.split('').map((c) => c + c).join('');
      if (h.length === 6) h = 'FF' + h;
      return { a: parseInt(h.slice(0, 2), 16), r: parseInt(h.slice(2, 4), 16), g: parseInt(h.slice(4, 6), 16), b: parseInt(h.slice(6, 8), 16) };
    }
    const m = /^(?:rgba?\s*\(\s*)?(\d{1,3}(?:\.\d+)?)\s*[,\s]\s*(\d{1,3}(?:\.\d+)?)\s*[,\s]\s*(\d{1,3}(?:\.\d+)?)(?:\s*[,\s/]\s*(\d*(?:\.\d+)?%?))?\s*\)?$/i.exec(s);
    if (m && (/^rgb/i.test(s) || !/[()]/.test(s))) {
      const c = [m[1], m[2], m[3]].map(Number);
      if (c.some((n) => n > 255)) return null;
      let a = 255;
      if (m[4]) {
        const t = m[4];
        const n = parseFloat(t);
        if (!Number.isFinite(n)) return null;
        a = t.endsWith('%') ? n * 2.55 : n <= 1 ? n * 255 : n;
        if (a > 255) return null;
      }
      return { r: Math.round(c[0]), g: Math.round(c[1]), b: Math.round(c[2]), a: Math.round(a) };
    }
    const css = colorToCss(s);
    if (!css) return null;
    const rm = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/.exec(css);
    if (rm) return { r: +rm[1], g: +rm[2], b: +rm[3], a: rm[4] === undefined ? 255 : Math.round(parseFloat(rm[4]) * 255) };
    const h6 = toHex6(css);
    return h6 ? parseColorInput(h6) : null;
  }
  const hx2 = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0').toUpperCase();
  /** {r, g, b, a} as Avalonia writes it: #RRGGBB, or #AARRGGBB when it is see-through. */
  function formatColor(c) {
    return '#' + (c.a >= 255 ? '' : hx2(c.a)) + hx2(c.r) + hx2(c.g) + hx2(c.b);
  }
  /** A colour typed as rgb(...) or rgba(...) becomes hex; any other text is kept (a # is added to bare hex). */
  function normalizeColorText(t) {
    const s = String(t ?? '').trim();
    if (/^rgba?\s*\(/i.test(s)) { const c = parseColorInput(s); if (c) return formatColor(c); }
    return withHash(s);
  }
  function rgbToHsv({ r, g, b }) {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    let h = 0;
    if (d) h = mx === r ? ((g - b) / d + (g < b ? 6 : 0)) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: h * 60, s: mx ? d / mx : 0, v: mx };
  }
  function hsvToRgb(h, s, v) {
    const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
    return { r: Math.round(f(5) * 255), g: Math.round(f(3) * 255), b: Math.round(f(1) * 255) };
  }

  let cpAnchor = null;
  function closeColorPicker() {
    const p = document.querySelector('.cp-pop');
    if (p) { if (p._commit) p._commit(); p.remove(); }
    document.removeEventListener('mousedown', cpOutside, true);
    cpAnchor = null;
  }
  function cpOutside(e) {
    const p = document.querySelector('.cp-pop');
    if (p && !p.contains(e.target) && !(cpAnchor && cpAnchor.contains(e.target))) closeColorPicker();
  }
  /**
   * Opens the picker under anchor for opts.value. opts.onPick(value) gets each colour picked: when a drag ends, when a
   * slider is let go, and when a box is confirmed with Enter or by leaving it. opts.onInput(value), when given, also
   * gets the colour while it is dragged, for a live preview. opts.label names the field for screen readers.
   */
  function openColorPicker(anchor, opts) {
    if (cpAnchor === anchor && document.querySelector('.cp-pop')) { closeColorPicker(); return; }
    closeColorPicker();
    closeColorMenu();
    cpAnchor = anchor;
    const start = parseColorInput(opts.value) || parseColorInput(hexOfValue(opts.value)) || { r: 47, g: 111, b: 237, a: 255 };
    let hsv = rgbToHsv(start);
    let alpha = start.a;
    let last = formatColor(start);
    let dirty = false;
    const current = () => Object.assign(hsvToRgb(hsv.h, hsv.s, hsv.v), { a: alpha });

    const pop = el('div', 'cp-pop');
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', (opts.label ? opts.label + ': ' : '') + 'pick a color');
    const area = el('div', 'cp-area');
    area.tabIndex = 0;
    area.setAttribute('role', 'slider');
    area.setAttribute('aria-label', 'Saturation and brightness');
    const thumb = el('span', 'cp-thumb');
    area.appendChild(thumb);
    pop.appendChild(area);
    const slider = (cls, label, max) => {
      const r = el('input', 'cp-slider ' + cls);
      r.type = 'range'; r.min = '0'; r.max = String(max); r.step = '1';
      r.setAttribute('aria-label', label);
      pop.appendChild(r);
      return r;
    };
    const hue = slider('cp-hue', 'Hue', 360);
    const alp = slider('cp-alpha', 'Opacity', 100);
    const fields = el('div', 'cp-fields');
    const prev = el('span', 'cp-preview');
    fields.appendChild(prev);
    const box = (cls, label, hint) => {
      const l = el('label', 'cp-field');
      l.appendChild(el('span', 'cp-flabel', label));
      const i = el('input', 'cp-input mono ' + cls);
      i.type = 'text';
      i.spellcheck = false;
      i.placeholder = hint;
      i.setAttribute('aria-label', label);
      l.appendChild(i);
      fields.appendChild(l);
      return i;
    };
    const hexIn = box('cp-hex', 'Hex', '#2F6FED');
    const rgbIn = box('cp-rgb', 'RGB', '47, 111, 237');
    pop.appendChild(fields);
    const err = el('div', 'cp-err');
    err.hidden = true;
    pop.appendChild(err);

    const paint = (skip) => {
      const c = current();
      const pure = hsvToRgb(hsv.h, 1, 1);
      area.style.background = 'linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, rgb(' + pure.r + ',' + pure.g + ',' + pure.b + '))';
      thumb.style.left = (hsv.s * 100) + '%';
      thumb.style.top = ((1 - hsv.v) * 100) + '%';
      area.setAttribute('aria-valuetext', 'saturation ' + Math.round(hsv.s * 100) + '%, brightness ' + Math.round(hsv.v * 100) + '%');
      hue.value = String(Math.round(hsv.h));
      alp.value = String(Math.round(alpha / 2.55));
      alp.style.background = 'linear-gradient(to right, transparent, rgb(' + c.r + ',' + c.g + ',' + c.b + ')), repeating-conic-gradient(#c8c8c8 0 25%, #fff 0 50%) 0 0 / 8px 8px';
      paintSwatch(prev, 'rgba(' + c.r + ',' + c.g + ',' + c.b + ',' + (alpha / 255).toFixed(3) + ')');
      if (skip !== hexIn) hexIn.value = formatColor(c);
      if (skip !== rgbIn) rgbIn.value = c.r + ', ' + c.g + ', ' + c.b + (alpha < 255 ? ', ' + +(alpha / 255).toFixed(2) : '');
    };
    const live = () => { dirty = true; paint(); if (opts.onInput) opts.onInput(formatColor(current())); };
    const commit = () => {
      dirty = false;
      const v = formatColor(current());
      if (v === last) return;
      last = v;
      opts.onPick(v);
    };
    pop._commit = () => { if (dirty) commit(); };

    const fromPoint = (e) => {
      const b = area.getBoundingClientRect();
      if (!b.width || !b.height) return;
      hsv = { h: hsv.h, s: Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)), v: Math.max(0, Math.min(1, 1 - (e.clientY - b.top) / b.height)) };
      live();
    };
    area.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      area.focus();
      if (area.setPointerCapture && e.pointerId !== undefined) { try { area.setPointerCapture(e.pointerId); } catch { /* not capturable */ } }
      fromPoint(e);
      const move = (ev) => fromPoint(ev);
      const up = () => { area.removeEventListener('pointermove', move); area.removeEventListener('pointerup', up); area.removeEventListener('pointercancel', up); commit(); };
      area.addEventListener('pointermove', move);
      area.addEventListener('pointerup', up);
      area.addEventListener('pointercancel', up);
    });
    area.addEventListener('keydown', (e) => {
      const step = e.shiftKey ? 0.1 : 0.02;
      const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
      if (!d) return;
      e.preventDefault();
      hsv = { h: hsv.h, s: Math.max(0, Math.min(1, hsv.s + d[0])), v: Math.max(0, Math.min(1, hsv.v + d[1])) };
      live();
      commit();
    });
    hue.addEventListener('input', () => { hsv = { h: Number(hue.value) % 360, s: hsv.s, v: hsv.v }; live(); });
    hue.addEventListener('change', commit);
    alp.addEventListener('input', () => { alpha = Math.round(Number(alp.value) * 2.55); live(); });
    alp.addEventListener('change', commit);
    // typing moves the picker as soon as the text is a colour; Enter or leaving the box picks it
    for (const inp of [hexIn, rgbIn]) {
      const read = () => parseColorInput(inp.value);
      inp.addEventListener('input', () => {
        const c = read();
        inp.classList.toggle('bad', !c && !!inp.value.trim());
        err.hidden = true;
        if (!c) return;
        hsv = rgbToHsv(c);
        // a grey or black keeps the hue it had, so the square does not jump
        if (!hsv.s || !hsv.v) hsv.h = Number(hue.value) || 0;
        alpha = c.a;
        dirty = true;
        paint(inp);
        if (opts.onInput) opts.onInput(formatColor(current()));
      });
      const confirm = () => {
        if (!inp.value.trim()) return;
        if (!read()) { err.hidden = false; err.textContent = 'Type a color such as #2F6FED, #802F6FED, 47, 111, 237 or rgb(47, 111, 237).'; return; }
        paint();
        commit();
      };
      inp.addEventListener('change', confirm);
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); confirm(); } });
    }
    pop.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      closeColorPicker();
      if (anchor.isConnected && anchor.focus) anchor.focus();
    });
    paint();
    document.body.appendChild(pop);
    const r = anchor.getBoundingClientRect();
    const w = 248, hgt = 330;
    pop.style.left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) + 'px';
    const below = r.bottom + 4 + hgt <= window.innerHeight || r.top < hgt;
    pop.style.top = (below ? r.bottom + 4 : Math.max(8, r.top - hgt - 4)) + 'px';
    document.addEventListener('mousedown', cpOutside, true);
    hexIn.focus();
    hexIn.select();
    return pop;
  }
  /**
   * The swatch button of a colour field: it shows the colour and opens the picker. get() is the value now (any
   * colour text, a resource included); onPick(value) receives each colour picked.
   */
  function colorPickButton(label, get, onPick, cls, onInput) {
    const b = el('button', 'cp-swatch' + (cls ? ' ' + cls : ''));
    b.type = 'button';
    b.title = 'Pick a color';
    b.setAttribute('aria-label', label + ': pick a color');
    b.setAttribute('aria-haspopup', 'dialog');
    const show = (v) => { const c = parseColorInput(v); if (c) paintSwatch(b, 'rgba(' + c.r + ',' + c.g + ',' + c.b + ',' + (c.a / 255).toFixed(3) + ')'); else { b.style.background = ''; } b.classList.toggle('empty', !c); };
    show(get());
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      openColorPicker(b, { value: get(), label, onPick: (v) => { show(v); onPick(v); }, onInput: (v) => { show(v); if (onInput) onInput(v); } });
    });
    b.refresh = () => show(get());
    return b;
  }

  // ------------------------------------------------------------------ colour menu
  // One searchable menu for picking a colour: the project's colour and brush resources, the Fluent theme's, and the
  // named colours (Red, AliceBlue...). It replaces the browser's own dropdowns, which cannot be searched or styled.
  let cmAnchor = null;
  function closeColorMenu() {
    const m = document.querySelector('.cm-pop');
    if (m) m.remove();
    document.removeEventListener('mousedown', cmOutside, true);
    cmAnchor = null;
  }
  function cmOutside(e) {
    const m = document.querySelector('.cm-pop');
    if (m && !m.contains(e.target) && !(cmAnchor && cmAnchor.contains(e.target))) closeColorMenu();
  }
  /**
   * The CSS a resource's swatch shows: a resource with a light and a dark tone is split corner to corner, light
   * top left and dark bottom right; any other the color it has in the canvas theme.
   */
  function resourceCss(r) {
    const tones = themeTones(r);
    if (tones && !/gradient\(/.test(tones.light + tones.dark)) return 'linear-gradient(135deg, ' + tones.light + ' 50%, ' + tones.dark + ' 50%)';
    const tv = themedRes(r);
    return tv && tv.gradient ? gradientCss(tv.gradient) : colorToCss(tv ? tv.value : null);
  }
  /**
   * Opens the menu under anchor. opts.resources lists resources too (picking one gives {DynamicResource Key}),
   * opts.current is the value now, opts.onPick(value) receives the choice; '' means no value.
   */
  function openColorMenu(anchor, opts) {
    if (cmAnchor === anchor) { closeColorMenu(); return; }
    closeColorMenu();
    cmAnchor = anchor;
    const current = String(opts.current || '').trim();
    const curKey = (/^\{\s*(?:Dynamic|Static)Resource\s+([^}\s]+)\s*\}$/.exec(current) || [])[1] || '';
    const pop = el('div', 'cm-pop');
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'Choose a color');
    const sbox = el('div', 'cm-search');
    sbox.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
    const search = el('input', 'cm-search-input');
    search.type = 'text';
    search.placeholder = 'Search, or type a #hex color';
    search.setAttribute('aria-label', 'Search colors');
    sbox.appendChild(search);
    pop.appendChild(sbox);
    const body = el('div', 'cm-body');
    pop.appendChild(body);

    const pick = (v) => { closeColorMenu(); opts.onPick(v); };
    const item = (cls, css, label, sub, value, on) => {
      const b = el('button', 'cm-item ' + cls + (on ? ' on' : ''));
      b.type = 'button';
      b.dataset.value = value;
      const sw = el('span', 'cm-sw');
      if (css) sw.style.background = css; else sw.classList.add('none');
      b.appendChild(sw);
      const t = el('span', 'cm-text');
      t.appendChild(el('span', 'cm-label', label));
      if (sub) t.appendChild(el('span', 'cm-sub', sub));
      b.appendChild(t);
      b.title = label + (sub ? ' (' + sub + ')' : '');
      b.addEventListener('click', () => pick(value));
      return b;
    };
    const section = (title, count, grid) => {
      body.appendChild(el('div', 'cm-head', title + (count > 6 ? '  ' + count : '')));
      const box = el('div', grid ? 'cm-grid' : 'cm-list');
      body.appendChild(box);
      return box;
    };
    const res = opts.resources ? (S.resources || []).filter((r) => r.kind === 'brush' || r.kind === 'color') : [];
    const named = (S.catalog && S.catalog.namedColors) || [];
    const draw = () => {
      const q = search.value.trim().toLowerCase();
      const hit = (s) => !q || String(s).toLowerCase().includes(q);
      body.textContent = '';
      // a typed colour can be used as it is
      const typed = search.value.trim();
      if (/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(typed) && colorToCss(typed)) {
        section('Use', 1).appendChild(item('cm-typed', colorToCss(typed), typed.toUpperCase(), 'as typed', typed.toUpperCase(), false));
      }
      if (opts.allowClear && current && !q) section('', 0).appendChild(item('cm-clear', null, curKey ? 'No resource' : 'Clear', curKey ? 'remove ' + curKey : 'back to the default', '', false));
      const project = res.filter((r) => r.source !== 'Fluent theme' && (hit(r.key) || hit(r.value)));
      const fluent = res.filter((r) => r.source === 'Fluent theme' && (hit(r.key) || hit(r.value)));
      if (curKey && !res.some((r) => r.key === curKey) && hit(curKey)) section('Missing', 1).appendChild(item('cm-res', null, curKey, 'not found', '{DynamicResource ' + curKey + '}', true));
      if (project.length) { const box = section('Your resources', project.length); project.forEach((r) => box.appendChild(item('cm-res', resourceCss(r), r.key, r.themes ? Object.keys(r.themes).join(' + ') : r.value, '{DynamicResource ' + r.key + '}', r.key === curKey))); }
      if (fluent.length) { const box = section('Fluent theme', fluent.length); fluent.forEach((r) => box.appendChild(item('cm-res', resourceCss(r), r.key, r.value, '{DynamicResource ' + r.key + '}', r.key === curKey))); }
      const names = named.filter(hit);
      if (names.length) { const box = section('Named colors', names.length, true); names.forEach((n) => box.appendChild(item('cm-named', n.toLowerCase(), n, '', n, current.toLowerCase() === n.toLowerCase()))); }
      if (!body.querySelector('.cm-item')) body.appendChild(el('div', 'cm-empty', 'No color matches "' + search.value.trim() + '".'));
    };
    const items = () => [...pop.querySelectorAll('.cm-item')];
    search.addEventListener('input', draw);
    pop.addEventListener('keydown', (e) => {
      const list = items();
      const i = list.indexOf(document.activeElement);
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeColorMenu(); anchor.focus(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); (list[i + 1] || list[0] || search).focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); (i <= 0 ? search : list[i - 1]).focus(); }
      else if (e.key === 'Enter' && document.activeElement === search && list[0]) { e.preventDefault(); list[0].click(); }
    });
    draw();
    document.body.appendChild(pop);
    // under the anchor, or above it when there is no room below; inside the window
    const r = anchor.getBoundingClientRect();
    const w = 300, hgt = 380;
    const left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8));
    const below = r.bottom + 4 + hgt <= window.innerHeight || r.top < hgt;
    pop.style.left = left + 'px';
    pop.style.top = (below ? r.bottom + 4 : Math.max(8, r.top - hgt - 4)) + 'px';
    document.addEventListener('mousedown', cmOutside, true);
    const on = pop.querySelector('.cm-item.on');
    if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest' });
    search.focus();
  }
  /** The button that opens the colour menu for a property: it shows the resource in use, or Colours. */
  function colorTrigger(p, v, commit) {
    const b = el('button', 'cm-trigger');
    b.type = 'button';
    b.dataset.kind = p.kind;
    setTriggerLabel(b, v);
    b.addEventListener('click', () => openColorMenu(b, { resources: true, allowClear: true, current: v.mixed ? '' : b.dataset.current || '', onPick: (val) => commit(val) }));
    return b;
  }
  function setTriggerLabel(b, v) {
    const cur = v.mixed ? '' : String(v.value || '');
    b.dataset.current = cur;
    const key = (/^\{\s*(?:Dynamic|Static)Resource\s+([^}\s]+)\s*\}$/.exec(cur) || [])[1];
    const r = key ? (S.resources || []).find((x) => x.key === key) : null;
    b.textContent = '';
    if (key) {
      const sw = el('span', 'cm-sw');
      const css = r ? resourceCss(r) : null;
      if (css) sw.style.background = css; else sw.classList.add('none');
      b.appendChild(sw);
    }
    b.appendChild(el('span', 'cm-trigger-label', key ? key + (r ? '' : ' (not found)') : 'Colors'));
    b.insertAdjacentHTML('beforeend', '<svg class="cm-caret" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>');
    b.title = key ? 'Uses the resource ' + key + '. Choose another color or resource' : 'Choose a named color or a resource';
    b.setAttribute('aria-label', b.title);
    b.classList.toggle('has-res', !!key);
  }

  // ------------------------------------------------------------------ menus for every dropdown
  // Each single choice <select> keeps its value and its change event, so the code around it is unchanged, but opening
  // it shows this menu instead of the browser's: the look of the colour menu, with a search box for long lists.
  // A select with data-native keeps the browser's menu.
  let smFor = null;
  function closeSelectMenu() {
    const m = document.querySelector('.sm-pop');
    if (m) m.remove();
    document.removeEventListener('mousedown', smOutside, true);
    smFor = null;
  }
  function smOutside(e) {
    const m = document.querySelector('.sm-pop');
    if (m && !m.contains(e.target) && e.target !== smFor) closeSelectMenu();
  }
  const SM_SEARCH_FROM = 9;
  function openSelectMenu(sel) {
    if (smFor === sel) { closeSelectMenu(); return; }
    closeSelectMenu();
    closeColorMenu();
    smFor = sel;
    const pop = el('div', 'cm-pop sm-pop');
    pop.setAttribute('role', 'listbox');
    pop.setAttribute('aria-label', sel.getAttribute('aria-label') || sel.title || 'Choose');
    const count = sel.options.length;
    let search = null;
    if (count >= SM_SEARCH_FROM) {
      const sbox = el('div', 'cm-search');
      sbox.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
      search = el('input', 'cm-search-input sm-search');
      search.type = 'text';
      search.placeholder = 'Search ' + count + ' choices';
      search.setAttribute('aria-label', 'Search the choices');
      sbox.appendChild(search);
      pop.appendChild(sbox);
    }
    const body = el('div', 'cm-body');
    pop.appendChild(body);
    const choose = (o) => {
      closeSelectMenu();
      sel.focus();
      if (sel.value === o.value && sel.selectedIndex === o.index) return;
      sel.value = o.value;
      sel.selectedIndex = o.index;
      sel.dispatchEvent(new Event('input', { bubbles: true }));
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    };
    const itemFor = (o) => {
      const b = el('button', 'cm-item sm-item' + (o.selected ? ' on' : ''));
      b.type = 'button';
      b.setAttribute('role', 'option');
      b.setAttribute('aria-selected', o.selected ? 'true' : 'false');
      b.dataset.value = o.value;
      b.disabled = o.disabled;
      const t = el('span', 'cm-text');
      t.appendChild(el('span', 'cm-label', o.textContent || o.value || ' '));
      b.appendChild(t);
      if (o.selected) b.insertAdjacentHTML('beforeend', '<svg class="sm-check" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 5 5 9-11"/></svg>');
      if (o.title) b.title = o.title;
      b.addEventListener('click', () => choose(o));
      return b;
    };
    const draw = () => {
      const q = search ? search.value.trim().toLowerCase() : '';
      const hit = (o) => !q || (o.textContent || '').toLowerCase().includes(q) || String(o.value).toLowerCase().includes(q);
      body.textContent = '';
      let list = null;
      for (const c of sel.children) {
        if (c.tagName === 'OPTGROUP') {
          const opts = [...c.children].filter((o) => o.tagName === 'OPTION' && !o.hidden && hit(o));
          if (!opts.length) continue;
          body.appendChild(el('div', 'cm-head', c.label));
          const box = el('div', 'cm-list');
          opts.forEach((o) => box.appendChild(itemFor(o)));
          body.appendChild(box);
          list = null;
        } else if (c.tagName === 'OPTION' && !c.hidden && hit(c)) {
          if (!list) { list = el('div', 'cm-list'); body.appendChild(list); }
          list.appendChild(itemFor(c));
        }
      }
      if (!body.querySelector('.cm-item')) body.appendChild(el('div', 'cm-empty', q ? 'Nothing matches "' + search.value.trim() + '".' : 'No choices.'));
    };
    const items = () => [...pop.querySelectorAll('.cm-item:not(:disabled)')];
    if (search) search.addEventListener('input', draw);
    pop.addEventListener('keydown', (e) => {
      const list = items();
      const i = list.indexOf(document.activeElement);
      if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); closeSelectMenu(); sel.focus(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); (list[i + 1] || list[0]).focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); (i <= 0 ? search || list[list.length - 1] : list[i - 1]).focus(); }
      else if (e.key === 'Home') { e.preventDefault(); if (list[0]) list[0].focus(); }
      else if (e.key === 'End') { e.preventDefault(); if (list.length) list[list.length - 1].focus(); }
      else if (e.key === 'Enter' && search && document.activeElement === search && list[0]) { e.preventDefault(); list[0].click(); }
      else if (!search && e.key.length === 1 && /\S/.test(e.key)) {
        // a short list jumps to the next choice starting with the letter typed
        const k = e.key.toLowerCase();
        const from = i < 0 ? 0 : i + 1;
        const next = list.slice(from).concat(list.slice(0, from)).find((b) => (b.textContent || '').trim().toLowerCase().startsWith(k));
        if (next) next.focus();
      }
      e.stopPropagation();
    });
    draw();
    document.body.appendChild(pop);
    // as wide as the dropdown at least, under it or above it when there is no room
    const r = sel.getBoundingClientRect();
    const w = Math.min(380, Math.max(r.width, 200));
    pop.style.width = w + 'px';
    pop.style.maxHeight = (search ? 380 : 320) + 'px';
    const hgt = Math.min(pop.scrollHeight || 320, search ? 380 : 320);
    const left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8));
    const below = r.bottom + 4 + hgt <= window.innerHeight || r.top < hgt;
    pop.style.left = left + 'px';
    pop.style.top = (below ? r.bottom + 4 : Math.max(8, r.top - hgt - 4)) + 'px';
    document.addEventListener('mousedown', smOutside, true);
    const on = pop.querySelector('.cm-item.on');
    if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest' });
    if (search) search.focus(); else (on || items()[0] || pop).focus();
  }
  const menuSelect = (t) => {
    const s = t && t.closest ? t.closest('select') : null;
    return s && !s.multiple && !(s.size > 1) && !s.disabled && s.dataset.native === undefined ? s : null;
  };
  document.addEventListener('mousedown', (e) => {
    const s = menuSelect(e.target);
    if (!s || e.button !== 0) return;
    e.preventDefault();
    s.focus();
    openSelectMenu(s);
  }, true);
  document.addEventListener('keydown', (e) => {
    const s = menuSelect(e.target);
    if (!s) return;
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'F4' || (e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp'))) {
      e.preventDefault();
      e.stopPropagation();
      openSelectMenu(s);
    }
  }, true);
  // a dropdown that scrolls away or a window that resizes closes the menu, as the browser's would
  window.addEventListener('resize', closeSelectMenu);
  document.addEventListener('scroll', (e) => { if (smFor && !(e.target && e.target.closest && e.target.closest('.sm-pop'))) closeSelectMenu(); }, true);

  // ------------------------------------------------------------------ fonts
  // The fonts the project ships (.ttf, .otf found in it), loaded into the webview so the canvas and the pickers draw them.
  const loadedFonts = new Set();
  function loadProjectFonts(items) {
    S.projectFonts = items || [];
    if (typeof FontFace === 'undefined' || !document.fonts) return;
    for (const f of S.projectFonts) {
      for (const url of f.files || []) {
        const id = f.family + '|' + url;
        if (loadedFonts.has(id)) continue;
        loadedFonts.add(id);
        try { const face = new FontFace(f.family, 'url("' + url + '")'); document.fonts.add(face); face.load().catch(() => {}); } catch { /* a bad file is skipped */ }
      }
    }
  }
  /** The CSS font-family for an Avalonia FontFamily value: resources followed, avares://...#Family read as Family. */
  function fontCss(v) {
    const s = resolveValue(v);
    if (!s || typeof s !== 'string' || s.startsWith('{') || s.startsWith('css:')) return null;
    const parts = s.split(',').map((p) => p.trim()).filter(Boolean).map((p) => {
      const hash = p.lastIndexOf('#');
      const name = hash >= 0 ? p.slice(hash + 1) : p;
      return name.trim();
    }).filter(Boolean);
    if (!parts.length) return null;
    return parts.map((p) => (/^[\w-]+$/.test(p) ? p : '"' + p.replace(/"/g, '') + '"')).join(', ');
  }
  /** A value a FontFamily resource can hold, the same rule the host checks. */
  const FONT_VALUE_RE = /^[\w ,#:/.\-+']{1,300}$/;
  /** A resource name from a font value: "Segoe UI, Arial" gives SegoeUIFont. */
  function fontResourceName(v) {
    const first = String(v || '').split(',')[0];
    const fam = first.slice(first.lastIndexOf('#') + 1);
    const base = fam.replace(/[^A-Za-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join('');
    return (/^[A-Za-z_]/.test(base) ? base : 'Body') + 'Font';
  }

  /**
   * Opens the font menu under anchor: font resources (when opts.resources), the project's fonts and common ones, each
   * drawn in its own font, with a search box; any typed name can be used as it is. opts.onPick(value) gets the choice.
   */
  function openFontMenu(anchor, opts) {
    if (cmAnchor === anchor) { closeColorMenu(); return; }
    closeColorMenu();
    cmAnchor = anchor;
    const current = String(opts.current || '').trim();
    const curKey = (/^\{\s*(?:Dynamic|Static)Resource\s+([^}\s]+)\s*\}$/.exec(current) || [])[1] || '';
    const pop = el('div', 'cm-pop fm-pop');
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'Choose a font');
    const sbox = el('div', 'cm-search');
    sbox.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
    const search = el('input', 'cm-search-input');
    search.type = 'text';
    search.placeholder = 'Search fonts, or type a name';
    search.setAttribute('aria-label', 'Search fonts');
    sbox.appendChild(search);
    pop.appendChild(sbox);
    const body = el('div', 'cm-body');
    pop.appendChild(body);
    const pick = (v) => { closeColorMenu(); opts.onPick(v); };
    // a font file from the computer is copied into the project (Assets/Fonts) and used as soon as it is in
    const load = el('button', 'cm-item fm-load');
    load.type = 'button';
    load.textContent = 'Load a font file...';
    load.title = 'Copy a .ttf or .otf into the project and use it';
    load.addEventListener('click', () => { S.fontPickCb = opts.onPick; closeColorMenu(); bridge.send({ type: 'importFont' }); });
    pop.appendChild(load);
    const item = (cls, family, label, sub, value, on) => {
      const b = el('button', 'cm-item fm-item ' + cls + (on ? ' on' : ''));
      b.type = 'button';
      b.dataset.value = value;
      const aa = el('span', 'fm-aa', 'Aa');
      const css = family && fontCss(family);
      if (css) aa.style.fontFamily = css;
      b.appendChild(aa);
      const t = el('span', 'cm-text');
      const l = el('span', 'cm-label', label);
      if (css) l.style.fontFamily = css;
      t.appendChild(l);
      if (sub) t.appendChild(el('span', 'cm-sub', sub));
      b.appendChild(t);
      b.title = label + (sub ? ' (' + sub + ')' : '');
      b.addEventListener('click', () => pick(value));
      return b;
    };
    const section = (title) => {
      if (title) body.appendChild(el('div', 'cm-head', title));
      const box = el('div', 'cm-list');
      body.appendChild(box);
      return box;
    };
    const res = opts.resources ? (S.resources || []).filter((r) => r.kind === 'font') : [];
    const common = (S.catalog && S.catalog.fontFamilies) || [];
    const draw = () => {
      const typed = search.value.trim();
      const q = typed.toLowerCase();
      const hit = (s) => !q || String(s || '').toLowerCase().includes(q);
      body.textContent = '';
      if (opts.allowClear && current && !q) section('').appendChild(item('cm-clear', null, curKey ? 'No resource' : 'Clear', curKey ? 'remove ' + curKey : 'back to the default', '', false));
      const mine = res.filter((r) => hit(r.key) || hit(r.value));
      if (curKey && !res.some((r) => r.key === curKey) && hit(curKey)) section('Missing').appendChild(item('fm-res', null, curKey, 'not found', '{DynamicResource ' + curKey + '}', true));
      if (mine.length) { const box = section('Your font resources'); mine.forEach((r) => box.appendChild(item('fm-res', r.value, r.key, r.value, '{DynamicResource ' + r.key + '}', r.key === curKey))); }
      const proj = (S.projectFonts || []).filter((f) => hit(f.family) || hit(f.value));
      if (proj.length) { const box = section('In this project'); proj.forEach((f) => box.appendChild(item('fm-project', f.value, f.family, f.value.replace(/#.*$/, ''), f.value, current === f.value))); }
      const sys = (S.systemFonts || []).filter(hit);
      const sysShown = sys.slice(0, q ? 200 : 400);
      if (sysShown.length) {
        const box = section('On this computer' + (sys.length > sysShown.length ? ' (' + sysShown.length + ' of ' + sys.length + ', search for more)' : ''));
        sysShown.forEach((n) => box.appendChild(item('fm-system', n, n, '', n, current.toLowerCase() === n.toLowerCase())));
      }
      const names = common.filter((n) => hit(n) && !(S.systemFonts || []).some((x) => x.toLowerCase() === n.toLowerCase()));
      if (names.length) { const box = section('Common fonts'); names.forEach((n) => box.appendChild(item('fm-common', n, n, '', n, current.toLowerCase() === n.toLowerCase()))); }
      const exact = [...res.map((r) => r.key), ...(S.projectFonts || []).map((f) => f.family), ...(S.systemFonts || []), ...common].some((n) => n.toLowerCase() === q);
      if (typed && !exact && FONT_VALUE_RE.test(typed)) {
        const box = el('div', 'cm-list');
        body.insertBefore(box, body.firstChild);
        body.insertBefore(el('div', 'cm-head', 'Use'), box);
        box.appendChild(item('fm-typed', typed, typed, 'as typed', typed, false));
      }
      if (!body.querySelector('.cm-item')) body.appendChild(el('div', 'cm-empty', 'No font matches "' + typed + '".'));
    };
    const items = () => [...pop.querySelectorAll('.cm-item')];
    search.addEventListener('input', draw);
    pop.addEventListener('keydown', (e) => {
      const list = items();
      const i = list.indexOf(document.activeElement);
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeColorMenu(); anchor.focus(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); (list[i + 1] || list[0] || search).focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); (i <= 0 ? search : list[i - 1]).focus(); }
      else if (e.key === 'Enter' && document.activeElement === search && list[0]) { e.preventDefault(); list[0].click(); }
    });
    draw();
    document.body.appendChild(pop);
    const r = anchor.getBoundingClientRect();
    const w = 300, hgt = 380;
    const left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8));
    const below = r.bottom + 4 + hgt <= window.innerHeight || r.top < hgt;
    pop.style.left = left + 'px';
    pop.style.top = (below ? r.bottom + 4 : Math.max(8, r.top - hgt - 4)) + 'px';
    document.addEventListener('mousedown', cmOutside, true);
    const on = pop.querySelector('.cm-item.on');
    if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest' });
    search.focus();
  }
  /** The FontFamily property's button: the font resource in use, or Fonts. */
  function fontTrigger(p, v, commit) {
    const b = el('button', 'cm-trigger ft-trigger');
    b.type = 'button';
    b.dataset.kind = 'font';
    setFontTriggerLabel(b, v);
    b.addEventListener('click', () => openFontMenu(b, { resources: true, allowClear: true, current: v.mixed ? '' : b.dataset.current || '', onPick: (val) => commit(val) }));
    return b;
  }
  function setFontTriggerLabel(b, v) {
    const cur = v.mixed ? '' : String(v.value || '');
    b.dataset.current = cur;
    const key = (/^\{\s*(?:Dynamic|Static)Resource\s+([^}\s]+)\s*\}$/.exec(cur) || [])[1];
    const r = key ? (S.resources || []).find((x) => x.key === key && x.kind !== 'style') : null;
    b.textContent = '';
    const aa = el('span', 'fm-aa small', 'Aa');
    const css = fontCss(cur);
    if (css) aa.style.fontFamily = css;
    b.appendChild(aa);
    b.appendChild(el('span', 'cm-trigger-label', key ? key + (r ? '' : ' (not found)') : 'Fonts'));
    b.insertAdjacentHTML('beforeend', '<svg class="cm-caret" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>');
    b.title = key ? 'Uses the font resource ' + key + '. Choose another font' : 'Choose a font from the project, a common one or a font resource';
    b.setAttribute('aria-label', b.title);
    b.classList.toggle('has-res', !!key);
  }

  /**
   * "Fonts": makes several FontFamily resources at once. Each has a name and a font, picked from the project's fonts
   * (or a file imported into Assets/Fonts), a common font, or typed, with a fallback list such as "Inter, Segoe UI".
   */
  function closeFontsDialog() {
    closeColorMenu();
    const w = document.querySelector('.fonts-dialog-wrap');
    if (w) w.remove();
  }
  function openFontsDialog(opts) {
    opts = opts || {};
    closeFontsDialog();
    const st = { rows: [], apply: !!opts.prop };
    const wrap = el('div', 'res-dialog-wrap fonts-dialog-wrap');
    const dlg = el('div', 'res-dialog bulk-dialog fonts-dialog');
    dlg.setAttribute('role', 'dialog');
    dlg.setAttribute('aria-modal', 'true');
    dlg.setAttribute('aria-label', 'Fonts');
    wrap.appendChild(dlg);
    wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) closeFontsDialog(); });
    wrap.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeFontsDialog(); } });
    const head = el('div', 'rd-head');
    if (opts && opts.back) head.appendChild(backToResources(closeFontsDialog));
    const titles = el('div', 'rd-titles');
    titles.appendChild(el('div', 'rd-title', 'Fonts'));
    titles.appendChild(el('div', 'rd-sub', 'Name it, pick a font, press Add font. Make as many as you like, then Create.'));
    head.appendChild(titles);
    const x = el('button', 'rd-close', '×');
    x.setAttribute('aria-label', 'Close');
    x.addEventListener('click', closeFontsDialog);
    head.appendChild(x);
    dlg.appendChild(head);

    const form = el('div', 'bk-form');
    const top = el('div', 'bk-top');
    const nameBox = el('div', 'bk-field bk-name-field');
    nameBox.appendChild(el('label', 'bk-flabel', 'Name'));
    const nameInput = el('input', 'pg-input bk-name-input');
    nameInput.type = 'text';
    nameInput.placeholder = 'HeadingFont';
    nameInput.setAttribute('aria-label', 'Name');
    nameBox.appendChild(nameInput);
    top.appendChild(nameBox);
    const fontBox = el('div', 'bk-field ft-field');
    fontBox.appendChild(el('label', 'bk-flabel', 'Font'));
    const line = el('div', 'bk-fline');
    const fontInput = el('input', 'pg-input bk-value-input ft-value-input');
    fontInput.type = 'text';
    fontInput.placeholder = 'Inter, Segoe UI';
    fontInput.spellcheck = false;
    fontInput.setAttribute('aria-label', 'Font');
    const open = el('button', 'cm-open');
    open.type = 'button';
    open.title = 'Choose a font';
    open.setAttribute('aria-label', 'Choose a font');
    open.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
    open.addEventListener('click', () => openFontMenu(open, { current: fontInput.value, onPick: (v) => { fontInput.value = v; preview(); fontInput.focus(); } }));
    line.appendChild(fontInput);
    line.appendChild(open);
    fontBox.appendChild(line);
    top.appendChild(fontBox);
    form.appendChild(top);
    const sample = el('div', 'ft-sample', 'The quick brown fox jumps over the lazy dog 0123456789');
    form.appendChild(sample);
    const bottom = el('div', 'bk-bottom');
    const importBtn = el('button', 'pg-btn ft-import', 'Import a font file...');
    importBtn.type = 'button';
    importBtn.title = 'Copy .ttf or .otf files into Assets/Fonts and use them';
    importBtn.addEventListener('click', () => bridge.send({ type: 'importFont' }));
    const warn = el('div', 'bk-warn');
    warn.setAttribute('role', 'status');
    const addBtn = el('button', 'pg-btn bk-add');
    addBtn.type = 'button';
    addBtn.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
    addBtn.appendChild(document.createTextNode('Add font'));
    bottom.appendChild(importBtn);
    bottom.appendChild(warn);
    bottom.appendChild(addBtn);
    form.appendChild(bottom);
    dlg.appendChild(form);

    const list = el('div', 'bk-rows');
    list.setAttribute('role', 'list');
    dlg.appendChild(list);
    let applyChk = null;
    if (opts.prop) {
      const lab = el('label', 'bk-apply');
      applyChk = el('input');
      applyChk.type = 'checkbox';
      applyChk.checked = st.apply;
      applyChk.addEventListener('change', () => { st.apply = applyChk.checked; });
      lab.appendChild(applyChk);
      const target = (opts.paths || []).length === 1 ? ((findByPath(S.tree, opts.paths[0]) || {}).local || 'the control') + '.' + opts.prop : opts.prop + ' of the selected controls';
      lab.appendChild(document.createTextNode(' Use the first font on the list for ' + target));
      dlg.appendChild(lab);
    }
    const foot = el('div', 'rd-foot');
    const summary = el('span', 'bk-summary');
    const cancel = el('button', 'pg-btn', 'Cancel');
    cancel.addEventListener('click', closeFontsDialog);
    const create = el('button', 'pg-btn bk-create', 'Create');
    foot.appendChild(summary);
    foot.appendChild(cancel);
    foot.appendChild(create);
    dlg.appendChild(foot);

    const taken = (n) => (S.resources || []).some((r) => r.key === n && r.kind !== 'style' && r.source !== 'Fluent theme');
    const freeName = (base) => { let n = base, i = 2; while (taken(n) || st.rows.some((r) => r.name === n)) n = base + i++; return n; };
    const preview = () => {
      const css = fontCss(fontInput.value.trim());
      sample.style.fontFamily = css || '';
      nameInput.placeholder = fontInput.value.trim() ? freeName(fontResourceName(fontInput.value.trim())) : 'HeadingFont';
    };
    const problemFor = (row) => {
      if (!row.value) return 'Pick or type a font.';
      if (!FONT_VALUE_RE.test(row.value)) return 'A font name has letters, digits, spaces and commas.';
      if (!/^[A-Za-z_][\w]*$/.test(row.name)) return 'Use a name of letters and digits, such as HeadingFont.';
      if (taken(row.name)) return 'Already a resource: ' + row.name + '.';
      if (st.rows.some((r) => r.name === row.name)) return row.name + ' is already on the list.';
      return '';
    };
    const stage = (row) => { const p = problemFor(row); if (p) return p; st.rows.push(row); return ''; };
    const render = () => {
      list.textContent = '';
      if (!st.rows.length) list.appendChild(el('div', 'bk-empty', 'No fonts yet. Add the first one above.'));
      st.rows.forEach((r, i) => {
        const row = el('div', 'bk-row ft-row');
        row.setAttribute('role', 'listitem');
        const aa = el('span', 'bk-chip ft-chip', 'Aa');
        const css = fontCss(r.value);
        if (css) aa.style.fontFamily = css;
        row.appendChild(aa);
        const text = el('span', 'bk-textcol');
        text.appendChild(el('span', 'bk-name', r.name));
        const val = el('span', 'bk-value', r.value);
        text.appendChild(val);
        row.appendChild(text);
        const proj = (S.projectFonts || []).some((f) => f.value === r.value);
        row.appendChild(el('span', 'bk-badge' + (proj ? ' both' : ''), proj ? 'Project file' : 'Installed'));
        const edit = el('button', 'bk-edit');
        edit.type = 'button';
        edit.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
        edit.title = 'Edit ' + r.name;
        edit.setAttribute('aria-label', edit.title);
        edit.addEventListener('click', () => { st.rows.splice(i, 1); nameInput.value = r.name; fontInput.value = r.value; preview(); render(); fontInput.focus(); });
        const del = el('button', 'bk-del');
        del.type = 'button';
        del.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';
        del.title = 'Remove ' + r.name;
        del.setAttribute('aria-label', del.title);
        del.addEventListener('click', () => { st.rows.splice(i, 1); render(); });
        const actions = el('span', 'bk-actions');
        actions.appendChild(edit);
        actions.appendChild(del);
        row.appendChild(actions);
        list.appendChild(row);
      });
      summary.textContent = st.rows.length ? st.rows.length + (st.rows.length === 1 ? ' font' : ' fonts') + ' on the list' : 'The list is empty';
      create.textContent = 'Create';
      create.disabled = !st.rows.length;
    };
    const addFromForm = () => {
      const value = fontInput.value.trim();
      const name = nameInput.value.trim() || (value ? freeName(fontResourceName(value)) : '');
      const p = stage({ name, value });
      warn.textContent = p;
      if (p) return;
      nameInput.value = '';
      fontInput.value = '';
      preview();
      render();
      nameInput.focus();
    };
    addBtn.addEventListener('click', addFromForm);
    [nameInput, fontInput].forEach((i) => i.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addFromForm(); } }));
    fontInput.addEventListener('input', () => { warn.textContent = ''; preview(); });
    nameInput.addEventListener('input', () => { warn.textContent = ''; });
    // a font file imported from the dialog goes on the list, one per family
    dlg.addEventListener('font-imported', (e) => {
      const fams = (e.detail || []);
      for (const f of fams) stage({ name: freeName(fontResourceName(f.family)), value: f.value });
      render();
    });
    create.addEventListener('click', () => {
      if (!st.rows.length) return;
      bridge.send({ type: 'addResources', kind: 'font', items: st.rows.map((r) => ({ name: r.name, value: r.value })) });
      if (opts.prop && st.apply && (opts.paths || []).length) setProps(opts.paths, { [opts.prop]: '{DynamicResource ' + st.rows[0].name + '}' });
      closeFontsDialog();
    });
    if (opts.value && FONT_VALUE_RE.test(opts.value)) stage({ name: freeName(fontResourceName(opts.value)), value: opts.value });
    preview();
    render();
    document.getElementById('app').appendChild(wrap);
    nameInput.focus();
  }

  /** Dropdown of resources for a brush, color or corner property. Choosing one writes {DynamicResource Key}. */
  function resourceSelect(p, v, commit) {
    const sel = el('select', 'pg-res');
    sel.title = 'Use a resource from your App.axaml or dictionaries, or the Fluent theme';
    sel.dataset.kind = p.kind;
    fillResourceSelect(sel, p.kind, v);
    // the blank choice removes the resource and clears the property, the same way Auto clears a size
    sel.addEventListener('change', () => commit(sel.value ? '{DynamicResource ' + sel.value + '}' : ''));
    return sel;
  }

  /** Refills the resource dropdown from the project and Fluent lists, selecting the value the element uses. */
  function fillResourceSelect(sel, kind, v) {
    sel.textContent = '';
    const blank = el('option', '', 'No resource'); blank.value = '';
    sel.appendChild(blank);
    const wanted = kind === 'corner' ? ['corner', 'number', 'thickness'] : ['brush', 'color'];
    const list = (S.resources || []).filter((r) => wanted.includes(r.kind));
    const groups = [['Project', list.filter((r) => r.source !== 'Fluent theme')], ['Fluent theme', list.filter((r) => r.source === 'Fluent theme')]];
    for (const [title, items] of groups) {
      if (!items.length) continue;
      const g = el('optgroup'); g.label = title;
      for (const r of items) {
        const o = el('option', '', r.key); o.value = r.key;
        o.title = r.source + (r.value ? ': ' + r.value : '');
        g.appendChild(o);
      }
      sel.appendChild(g);
    }
    const cur = /^\{\s*DynamicResource\s+([^}\s]+)\s*\}$/.exec(v.mixed ? '' : (v.value || ''));
    if (cur) {
      const key = cur[1];
      if (!list.some((r) => r.key === key)) { const o = el('option', '', key + ' (not found)'); o.value = key; sel.appendChild(o); }
      sel.value = key;
    } else sel.value = '';
  }

  const BINDING_RE = /^\{Binding\s+(?:Path=)?([A-Za-z_][\w.]*)\s*\}$/;

  /** Select listing the bindable string properties; choosing one writes {Binding Name}. */
  function bindSelect(v) {
    const sel = el('select', 'pg-bind');
    sel.title = 'Bind to a public string property of ' + S.bindables.className + ' (' + S.bindables.source + ')';
    fillBindSelect(sel, v);
    sel.addEventListener('change', () => {
      const prop = sel.closest('.pg-row').dataset.prop;
      const targets = selectedNodes().map((n) => n.path);
      if (sel.value === '') return;
      setProps(targets, { [prop]: sel.value === '__none' ? null : '{Binding ' + sel.value + '}' }, sel.value === '__none' ? undefined : { bind: sel.value });
    });
    return sel;
  }

  function fillBindSelect(sel, v) {
    const m = v.value ? BINDING_RE.exec(v.value) : null;
    sel.textContent = '';
    const first = el('option', '', m ? 'Clear binding' : 'Bind to...');
    first.value = m ? '__none' : '';
    sel.appendChild(first);
    const names = S.bindables.props.slice();
    if (m && !names.includes(m[1])) names.push(m[1]);
    for (const n of names) { const o = el('option', '', n); o.value = n; sel.appendChild(o); }
    sel.value = m ? m[1] : '';
    sel.classList.toggle('is-bound', !!m);
  }

  function namedHex(name) {
    if (!name || !/^[a-z]+$/i.test(String(name).trim())) return null;
    try {
      const ctx = namedHex._ctx || (namedHex._ctx = document.createElement('canvas').getContext('2d'));
      if (!ctx) return null;
      ctx.fillStyle = '#000000';
      ctx.fillStyle = String(name).trim();
      const v = ctx.fillStyle;
      if (/^#[0-9a-f]{6}$/i.test(v)) return v.toLowerCase();
      const m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(v);
      if (m) return '#' + [m[1], m[2], m[3]].map((x) => (+x).toString(16).padStart(2, '0')).join('');
    } catch {}
    return null;
  }
  function toHex6(css) {
    if (!css) return null;
    const s = String(css).trim();
    if (/^#[0-9a-f]{6}$/i.test(s)) return s.toLowerCase();
    if (/^#[0-9a-f]{3}$/i.test(s)) return '#' + s.slice(1).split('').map((c) => c + c).join('').toLowerCase();
    const m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(s);
    if (m) return '#' + [m[1], m[2], m[3]].map((x) => (+x).toString(16).padStart(2, '0')).join('');
    return namedHex(s);
  }

  function updatePropValues(nodes) {
    const host = $('#props-body');
    host.querySelectorAll('.pg-row').forEach((row) => {
      const name = row.dataset.prop;
      if (row.refreshTracks) { if (nodes.length === 1) row.refreshTracks(false, nodes[0]); return; }
      const v = valueOf(nodes, name);
      row.querySelector('.pg-label').classList.toggle('is-set', v.value !== undefined && (!!v.value || v.mixed) || v.mixed);
      row.querySelectorAll('.pg-input').forEach((inp) => {
        if (document.activeElement === inp) return;
        const nv = v.value || '';
        if (inp.value !== nv) inp.value = nv;
      });
      row.querySelectorAll('.pg-swatch').forEach((sw) => { if (sw.refresh) sw.refresh(); });
      row.querySelectorAll('.pg-res').forEach((sel) => { if (document.activeElement !== sel) fillResourceSelect(sel, sel.dataset.kind, v); });
      if (row.clsRefresh) row.clsRefresh(v);
      row.querySelectorAll('.cm-trigger').forEach((b) => (b.dataset.kind === 'font' ? setFontTriggerLabel(b, v) : setTriggerLabel(b, v)));
      const bs = row.querySelector('.pg-bind');
      if (bs && document.activeElement !== bs) fillBindSelect(bs, v);
    });
    host.querySelectorAll('.ev-row').forEach((row) => {
      const inp = row.querySelector('input');
      if (!inp || document.activeElement === inp) return;
      const v = valueOf(nodes, row.dataset.event);
      if (inp.value !== (v.value || '')) inp.value = v.value || '';
    });
  }

  // ------------------------------------------------------------------ binding tab
  const MODES = ['', 'OneWay', 'TwoWay', 'OneTime', 'OneWayToSource'];
  const LIST_CONTROLS = new Set(['ListBox', 'ComboBox', 'ItemsControl', 'TreeView', 'DataGrid', 'TabControl', 'AutoCompleteBox']);
  const COMPAT = { text: ['string'], string: ['string'], font: ['string'], color: ['string'], image: ['string'], enum: ['string'], number: ['number'], bool: ['bool'], tristate: ['bool'], collection: ['collection'] };

  function splitTopLevel(s) {
    const out = [];
    let depth = 0, cur = '';
    for (const ch of s) {
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
      if (ch === ',' && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
    }
    if (cur.trim()) out.push(cur);
    return out;
  }

  /** Parses "{Binding Path, Mode=TwoWay, StringFormat={}{0:F2}}" into { path, args:[[key,value]] }, or null. */
  function parseBinding(v) {
    const m = /^\{\s*Binding\b([\s\S]*)\}\s*$/.exec(v || '');
    if (!m) return null;
    const b = { path: '', args: [] };
    splitTopLevel(m[1].trim()).forEach((part, i) => {
      const p = part.trim();
      if (!p) return;
      const eq = p.indexOf('=');
      if (eq < 0 || p[0] === '{') { if (i === 0) b.path = p; else b.args.push([null, p]); return; }
      const key = p.slice(0, eq).trim(), val = p.slice(eq + 1).trim();
      if (key === 'Path') b.path = val; else b.args.push([key, val]);
    });
    return b;
  }
  function composeBinding(b) {
    const parts = [];
    if (b.path) parts.push(b.path);
    for (const [k, v] of b.args) parts.push(k ? k + '=' + v : v);
    return '{Binding' + (parts.length ? ' ' + parts.join(', ') : '') + '}';
  }
  /** Format strings worth offering for a member type; the item itself offers all kinds. */
  function formatPresets(type) {
    const t = (type || '').replace(/\?$/, '').toLowerCase();
    const text = [['Item: {0}', 'Text around the value'], ['{0} items', 'Text after the value'], ['({0})', 'In brackets']];
    const num = [['{0:N0}', '1,235'], ['{0:N2}', '1,234.50'], ['{0:F2}', '1234.50'], ['{0:C}', 'Currency'], ['{0:P0}', 'Percent'], ['{0:D3}', 'Zero padded 007']];
    const date = [['{0:d}', 'Short date'], ['{0:D}', 'Long date'], ['{0:yyyy-MM-dd}', '2026-12-14'], ['{0:HH:mm}', 'Time 24h'], ['{0:MMM d, yyyy}', 'Dec 14, 2026'], ['{0:g}', 'Short date and time']];
    if (/^(int|long|short|byte|uint|ulong|ushort|sbyte|double|float|decimal)$/.test(t)) return num.concat(text);
    if (/^(datetime|datetimeoffset|dateonly|timeonly)$/.test(t)) return date.concat(text);
    if (t === 'timespan') return [['{0:hh\\:mm\\:ss}', 'Hours minutes seconds']].concat(text);
    if (t === 'string') return text;
    return num.concat(date, text);
  }
  function argOf(b, key) { const a = b.args.find((x) => x[0] === key); return a ? a[1] : ''; }
  function withArg(b, key, val) {
    const args = b.args.filter((x) => x[0] !== key);
    if (val) args.push([key, val]);
    return { path: b.path, args };
  }

  /**
   * The data an element's bindings read: the scope of the nearest element at or above it (self) or above it (not
   * self) that has an x:DataType or a DataContext binding to a class, else the view's. Template tabs have one data.
   */
  function scopeAt(path, self) {
    const bs = S.bindables;
    if (!bs || S.template || !bs.scopes || typeof path !== 'string') return bs;
    const parts = path ? path.split('.') : [];
    if (!self) parts.pop();
    for (let n = parts.length; n > 0; n--) {
      const sc = bs.scopes[parts.slice(0, n).join('.')];
      if (sc) return Object.assign({ ownClass: false, unused: [] }, sc);
    }
    return bs;
  }
  /** Inside an ItemTemplate the item may have no members (a string, a number), so there is always a context. */
  function bindContext(node) {
    if (S.bindables) return node ? scopeAt(node.path, true) : S.bindables;
    return S.template ? { className: S.template.itemType || '', source: 'DataTemplate', props: [], members: [], types: {} } : null;
  }

  function memberFor(path) {
    const bs = bindContext(selectedNodes()[0]);
    if (!bs || !path) return null;
    return bs.members.find((m) => m.name === path.split('.')[0]) || null;
  }

  /**
   * The Bindings tab's "Data context" box for an element below the root: picks a class property of the data around
   * it, and writes DataContext="{Binding Member}" with x:DataType, so the controls inside bind to that class.
   */
  /** .NET types that are not classes of the project, so never a data context: Guid, DateTime, object and the like. */
  const SYSTEM_VALUE_TYPE = /^(?:System\.)?(Guid|DateTime|DateTimeOffset|DateOnly|TimeOnly|TimeSpan|Uri|object|Object|char|Char|ICommand|Task)\??$/;
  function dataContextForm(node) {
    const box = el('div', 'side-form bd-context');
    box.appendChild(el('div', 'bd-context-title', 'Data context'));
    const around = scopeAt(node.path, false);
    const own = S.bindables && S.bindables.scopes ? S.bindables.scopes[node.path] : null;
    const raw = node.attrs.DataContext || '';
    const cur = (/^\{\s*(?:Compiled|Reflection)?Binding\s+(?:Path=)?([A-Za-z_][\w.]*)\s*[,}]/.exec(raw) || [])[1] || '';
    const sel = el('select', 'bd-path bd-context-pick');
    sel.setAttribute('aria-label', 'Data context of ' + node.local);
    const none = el('option', '', 'Same as around it (' + ((around && around.className) || 'none') + ')');
    none.value = '';
    sel.appendChild(none);
    const classes = ((around && around.members) || []).filter((m) => m.kind === 'other' && !SYSTEM_VALUE_TYPE.test(m.type));
    classes.forEach((m) => { const o = el('option', '', m.name + '  (' + m.type + ')'); o.value = m.name; sel.appendChild(o); });
    if (raw && !classes.some((m) => m.name === cur)) {
      const o = el('option', '', raw); o.value = '\u0000'; o.disabled = true; sel.appendChild(o);
    }
    sel.value = raw ? (classes.some((m) => m.name === cur) ? cur : '\u0000') : '';
    sel.addEventListener('change', () => bridge.send({ type: 'setDataContext', path: node.path, member: sel.value === '\u0000' ? undefined : sel.value || undefined }));
    box.appendChild(sel);
    const note = (t) => box.appendChild(el('div', 'bd-note', t));
    if (own) note('Controls inside bind to ' + own.className + (own.context ? ', the ' + own.context + ' of ' + ((around && around.className) || 'the view') : '') + '.');
    else if (!classes.length) note('No property of ' + ((around && around.className) || 'the data') + ' is a class, so there is nothing to narrow to.');
    if (own && own.source === 'DataContext' && classes.some((m) => m.name === cur)) {
      const row = el('div', 'bd-context-fix');
      row.appendChild(el('div', 'bd-note', 'No x:DataType here. Avalonia works ' + own.className + ' out from the binding; writing it keeps it clear.'));
      const add = el('button', 'pg-btn', 'Add x:DataType');
      add.type = 'button';
      add.addEventListener('click', () => bridge.send({ type: 'setDataContext', path: node.path, member: cur }));
      row.appendChild(add);
      box.appendChild(row);
    } else if (raw && !own) note('DataContext is ' + raw + ', which the designer cannot follow.');
    return box;
  }

  /** Property definitions shown in the Binding tab: the catalog props plus the data properties lists need. */
  function bindingProps(nodes) {
    const props = commonProps(nodes).filter((p) => p.name !== 'Name').map((p) => Object.assign({}, p));
    const n = nodes[0];
    if (nodes.length === 1 && LIST_CONTROLS.has(n.local)) {
      const ensure = (def) => {
        const i = props.findIndex((p) => p.name === def.name);
        if (i >= 0) props[i] = Object.assign({}, props[i], { kind: def.kind, desc: def.desc });
        else props.push(def);
      };
      ensure({ name: 'ItemsSource', kind: 'collection', category: 'Items', desc: 'The collection that supplies the items.' });
      if (n.local !== 'ItemsControl' && n.local !== 'TabControl') ensure({ name: 'SelectedItem', kind: 'any', category: 'Items', desc: 'The selected item. Binds to a property of the item type, usually TwoWay.' });
      if (n.local !== 'ItemsControl') ensure({ name: 'SelectedIndex', kind: 'number', category: 'Items', desc: 'Index of the selected item.' });
      props.forEach((p) => { if (['ItemsSource', 'SelectedItem', 'SelectedIndex'].includes(p.name)) p.category = 'Items'; });
    }
    return props;
  }

  const PROPERTY_TYPES = ['string', 'string?', 'bool', 'int', 'double', 'decimal', 'DateTime'];

  /** "New command" in the Code panel: adds an ICommand property backed by a RelayCommand, with an empty method. */
  function commandCreator() {
    const box = el('div', 'side-form code-newcmd');
    box.style.display = 'none';
    const name = el('input', 'pg-input');
    name.type = 'text';
    name.placeholder = 'Name, for example Save';
    const add = el('button', 'pg-btn', 'Add command');
    const msg = el('div', 'bd-note');
    const submit = () => {
      const n = name.value.trim();
      { const kp = csNameProblem(n, 'Save'); if (kp) { msg.textContent = kp; return; } }
      bridge.send({ type: 'addCommand', name: n });
      name.value = '';
      msg.textContent = '';
      box.style.display = 'none';
    };
    add.addEventListener('click', submit);
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
    box.appendChild(name);
    box.appendChild(add);
    box.appendChild(msg);
    return box;
  }

  /** "New styled property" / "New attached property" in the Code panel: a name and a type. */
  function avaloniaPropertyCreator(kind) {
    const box = el('div', 'side-form code-avp code-avp-' + kind);
    box.style.display = 'none';
    const name = el('input', 'pg-input');
    name.type = 'text';
    name.placeholder = kind === 'styled' ? 'Name, for example Padding' : 'Name, for example Row';
    const type = el('select', 'pg-input');
    for (const t of PROPERTY_TYPES) { const o = el('option', '', t); o.value = t; type.appendChild(o); }
    const add = el('button', 'pg-btn', kind === 'styled' ? 'Add styled property' : 'Add attached property');
    const msg = el('div', 'bd-note');
    // a property a user edits sends its value back to what it is bound to, so a page can bind it with a plain {Binding Query}
    const two = el('label', 'code-avp-two');
    const twoBox = el('input');
    twoBox.type = 'checkbox';
    twoBox.checked = true;
    two.title = 'Two way: typing in the control changes the value it is bound to. Leave it on for text and values the user edits.';
    two.appendChild(twoBox);
    two.appendChild(el('span', '', ' Two way'));
    const submit = () => {
      const n = name.value.trim();
      { const kp = csNameProblem(n, 'Padding'); if (kp) { msg.textContent = kp; return; } }
      bridge.send({ type: kind === 'styled' ? 'addStyledProperty' : 'addAttachedProperty', name: n, valueType: type.value, ...(kind === 'styled' ? { twoWay: twoBox.checked } : {}) });
      name.value = '';
      msg.textContent = '';
      box.style.display = 'none';
    };
    add.addEventListener('click', submit);
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
    box.appendChild(name);
    box.appendChild(type);
    if (kind === 'styled') box.appendChild(two);
    box.appendChild(add);
    box.appendChild(msg);
    return box;
  }

  const EXPOSE_TYPES = { string: 'string', text: 'string', number: 'double', bool: 'bool' };
  /** The properties of a control that can be exposed as a property of the view: text, numbers and switches. */
  function exposableProps(node) {
    return propsForNode(node).filter((p) => !p.attached && EXPOSE_TYPES[p.kind] && !['Name', 'Classes', 'DataContext'].includes(p.name) && !/^[a-z]/.test(p.name) && p.name.indexOf('.') < 0);
  }
  /**
   * "Expose a control property" in the Code panel: pick a control inside the view and one of its properties, name the
   * property the view gets, and the designer adds it to the code-behind and binds the control to it.
   */
  function exposeCreator() {
    const box = el('div', 'side-form code-avp code-expose');
    box.style.display = 'none';
    const ctl = el('select', 'pg-input');
    const prop = el('select', 'pg-input');
    const name = el('input', 'pg-input');
    name.type = 'text';
    name.placeholder = 'Name of the new property';
    const two = el('label', 'code-avp-two');
    const twoBox = el('input');
    twoBox.type = 'checkbox';
    twoBox.checked = true;
    two.title = 'Two way: typing in the control changes the value it is bound to.';
    two.appendChild(twoBox);
    two.appendChild(el('span', '', ' Two way'));
    const add = el('button', 'pg-btn', 'Expose property');
    const msg = el('div', 'bd-note');
    const nodes = () => { const out = []; if (S.tree) walk(S.tree, (n) => { if (n !== S.tree && exposableProps(n).length) out.push(n); }); return out; };
    const fillProps = () => {
      prop.textContent = '';
      const n = nodes().find((x) => x.path === ctl.value);
      if (!n) return;
      const list = exposableProps(n);
      for (const p of list) { const o = el('option', '', p.name + '  (' + EXPOSE_TYPES[p.kind] + ')'); o.value = p.name; prop.appendChild(o); }
      const info = typeInfo(n.local);
      const pick = (info && info.contentProp && list.some((p) => p.name === info.contentProp)) ? info.contentProp : list[0].name;
      prop.value = pick;
      name.value = pick;
    };
    box._refresh = () => {
      ctl.textContent = '';
      const prim = primary();
      for (const n of nodes()) {
        const o = el('option', '', (n.attrs.Name || n.attrs['x:Name'] ? (n.attrs.Name || n.attrs['x:Name']) + ' : ' : '') + n.local);
        o.value = n.path;
        ctl.appendChild(o);
      }
      // the selected control, else the first one with text or content of its own
      const own = nodes().find((n) => { const i = typeInfo(n.local); return i && i.contentProp && exposableProps(n).some((p) => p.name === i.contentProp); });
      if (prim && Array.from(ctl.options).some((o) => o.value === prim.path)) ctl.value = prim.path;
      else if (own) ctl.value = own.path;
      fillProps();
    };
    ctl.addEventListener('change', fillProps);
    prop.addEventListener('change', () => { name.value = prop.value; });
    const submit = () => {
      const n = name.value.trim();
      if (!ctl.value || !prop.value) { msg.textContent = 'This view has no control with a property to expose.'; return; }
      { const kp = csNameProblem(n, 'SearchValue'); if (kp) { msg.textContent = kp; return; } }
      const node = nodes().find((x) => x.path === ctl.value);
      const def = exposableProps(node).find((p) => p.name === prop.value);
      bridge.send({ type: 'exposeProperty', path: ctl.value, prop: prop.value, name: n, valueType: EXPOSE_TYPES[def.kind], twoWay: twoBox.checked });
      msg.textContent = '';
      box.style.display = 'none';
    };
    add.addEventListener('click', submit);
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
    box.appendChild(el('div', 'bd-note', 'Expose a property of a control in this view, so a page that uses the view can set it.'));
    box.appendChild(ctl);
    box.appendChild(prop);
    box.appendChild(name);
    box.appendChild(two);
    box.appendChild(add);
    box.appendChild(msg);
    return box;
  }
  function openExposeProperty() {
    const box = document.querySelector('#code-list .code-expose');
    if (!box) return;
    box._refresh();
    box.style.display = 'flex';
    const name = box.querySelector('input[type=text]');
    if (name) name.focus();
  }

  function openAvaloniaProperty(kind) {
    const box = document.querySelector('#code-list .code-avp-' + kind);
    if (!box) return;
    box.style.display = 'flex';
    const name = box.querySelector('input');
    if (name) name.focus();
  }

  function openNewCommand() {
    const box = document.querySelector('#code-list .code-newcmd');
    if (!box) return;
    box.style.display = 'flex';
    const name = box.querySelector('input');
    if (name) name.focus();
  }

  function openNewProperty() {
    const form = document.querySelector('#code-list .bd-newprop-form');
    if (!form) return;
    form.style.display = 'flex';
    const name = form.querySelector('input');
    if (name) name.focus();
  }

  /** "+ New property" under the data line: adds a public property to the view's code-behind class. */
  function propertyCreator() {
    const box = el('div', 'bd-newprop');
    const toggle = el('button', 'pg-btn', '+ New property');
    toggle.title = 'Add a public property to the code-behind class, ready to bind';
    const form = el('div', 'bd-newprop-form');
    form.style.display = 'none';
    const name = el('input', 'pg-input');
    name.type = 'text';
    name.placeholder = 'Name, for example Title';
    const type = el('select', 'pg-input');
    for (const t of PROPERTY_TYPES) { const o = el('option', '', t); o.value = t; type.appendChild(o); }
    // Other... reveals a box for any class or a collection of one
    const otherOpt = el('option', '', 'Other...');
    otherOpt.value = '__other';
    type.appendChild(otherOpt);
    const other = el('input', 'pg-input bd-othertype');
    other.type = 'text';
    other.placeholder = 'Type, for example TodoTask or ObservableCollection<NavItem>';
    other.setAttribute('aria-label', 'Other type');
    other.hidden = true;
    // known model classes of the project and the list wrappers, offered while typing
    const otherDl = el('datalist');
    otherDl.id = 'bd-othertypes';
    const modelNames = Object.keys((S.bindables && S.bindables.types) || {});
    [...modelNames, ...modelNames.map((m) => 'ObservableCollection<' + m + '>'), 'ObservableCollection<string>', 'List<string>'].forEach((t) => { const o = el('option'); o.value = t; otherDl.appendChild(o); });
    other.setAttribute('list', otherDl.id);
    type.addEventListener('change', () => {
      other.hidden = type.value !== '__other';
      if (!other.hidden) other.focus();
    });
    const add = el('button', 'pg-btn', 'Add property');
    const msg = el('div', 'bd-note');
    toggle.addEventListener('click', () => {
      form.style.display = form.style.display === 'none' ? 'flex' : 'none';
      if (form.style.display !== 'none') name.focus();
    });
    const submit = () => {
      const n = name.value.trim();
      { const kp = csNameProblem(n, 'Title'); if (kp) { msg.textContent = kp; return; } }
      const t = type.value === '__other' ? other.value.trim() : type.value;
      if (!t) { msg.textContent = 'Type the type to use, such as TodoTask.'; other.focus(); return; }
      if (!/^(?:[A-Za-z_][\w.]*\??|(?:[A-Za-z_][\w.]*\.)?(?:ObservableCollection|List|BindingList|AvaloniaList)<\s*[A-Za-z_][\w.]*\??\s*>)$/.test(t) || CS_KEYWORDS.has(t) && !/^(bool|int|string|double|decimal|float|long|short|byte|char|object)$/.test(t)) { msg.textContent = 'Use a class name, or a list of one, such as ObservableCollection<NavItem>.'; other.focus(); return; }
      bridge.send({ type: 'addProperty', name: n, valueType: t });
      name.value = '';
      other.value = '';
      type.value = PROPERTY_TYPES[0];
      other.hidden = true;
      msg.textContent = '';
      form.style.display = 'none';
    };
    add.addEventListener('click', submit);
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
    other.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
    form.appendChild(name);
    form.appendChild(type);
    form.appendChild(other);
    form.appendChild(otherDl);
    form.appendChild(add);
    box.appendChild(toggle);
    box.appendChild(form);
    box.appendChild(msg);
    return box;
  }

  function buildBindings(host, nodes) {
    buildBindingRows(host, nodes);
    // sample data goes last: the bindings are what this tab is for
    if (nodes.length === 1 && !S.template) host.appendChild(designDataForm(nodes[0]));
  }
  function buildBindingRows(host, nodes) {
    // an element below the root can narrow its data to a class property of the data around it
    const ctxBox = nodes.length === 1 && nodes[0].path !== '' && !S.template && S.bindables && !dataItemType(nodes[0]);
    if (ctxBox) host.appendChild(dataContextForm(nodes[0]));
    const bs = bindContext(nodes[0]);
    if (!bs || (!bs.members.length && !S.template)) {
      // a list can still get an item template to design before there is any data
      if (nodes.length === 1 && LIST_CONTROLS.has(nodes[0].local) && !S.template) host.appendChild(itemsTools(nodes[0]));
      host.appendChild(el('div', 'empty-note', 'No data properties found. Set x:DataType on the root element, or add properties in the Code-behind panel (left side).'));
      return;
    }
    const from = bs.source === 'DataContext' || (bs.context && bs.source === 'x:DataType') ? 'DataContext ' + bs.context : bs.source;
    host.appendChild(el('div', 'bd-source', S.template && !bs.members.length ? `Data: ${bs.className || 'the item'}, bind to . to show the item itself` : `Data: ${bs.className} (${from}), ${bs.members.length} properties`));
    const props = bindingProps(nodes).filter((p) => !(ctxBox && p.name === 'DataContext'));
    const locked = new Set(nodes.flatMap((n) => n.locked));
    const isBound = (p) => { const v = valueOf(nodes, p.name); return !v.mixed && typeof v.value === 'string' && /^\{/.test(v.value); };
    const groups = new Map();
    const put = (cat, p) => { if (!groups.has(cat)) groups.set(cat, []); groups.get(cat).push(p); };
    for (const p of props) put(isBound(p) ? 'Bound' : p.category === 'Items' ? 'Items' : 'Available', p);
    const order = ['Items', 'Bound', 'Available'];
    // list controls get the item template tools first
    if (nodes.length === 1 && LIST_CONTROLS.has(nodes[0].local)) host.appendChild(itemsTools(nodes[0]));
    for (const cat of order) {
      const list = groups.get(cat);
      if (!list || !list.length) continue;
      const sec = el('div', 'pg-cat');
      const head = el('div', 'pg-cat-head', cat);
      head.addEventListener('click', () => sec.classList.toggle('closed'));
      sec.appendChild(head);
      const body = el('div', 'pg-cat-body');
      for (const p of list) body.appendChild(bindRow(p, nodes, locked.has(p.name)));
      sec.appendChild(body);
      host.appendChild(sec);
    }
  }

  function bindRow(p, nodes, isLocked) {
    const row = el('div', 'pg-row bd-row');
    row.dataset.prop = p.name;
    // the page's NavigationPage settings get short names; the tooltip keeps the property
    const label = el('div', 'pg-label', p.category === 'Navigation bar' ? (NAV_LABELS[p.name] || p.name.replace(/^NavigationPage\./, '')) : p.name);
    label.title = p.name;
    const cell = el('div', 'pg-cell bd-cell');
    const v = valueOf(nodes, p.name);
    const raw = v.mixed ? '' : v.value || '';
    const parsed = parseBinding(raw);
    if (parsed) label.classList.add('is-set');

    const path = el('select', 'bd-path');
    const blank = el('option', '', v.mixed ? '(mixed)' : 'No binding'); blank.value = '';
    path.appendChild(blank);
    const wanted = COMPAT[p.kind];
    const ctx = bindContext(nodes[0]);
    const fits = ctx.members.filter((m) => !wanted || wanted.includes(m.kind));
    const rest = ctx.members.filter((m) => wanted && !wanted.includes(m.kind));
    if (S.template) {
      const g0 = el('optgroup'); g0.label = 'The item';
      const o0 = el('option', '', '.  (the item itself' + (S.template.itemType ? ', ' + S.template.itemType : '') + ')'); o0.value = '.';
      g0.appendChild(o0); path.appendChild(g0);
    }
    const label2 = (m) => m.name + '  (' + m.type + ')';
    const group = (title, list) => {
      if (!list.length) return;
      const g = el('optgroup'); g.label = title;
      list.forEach((m) => { const o = el('option', '', label2(m)); o.value = m.name; g.appendChild(o); });
      path.appendChild(g);
    };
    if (wanted) { group('Matching type', fits); group('Other', rest); } else group('Properties', ctx.members);
    if (parsed && parsed.path && !(S.template && parsed.path === '.') && !ctx.members.some((m) => m.name === parsed.path)) {
      const o = el('option', '', parsed.path); o.value = parsed.path; path.appendChild(o);
    }
    path.value = parsed ? parsed.path : '';
    cell.appendChild(path);

    const targets = () => selectedNodes().map((n) => n.path);
    const write = (b, bindName) => setProps(targets(), { [p.name]: b ? composeBinding(b) : null }, bindName ? { bind: bindName } : undefined);
    path.addEventListener('change', () => {
      if (path.value === '') { write(null); return; }
      const base = parsed || { path: '', args: [] };
      const next = { path: path.value, args: base.args.slice() };
      const m = memberFor(path.value);
      // two way by default for selection style properties, where the user expects to write back
      if (!parsed && (p.name === 'SelectedItem' || p.name === 'SelectedIndex') && !argOf(next, 'Mode')) next.args.push(['Mode', 'TwoWay']);
      // a read only source (record, init, get only) cannot take a two way binding, so use one way
      if (!parsed && ((m && m.canWrite === false) || path.value === '.') && !argOf(next, 'Mode') && nodes.some((x) => TWO_WAY.has(x.local + '.' + p.name))) next.args.push(['Mode', 'OneWay']);
      // the item itself needs no code-behind change
      write(next, path.value === '.' ? undefined : m ? m.name : path.value.split('.')[0]);
    });

    if (parsed) {
      const opts = el('div', 'bd-opts');
      const mode = el('select', 'bd-mode'); mode.title = 'Binding mode';
      MODES.forEach((m) => { const o = el('option', '', m || 'Default'); o.value = m; mode.appendChild(o); });
      mode.value = argOf(parsed, 'Mode');
      mode.addEventListener('change', () => write(withArg(parsed, 'Mode', mode.value)));
      opts.appendChild(mode);
      if (['text', 'string', 'number'].includes(p.kind)) {
        const fmt = el('input', 'bd-fmt'); fmt.type = 'text'; fmt.placeholder = 'Format {0:F2}';
        fmt.title = 'StringFormat, for example {0:F2} or Total: {0}. Pick a preset from the list or type your own.';
        const mem = memberFor(parsed.path);
        const dl = el('datalist'); dl.id = 'fmt-' + p.name;
        for (const f of formatPresets(mem ? mem.type : '')) { const o = el('option'); o.value = f[0]; o.label = f[1]; dl.appendChild(o); }
        fmt.setAttribute('list', dl.id);
        opts.appendChild(dl);
        const cur = argOf(parsed, 'StringFormat');
        fmt.value = cur.replace(/^\{\}/, '');
        fmt.addEventListener('change', () => {
          const t = fmt.value.trim();
          // a format starting with { needs the {} escape in Avalonia markup
          write(withArg(parsed, 'StringFormat', t ? (t[0] === '{' ? '{}' + t : t) : ''));
        });
        opts.appendChild(fmt);
      }
      cell.appendChild(opts);
    } else if (raw && /^\{/.test(raw)) {
      cell.appendChild(el('div', 'bd-note', 'Custom: ' + raw));
    } else if (raw) {
      cell.appendChild(el('div', 'bd-note', 'Value: ' + raw));
    }
    if (isLocked) { path.disabled = true; path.title = 'Defined through a property element. Edit it in the AXAML source.'; }
    row.appendChild(label);
    row.appendChild(cell);
    row.addEventListener('mouseenter', () => { $('#props-desc').textContent = ''; $('#props-desc').appendChild(el('b', '', p.name)); $('#props-desc').appendChild(el('div', '', p.desc || '')); });
    return row;
  }

  /** The classes of the project the item type can be, by name; asked from the host once, the answer redraws the panel. */
  function itemClassNames(extra) {
    if (!S.formModels && !S.modelsAsked) { S.modelsAsked = true; S.wantModels = true; bridge.send({ type: 'loadFormModels' }); }
    const names = new Map();
    for (const m of S.formModels || []) if (!names.has(m.name)) names.set(m.name, m.ns || '');
    for (const k of Object.keys((S.bindables && S.bindables.types) || {})) if (!names.has(k)) names.set(k, '');
    if (extra && !names.has(extra)) names.set(extra, '');
    return [...names.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }

  /**
   * Picks the class a list's items are, for a list whose ItemsSource does not say (a static, or set in code).
   * A list that has no template gets one made for that class, showing each item with a control of the project
   * typed to it when there is one. A list that has one gets the class as the DataType of its template.
   */
  /** A template with no item type: a blank item to design, for lists that have no data class yet. */
  function blankTemplateButtons(n) {
    const row = el('div', 'bd-blank');
    row.appendChild(el('div', 'bd-note', 'No data class yet? Start with a blank item and design it now. Bind its fields later.'));
    const b1 = el('button', 'pg-btn bd-create-blank', 'Create blank ItemTemplate');
    b1.addEventListener('click', () => bridge.send({ type: 'createItemTemplate', path: n.path, itemType: '' }));
    const b2 = el('button', 'pg-btn bd-create-blank-edit', 'Create blank and edit in a new window');
    b2.addEventListener('click', () => bridge.send({ type: 'createItemTemplate', path: n.path, itemType: '', edit: true }));
    row.appendChild(b1);
    row.appendChild(b2);
    return row;
  }
  function itemTypePicker(n, hasTemplate) {
    const wrap = el('div', 'bd-pick');
    if (!hasTemplate) wrap.appendChild(blankTemplateButtons(n));
    const state = (S.itemChoice = S.itemChoice && S.itemChoice.path === n.path ? S.itemChoice : { path: n.path, type: '', with: '' });
    const current = n.itemTemplateType || '';
    if (!state.type) state.type = current;
    const classes = itemClassNames(current);
    wrap.appendChild(el('div', 'bd-note', hasTemplate ? 'Item type of the template' + (current ? ': ' + current : '') : 'Item type'));
    if (!S.formModels && classes.length === 0) { wrap.appendChild(el('div', 'bd-note', 'Reading the classes of the project...')); return wrap; }
    const sel = el('select', 'bd-path bd-type');
    sel.setAttribute('aria-label', 'Item type');
    const none = el('option', '', 'Choose a class...');
    none.value = '';
    sel.appendChild(none);
    for (const [name, ns] of classes) { const o = el('option', '', name + (ns ? '  (' + ns + ')' : '')); o.value = name; sel.appendChild(o); }
    sel.value = state.type;
    sel.addEventListener('change', () => { state.type = sel.value; state.with = ''; drawAfter(); });
    wrap.appendChild(sel);
    const after = el('div', 'bd-after');
    wrap.appendChild(after);
    const drawAfter = () => {
      after.textContent = '';
      const t = state.type;
      if (hasTemplate) {
        if (t && t !== current) {
          const b = el('button', 'pg-btn bd-settype', 'Use ' + t + ' as the item type');
          b.title = 'Sets x:DataType on the DataTemplate and moves {Binding .} to a field of ' + t;
          b.addEventListener('click', () => bridge.send({ type: 'setItemType', path: n.path, itemType: t }));
          after.appendChild(b);
        }
        return;
      }
      if (!t) return;
      // a control of the project that shows this class is the natural way to show each item
      const ctls = (S.projectControls || []).filter((c) => c.dataType === t);
      let ctl = null;
      if (ctls.length) {
        if (state.with === '') state.with = ctls[0].tag;
        after.appendChild(el('div', 'bd-note', 'Show each item with:'));
        const w = el('select', 'bd-path bd-with');
        w.setAttribute('aria-label', 'Show each item with');
        const txt = el('option', '', 'A TextBlock with a property');
        txt.value = '';
        w.appendChild(txt);
        for (const c of ctls) { const o = el('option', '', c.tag); o.value = c.tag; w.appendChild(o); }
        w.value = state.with === '-' ? '' : state.with;
        w.addEventListener('change', () => { state.with = w.value || '-'; drawAfter(); });
        after.appendChild(w);
        if (state.with !== '-') ctl = ctls.find((c) => c.tag === state.with) || null;
      }
      let prop;
      const model = (S.formModels || []).find((m) => m.name === t);
      if (!ctl && model && model.fields.length) {
        after.appendChild(el('div', 'bd-note', 'Show this property:'));
        prop = el('select', 'bd-path');
        model.fields.forEach((f) => { const o = el('option', '', f.member + '  (' + f.type + ')'); o.value = f.member; prop.appendChild(o); });
        const firstStr = model.fields.find((f) => f.kind === 'text' || f.kind === 'multi');
        prop.value = (firstStr || model.fields[0]).member;
        after.appendChild(prop);
      }
      const msg = (edit) => {
        const m = { type: 'createItemTemplate', path: n.path, itemType: t };
        if (ctl) m.control = { tag: ctl.tag, ns: ctl.ns }; else if (prop) m.prop = prop.value;
        if (edit) m.edit = true;
        bridge.send(m);
      };
      const b1 = el('button', 'pg-btn bd-create', 'Create ItemTemplate');
      b1.addEventListener('click', () => msg(false));
      const b2 = el('button', 'pg-btn bd-create-edit', 'Create and edit in a new window');
      b2.addEventListener('click', () => msg(true));
      after.appendChild(b1);
      after.appendChild(b2);
    };
    drawAfter();
    return wrap;
  }

  /** ItemTemplate generator for list controls bound to a collection. */
  function itemsTools(n) {
    const box = el('div', 'bd-items');
    box.appendChild(el('div', 'bd-items-title', 'Item template'));
    const parsed = parseBinding(n.attrs.ItemsSource);
    const m = parsed ? memberFor(parsed.path) : null;
    if (n.propElements && n.propElements.includes('ItemTemplate')) {
      box.appendChild(el('div', 'bd-note', 'This control already has an ItemTemplate.'));
      const edit = el('button', 'pg-btn bd-edit', 'Edit template in a new window');
      edit.title = 'Design the item visually, with the item type as the binding context';
      edit.addEventListener('click', () => bridge.send({ type: 'openTemplate', path: n.path }));
      box.appendChild(edit);
      box.appendChild(itemTypePicker(n, true));
      return box;
    }
    if (!m || m.kind !== 'collection' || !m.itemType) {
      box.appendChild(el('div', 'bd-note', 'Start with a blank item, bind ItemsSource to a collection property below, or pick what the items are.'));
      box.appendChild(itemTypePicker(n, false));
      return box;
    }
    const short = m.itemType.replace(/\?$/, '').replace(/<[\s\S]*$/, '').split('.').pop();
    const info = S.bindables.types[short];
    box.appendChild(el('div', 'bd-note', 'Items are ' + short + '.'));
    let prop;
    if (info && info.members.length) {
      prop = el('select', 'bd-path');
      info.members.forEach((x) => { const o = el('option', '', x.name + '  (' + x.type + ')'); o.value = x.name; prop.appendChild(o); });
      const firstStr = info.members.find((x) => x.kind === 'string');
      prop.value = (firstStr || info.members[0]).name;
      const lab = el('div', 'bd-note', 'Show this property:');
      box.appendChild(lab);
      box.appendChild(prop);
    }
    box.appendChild(blankTemplateButtons(n));
    const btn = el('button', 'pg-btn bd-create', 'Create ItemTemplate');
    btn.addEventListener('click', () => bridge.send({ type: 'createItemTemplate', path: n.path, itemType: m.itemType, prop: prop ? prop.value : undefined }));
    box.appendChild(btn);
    const both = el('button', 'pg-btn bd-create-edit', 'Create and edit in a new window');
    both.addEventListener('click', () => bridge.send({ type: 'createItemTemplate', path: n.path, itemType: m.itemType, prop: prop ? prop.value : undefined, edit: true }));
    box.appendChild(both);
    return box;
  }

  function buildEvents(host, nodes) {
    const n = nodes[0];
    const evs = eventsForNode(n);
    const info = typeInfo(n.local);
    const own = evs.filter((e) => !S.catalog.commonEvents.some((c) => c.name === e.name));
    const common = evs.filter((e) => S.catalog.commonEvents.some((c) => c.name === e.name));
    const section = (title, list) => {
      if (!list.length) return;
      const sec = el('div', 'pg-cat');
      const head = el('div', 'pg-cat-head', title);
      head.addEventListener('click', () => sec.classList.toggle('closed'));
      sec.appendChild(head);
      const body = el('div', 'pg-cat-body');
      for (const e of list) body.appendChild(eventRow(e, nodes));
      sec.appendChild(body);
      host.appendChild(sec);
    };
    if (nodes.length > 1) host.appendChild(el('div', 'empty-note', 'Select a single control to edit its events.'));
    section(n.local + ' events', own);
    section('Common events', common);
  }

  function eventRow(e, nodes) {
    const n = nodes[0];
    const row = el('div', 'pg-row ev-row');
    row.dataset.event = e.name;
    const label = el('div', 'pg-label', e.name);
    const cell = el('div', 'pg-cell');
    const input = el('input', 'pg-input'); input.type = 'text';
    input.value = n.attrs[e.name] || '';
    input.placeholder = (n.attrs.Name || n.local) + '_' + e.name;
    if (n.attrs[e.name]) label.classList.add('is-set');
    const go = el('button', 'pg-btn', '→');
    go.title = 'Create the handler if needed and jump to it in the code-behind';
    // Enter (or a click on the arrow) and the change that follows when focus moves to the code are one request
    let last = { v: null, t: 0 };
    const doWire = () => {
      const v = input.value.trim();
      const now = Date.now();
      if (last.v === v && now - last.t < 1000) return;
      last = { v, t: now };
      wireEvent(n, e.name, v);
    };
    input.addEventListener('keydown', (k) => { if (k.key === 'Enter') { k.preventDefault(); doWire(); } });
    input.addEventListener('dblclick', () => { if (!input.value) doWire(); });
    input.addEventListener('change', () => {
      const val = input.value.trim();
      if (val === '') setProps([n.path], { [e.name]: null });
      else doWire();
    });
    go.addEventListener('click', doWire);
    const wrap = el('div', 'pg-color');
    wrap.appendChild(input); wrap.appendChild(go);
    cell.appendChild(wrap);
    row.appendChild(label); row.appendChild(cell);
    const desc = () => { $('#props-desc').textContent = ''; $('#props-desc').appendChild(el('b', '', e.name)); $('#props-desc').appendChild(el('div', '', `${e.desc} Handler: (object? sender, ${e.args.split('.').pop()} e)`)); };
    row.addEventListener('mouseenter', desc);
    row.addEventListener('focusin', desc);
    return row;
  }

  /** The + in the Properties header: adds things to the file being designed. */
  function showAddMenu() {
    const r = $('#props-add').getBoundingClientRect();
    const items = [];
    if (S.template) {
      items.push({ label: 'Add all fields to this item', run: () => addAllFields() });
      items.push({ label: 'Add one field', hint: 'drag or double-click in the Fields list', run: () => toast('Drag a field from the Fields list in the toolbox onto the item, or double-click it.') });
    } else {
      const canProp = !!(S.bindables && (S.bindables.source === 'code-behind' || S.bindables.ownClass));
      items.push({ label: 'New property', disabled: !canProp, hint: canProp ? '' : 'needs a data class you can edit here', run: () => {
        setTab('bindings');
        const btn = [...document.querySelectorAll('.bd-newprop button')].find((b) => b.textContent === '+ New property');
        if (btn) btn.click();
      } });
      items.push({ label: 'New event handler', hint: 'select a control first', run: () => {
        if (!primary()) { toast('Select a control first, then add its event handler.'); return; }
        setTab('events');
      } });
    }
    items.push({ label: 'Add control', hint: 'search the toolbox', run: () => {
      const search = $('#tb-search');
      if (search) { search.focus(); search.select(); }
    } });
    showContextMenu(r.left, r.bottom + 2, items);
  }

  function setTab(t) {
    S.tab = t;
    document.querySelectorAll('.ptab').forEach((b) => b.classList.toggle('active', b.dataset.tab === t));
    S.propsSig = '';
    refreshProps();
  }

  // ------------------------------------------------------------------ controls tree
  /*
   * Every control of the file as a tree, beside the canvas. Clicking a row selects the control; right-clicking it
   * adds a control inside, before or after it, which is easier than aiming at a container that its first child
   * already fills on the canvas.
   */
  /** The kind a node takes children as: the root of the file by rootKind, any other by its catalog entry. */
  function childKind(n) {
    return n === S.tree ? rootKind(n) : kindOf(n);
  }
  /** Whether n can take one more control as its content. */
  function hasRoomInside(n) {
    const kind = childKind(n);
    if (kind === 'none') return false;
    if (kind === 'single' || kind === 'split') return n.children.length === 0;
    return true;
  }
  /** Whether a control can go beside n in its parent (not beside the root, nor beside the only content of a single-content parent). */
  function hasRoomBeside(n) {
    const p = parentOf(n.path);
    if (!p) return false;
    if (p.paneChildren && p.paneChildren.includes(n)) return false;
    const kind = childKind(p);
    return kind !== 'single' && kind !== 'split' && kind !== 'none';
  }
  /** Sends the insert of a control: into parent at index, or into its pane or drawer when slot is 'pane'. */
  function addControlTo(tag, parent, index, slot) {
    const attrs = Object.assign({}, stretchAttrs(tag, childKind(parent)));
    const auto = autoBindFor(tag);
    if (auto) Object.assign(attrs, auto.attrs);
    const op = { type: 'insert', parent: parent.path, tag, attrs };
    if (index !== undefined) op.index = index;
    if (slot) op.slot = slot;
    const pc = projectControl(tag);
    if (pc) op.ns = pc.ns;
    sendOps([op], auto ? { bind: auto.bind } : undefined);
  }
  /** The ways a control can be added next to n: inside it, into its pane or drawer, before it and after it. */
  function addPlacesFor(n) {
    const out = [];
    if (hasRoomInside(n)) out.push({ label: 'Add Control Inside...', title: 'Add inside ' + nodeLabel(n), run: (tag) => addControlTo(tag, n) });
    if (PANE_HOSTS.has(n.local) && !(n.paneChildren || []).length) {
      const slotName = n.local === 'DrawerPage' ? 'Drawer' : 'Pane';
      out.push({ label: 'Add Control to ' + slotName + '...', title: 'Add to the ' + slotName.toLowerCase() + ' of ' + nodeLabel(n), run: (tag) => addControlTo(tag, n, undefined, 'pane') });
    }
    if (hasRoomBeside(n)) {
      const p = parentOf(n.path);
      const i = p.children.indexOf(n);
      out.push({ label: 'Add Control Before...', title: 'Add before ' + nodeLabel(n), run: (tag) => addControlTo(tag, p, i) });
      out.push({ label: 'Add Control After...', title: 'Add after ' + nodeLabel(n), run: (tag) => addControlTo(tag, p, i + 1) });
    }
    return out;
  }
  /** What a row shows: the type, and the name or a short piece of its text. */
  function nodeLabel(n) {
    return n.attrs.Name ? n.local + ' ' + n.attrs.Name : n.local;
  }
  function nodeHint(n) {
    if (n.attrs.Name) return '#' + n.attrs.Name;
    const t = n.attrs.Content || n.attrs.Header || n.attrs.Text || n.attrs.Title || n.text || '';
    return t && !t.startsWith('{') ? '"' + (t.length > 24 ? t.slice(0, 23) + '...' : t) + '"' : '';
  }

  function refreshTree() {
    const host = $('#tree-list');
    // built when shown; setSide builds it on opening
    if (!host || host.parentElement.hidden) return;
    if (!S.tree) { host.textContent = ''; S.treeFor = null; return; }
    // the selected controls are shown: their ancestors open
    for (const p of S.selection) for (let c = parentOf(p); c; c = parentOf(c.path)) S.treeClosed.delete(c.path);
    if (S.treeFor !== S.tree || S.treeClosedKey !== [...S.treeClosed].join('|')) buildTree(host);
    host.querySelectorAll('.tr-row').forEach((r) => {
      r.classList.toggle('sel', S.selection.includes(r.dataset.node));
      const e = pathIndex.get(r.dataset.node);
      const own = !!activeRange() && !!e && Object.keys(e.node.sizeOwn || {}).length > 0;
      r.classList.toggle('size-own', own);
    });
    const last = S.selection.length ? host.querySelector('.tr-row[data-node="' + cssEscape(S.selection[S.selection.length - 1]) + '"]') : null;
    if (last && last.scrollIntoView && !isVisibleIn(last, host)) last.scrollIntoView({ block: 'nearest' });
  }
  function isVisibleIn(row, host) {
    const r = row.getBoundingClientRect(), h = host.getBoundingClientRect();
    return r.top >= h.top && r.bottom <= h.bottom;
  }
  function buildTree(host) {
    const scroll = host.scrollTop;
    host.textContent = '';
    S.treeFor = S.tree;
    S.treeClosedKey = [...S.treeClosed].join('|');
    const addRow = (n, depth, slot) => {
      const kids = n.children.length + (n.paneChildren ? n.paneChildren.length : 0);
      const row = el('div', 'tr-row');
      row.dataset.node = n.path; // not data-path: that marks controls on the canvas
      row.style.paddingLeft = 4 + depth * 14 + 'px';
      row.tabIndex = -1;
      const caret = el('span', 'tr-caret' + (kids ? '' : ' leaf'), kids ? (S.treeClosed.has(n.path) ? '▸' : '▾') : '');
      if (kids) caret.addEventListener('click', (ev) => { ev.stopPropagation(); toggleTreeNode(n.path); });
      row.appendChild(caret);
      if (slot) row.appendChild(el('span', 'tr-slot', slot));
      row.appendChild(el('span', 'tr-type', n.local));
      const hint = nodeHint(n);
      if (hint) row.appendChild(el('span', 'tr-hint', hint));
      row.title = n.tag + (hint ? ' ' + hint : '');
      row.addEventListener('click', (ev) => {
        if (ev.ctrlKey || ev.metaKey || ev.shiftKey) {
          if (n === S.tree) return;
          setSelection(S.selection.includes(n.path) ? S.selection.filter((p) => p !== n.path) : [...S.selection.filter((p) => p !== S.tree.path), n.path]);
        } else setSelection([n.path]);
      });
      row.addEventListener('contextmenu', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        if (!S.selection.includes(n.path)) setSelection([n.path]);
        showTreeMenu(n, ev.clientX, ev.clientY);
      });
      host.appendChild(row);
      if (S.treeClosed.has(n.path)) return;
      const paneName = n.local === 'DrawerPage' ? 'Drawer' : 'Pane';
      (n.paneChildren || []).forEach((c) => addRow(c, depth + 1, paneName));
      n.children.forEach((c) => addRow(c, depth + 1));
    };
    addRow(S.tree, 0);
    host.scrollTop = scroll;
  }
  /** The tree's right-click menu for the control at path (the root when there is none), from anywhere in the designer. */
  function openControlMenuFor(path, ev) {
    ev.preventDefault();
    ev.stopPropagation();
    if (!S.tree) return;
    const n = (path !== undefined && findByPath(S.tree, path)) || S.tree;
    if (!S.selection.includes(n.path)) setSelection([n.path]);
    showTreeMenu(n, ev.clientX, ev.clientY);
  }
  function toggleTreeNode(path) {
    if (S.treeClosed.has(path)) S.treeClosed.delete(path);
    else S.treeClosed.add(path);
    refreshTree();
  }
  function showTreeMenu(n, x, y) {
    const items = addPlacesFor(n).map((pl) => ({ label: pl.label, run: () => openAddPicker(pl, x, y) }));
    if (!items.length) items.push({ label: n.local + ' cannot hold another control', disabled: true });
    const sel = selectedNodes().filter((c) => c !== S.tree);
    items.push('-');
    if (n !== S.tree) {
      items.push({ label: sel.length > 1 ? 'Wrap ' + sel.length + ' controls in...' : 'Wrap in...', hint: 'Ctrl+G', run: () => openWrapDialog(sel) });
      items.push({ label: 'Duplicate', hint: 'Ctrl+D', run: () => sendOps([{ type: 'duplicate', paths: sel.map((c) => c.path) }]) });
      items.push({ label: 'Delete', hint: 'Del', danger: true, run: () => sendOps([{ type: 'remove', paths: sel.map((c) => c.path) }], { selectParent: true }) });
      items.push('-');
    }
    const anyKids = (c) => c.children.length + (c.paneChildren ? c.paneChildren.length : 0) > 0;
    items.push({ label: 'Expand All', run: () => { S.treeClosed.clear(); refreshTree(); } });
    items.push({ label: 'Collapse All', run: () => { walk(S.tree, (c) => { if (c !== S.tree && anyKids(c)) S.treeClosed.add(c.path); }); refreshTree(); } });
    showContextMenu(x, y, items);
  }

  /** A searchable list of the toolbox controls; picking one runs place.run with its tag. */
  function openAddPicker(place, x, y) {
    closeAddPicker();
    const tags = [];
    for (const sec of toolboxSections()) for (const it of sec.items) if (!it.create && !tags.some((t) => t.tag === it.tag)) tags.push({ tag: it.tag, desc: it.desc, section: sec.section });
    const pop = el('div', 'add-picker');
    pop.id = 'add-picker';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', place.title);
    pop.appendChild(el('div', 'ap-title', place.title));
    const search = el('input', 'ap-search');
    search.type = 'search';
    search.placeholder = 'Search controls';
    search.setAttribute('aria-label', 'Search controls');
    pop.appendChild(search);
    const list = el('div', 'ap-list');
    list.setAttribute('role', 'listbox');
    pop.appendChild(list);
    let shown = [];
    let active = 0;
    const pick = (tag) => { closeAddPicker(); place.run(tag); };
    const paint = () => {
      list.querySelectorAll('.ap-item').forEach((r, i) => { r.classList.toggle('active', i === active); r.setAttribute('aria-selected', String(i === active)); });
      const a = list.querySelector('.ap-item.active');
      if (a && a.scrollIntoView) a.scrollIntoView({ block: 'nearest' });
    };
    const fill = () => {
      const q = search.value.trim().toLowerCase();
      // names that start with the search come first, then names and descriptions that contain it
      shown = q ? tags.filter((t) => t.tag.toLowerCase().includes(q) || t.desc.toLowerCase().includes(q)).sort((a, b) => (b.tag.toLowerCase().startsWith(q) - a.tag.toLowerCase().startsWith(q)) || (b.tag.toLowerCase().includes(q) - a.tag.toLowerCase().includes(q))) : tags;
      active = 0;
      list.textContent = '';
      let sec = null;
      shown.forEach((t) => {
        if (!q && t.section !== sec) { sec = t.section; list.appendChild(el('div', 'ap-sec', sec)); }
        const r = el('div', 'ap-item');
        r.setAttribute('role', 'option');
        r.dataset.tag = t.tag;
        r.appendChild(el('span', 'ap-name', t.tag));
        r.appendChild(el('span', 'ap-desc', t.desc));
        r.addEventListener('mousedown', (ev) => { ev.preventDefault(); pick(t.tag); });
        list.appendChild(r);
      });
      if (!shown.length) list.appendChild(el('div', 'empty-note', 'No controls match.'));
      paint();
    };
    search.addEventListener('input', fill);
    search.addEventListener('keydown', (ev) => {
      if (ev.key === 'ArrowDown') { ev.preventDefault(); active = Math.min(shown.length - 1, active + 1); paint(); }
      else if (ev.key === 'ArrowUp') { ev.preventDefault(); active = Math.max(0, active - 1); paint(); }
      else if (ev.key === 'Enter') { ev.preventDefault(); if (shown[active]) pick(shown[active].tag); }
      else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); closeAddPicker(); }
    });
    document.body.appendChild(pop);
    pop.style.left = Math.max(4, Math.min(x, window.innerWidth - 300)) + 'px';
    pop.style.top = Math.max(4, Math.min(y, window.innerHeight - 380)) + 'px';
    fill();
    search.focus();
    // a click anywhere else closes it (the menu click that opened it is already over)
    document.addEventListener('mousedown', addPickerOutside, true);
  }
  function addPickerOutside(ev) {
    const pop = $('#add-picker');
    if (pop && !(ev.target.closest && ev.target.closest('#add-picker'))) closeAddPicker();
  }
  function closeAddPicker() {
    const pop = $('#add-picker');
    if (pop) pop.remove();
    document.removeEventListener('mousedown', addPickerOutside, true);
  }

  // ------------------------------------------------------------------ outline (control picker)
  function refreshOutline() {
    const sel = $('#outline');
    if (!sel) return;
    sel.textContent = '';
    if (!S.tree) return;
    const add = (n, depth) => {
      const o = el('option', '', '  '.repeat(depth) + (n.attrs.Name ? n.attrs.Name + ' (' + n.local + ')' : n.local));
      o.value = n.path;
      sel.appendChild(o);
      n.children.forEach((c) => add(c, depth + 1));
    };
    add(S.tree, 0);
    const p = S.selection[S.selection.length - 1];
    sel.value = p !== undefined ? p : '';
    refreshTree();
  }

  // ------------------------------------------------------------------ status
  /** The next steps for the selection, each with its key: none selected, one, or several. */
  const STATUS_KEYS = {
    none: [['Drag', 'from the Toolbox'], ['Ctrl+V', 'Paste'], ['Ctrl+0', 'Fit'], ['Ctrl+1', '100%']],
    one: [['Enter', 'Add handler'], ['Ctrl+D', 'Duplicate'], ['Ctrl+G', 'Wrap'], ['Del', 'Delete'], ['Esc', 'Deselect']],
    many: [['Arrows', 'Nudge'], ['Ctrl+G', 'Wrap'], ['Ctrl+D', 'Duplicate'], ['Del', 'Delete'], ['Esc', 'Deselect']],
  };
  function statusKeys(count) {
    const box = el('span', 'status-keys');
    box.setAttribute('aria-label', 'Shortcuts');
    for (const [k, what] of STATUS_KEYS[count === 0 ? 'none' : count === 1 ? 'one' : 'many']) {
      const item = el('span', 'status-key');
      item.appendChild(el('kbd', '', k));
      item.appendChild(document.createTextNode(' ' + what));
      box.appendChild(item);
    }
    return box;
  }
  function updateStatus() {
    const st = $('#status-sel');
    if (!st) return;
    if (!S.tree) { st.textContent = ''; delete st.dataset.key; return; }
    const n = primary();
    const e = n ? elFor(n.path) : null;
    const r = e ? relRect(e) : null;
    const size = r ? `${Math.round(r.w)} x ${Math.round(r.h)}` : '';
    // the path from the root to the selection: click a part to select that parent
    const chain = [];
    for (let c = n || S.tree; c; c = c === S.tree ? null : parentOf(c.path)) chain.unshift(c);
    const key = chain.map((c) => c.path + ':' + c.local + ':' + (c.attrs.Name || '')).join('|') + '|' + (n ? '1' : '0') + '|' + size + '|' + S.selection.length;
    if (st.dataset.key === key) return;
    st.dataset.key = key;
    st.textContent = '';
    const nav = el('nav', 'crumbs');
    nav.setAttribute('aria-label', 'Selection path');
    chain.forEach((c, i) => {
      if (i) { const sep = el('span', 'crumb-sep', '›'); sep.setAttribute('aria-hidden', 'true'); nav.appendChild(sep); }
      const b = el('button', 'crumb' + (n && i === chain.length - 1 ? ' cur' : ''), c.local + (c.attrs.Name ? ' #' + c.attrs.Name : ''));
      b.type = 'button';
      b.dataset.path = c.path;
      b.title = 'Select ' + c.local;
      if (n && i === chain.length - 1) b.setAttribute('aria-current', 'true');
      b.addEventListener('click', () => setSelection([c.path]));
      b.addEventListener('contextmenu', (ev) => openControlMenuFor(c.path, ev));
      b.addEventListener('mouseenter', () => setHover(c.path));
      b.addEventListener('mouseleave', () => setHover(null));
      nav.appendChild(b);
    });
    st.appendChild(nav);
    const extra = (S.selection.length > 1 ? `${S.selection.length} selected   ` : '') + size;
    if (extra) st.appendChild(el('span', 'crumb-size', extra));
    st.appendChild(statusKeys(n ? S.selection.length : 0));
    nav.scrollLeft = nav.scrollWidth;
  }

  // ------------------------------------------------------------------ doc updates
  /**
   * A Styles (or Resources) block added at the top of the file moves every control one place down: the old path of
   * a control to its new one, or null when the file did not shift that way.
   */
  function shiftedPaths(oldTree, newTree) {
    if (!oldTree || !newTree || !oldTree.children || !newTree.children) return null;
    const a = oldTree.children.map((c) => c.path), b = newTree.children.map((c) => c.path);
    if (!a.length || a.length !== b.length) return null;
    const first = (p) => parseInt(String(p).split('.')[0], 10);
    const by = first(b[0]) - first(a[0]);
    if (by <= 0 || !a.every((p, i) => first(b[i]) - first(p) === by && oldTree.children[i].local === newTree.children[i].local)) return null;
    return (p) => {
      if (p === '' || p === null || p === undefined) return p;
      const parts = String(p).split('.');
      parts[0] = String(parseInt(parts[0], 10) + by);
      return parts.join('.');
    };
  }

  function onDoc(msg) {
    const shift = shiftedPaths(S.tree, msg.tree);
    if (shift) {
      S.selection = S.selection.map(shift);
      if (S.classDialog && S.classDialog.path) S.classDialog.path = shift(S.classDialog.path);
    }
    S.tree = msg.tree;
    if (msg.file) { S.file = msg.file; setTopTitle(); }
    S.comp = msg.component || null;
    if (!S.comp) S.compRec = null;
    else {
      const pcs = COMP_BUILT_IN.map((x) => x[0]).concat((S.comp.states || []).map((s) => s.pc));
      if (S.compRec && !pcs.includes(S.compRec)) S.compRec = null;
      if (S.compPendingRec && pcs.includes(S.compPendingRec)) { S.compRec = S.compPendingRec; S.compPendingRec = null; S.compView = 'design'; }
    }
    S.sizeRules = msg.sizeRules || null;
    S.errors = msg.errors || [];
    S.fileKind = msg.kind || 'Window';
    const wasTemplate = !!S.template;
    S.template = msg.template || null;
    document.body.classList.toggle('template-mode', !!S.template);
    if (!!S.template !== wasTemplate || S.template) buildFields();
    reindex();
    // keep selection when possible
    let sel = S.selection.filter((p) => pathIndex.has(p));
    if (msg.selectPath !== undefined && msg.selectPath !== null) sel = msg.selectPath === '' ? [''] : String(msg.selectPath).split('|');
    S.selection = sel.filter((p) => pathIndex.has(p));
    const banner = $('#errbanner');
    if (S.errors.length) {
      banner.textContent = `AXAML has ${S.errors.length} problem${S.errors.length > 1 ? 's' : ''}: ${S.errors[0].message}` + (S.errors[0].line ? ` (line ${S.errors[0].line})` : '') + (msg.tree ? '' : ' - showing the last valid design.');
      banner.classList.add('show');
    } else banner.classList.remove('show');
    buildCompBar();
    if (!S.tree) return;
    const scroll = canvasWrap ? [canvasWrap.scrollLeft, canvasWrap.scrollTop] : [0, 0];
    renderSurface();
    if (canvasWrap) { canvasWrap.scrollLeft = scroll[0]; canvasWrap.scrollTop = scroll[1]; }
    refreshProps();
    refreshOutline();
  }

  // ------------------------------------------------------------------ Create component (work in progress)
  // A component is a UserControl the designer opens in its component section (src/axaml/component.ts). Its parts get
  // classes that only reach inside it, and picking a state records: every change goes into that state only, as a
  // style on the component (local|SearchBar:loading TextBox#searchBox), so the state wins over the part's class while it is on.
  const COMP_BUILT_IN = [['pointerover', 'Hover', 'the pointer is over it'], ['focus-within', 'Focused', 'focus is inside it'], ['disabled', 'Disabled', 'IsEnabled is false']];
  const COMP_NO_STATE = new Set(['Name', 'Classes']);
  const reEscape = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const sameSource = (a, b) => String(a || '').replace(/\\/g, '/').toLowerCase() === String(b || '').replace(/\\/g, '/').toLowerCase();
  /** Every state the component can record: the built in ones, then the states of its own (IsLoading turns on :loading). */
  function compStates() {
    if (!S.comp) return [];
    return COMP_BUILT_IN.map(([pc, label, why]) => ({ pc, label, why, prop: '' }))
      .concat((S.comp.states || []).map((s) => ({ pc: s.pc, label: s.label, why: s.prop + ' is true', prop: s.prop })));
  }
  function compStateLabel(pc) {
    const s = compStates().find((x) => x.pc === pc);
    return s ? s.label : pc;
  }
  /** The names a typed state gets, as the host makes them (component.ts stateNames): Loading, IsLoading, :loading. */
  function compStateNames(typed) {
    const words = String(typed || '').trim().replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[^A-Za-z0-9]+/).filter(Boolean);
    if (!words.length || !/^[A-Za-z]/.test(words[0])) return null;
    const pascal = words.map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join('');
    const prop = /^(Is|Has|Can)[A-Z]/.test(pascal) ? pascal : 'Is' + pascal;
    const pcWords = (words[0].toLowerCase() === 'is' && words.length > 1 ? words.slice(1) : words).map((w) => w.toLowerCase());
    return { prop, pc: pcWords.join('-') };
  }
  let compRuleCache = { from: null, comp: null, map: null };
  /**
   * The rules in the component's own Styles, sorted by what they do: the look a state starts from (base: by element
   * name, '' for the component), what each state sets (by element name, or by class for rules the class editor
   * recorded), and the classes of its parts.
   */
  function compRuleMap() {
    if (!S.comp || S.template) return null;
    if (compRuleCache.from === S.resources && compRuleCache.comp === S.comp) return compRuleCache.map;
    const c = S.comp;
    const head = (c.prefix ? reEscape(c.prefix) : '\\w+') + '\\|' + reEscape(c.name);
    const reState = new RegExp('^' + head + ':([A-Za-z][\\w-]*)(?:\\s+(?:(?:[A-Za-z]\\w*)?#(\\w+)|([A-Za-z]\\w*)((?:\\.[\\w-]+)+)))?$');
    const reRoot = new RegExp('^' + head + '$');
    const map = { base: {}, states: {}, classes: [] };
    for (const r of S.resources || []) {
      if (r.kind !== 'style' || !sameSource(r.source, c.source)) continue;
      const key = String(r.key || '').trim();
      const vals = {};
      for (const s of r.setters || []) if (s.property && !s.element) vals[s.property] = s.value;
      let m;
      if ((m = reState.exec(key))) {
        const st = map.states[m[1]] || (map.states[m[1]] = { byName: {}, byClass: [], count: 0 });
        st.count += Object.keys(vals).length;
        if (m[3]) st.byClass.push({ type: m[3], classes: m[4].slice(1).split('.'), vals });
        else st.byName[m[2] || ''] = Object.assign(st.byName[m[2] || ''] || {}, vals);
      } else if (reRoot.test(key)) map.base[''] = Object.assign(map.base[''] || {}, vals);
      else if ((m = /^(?:[A-Za-z]\w*)?#(\w+)(?:\.[\w-]+)*$/.exec(key))) map.base[m[1]] = Object.assign(map.base[m[1]] || {}, vals);
      else if ((m = /^([A-Za-z]\w*)\.([\w-]+)$/.exec(key))) map.classes.push({ type: m[1], cls: m[2] });
    }
    compRuleCache = { from: S.resources, comp: S.comp, map };
    return map;
  }
  /** The name a state finds an element by: '' for the component itself, null for a part with no name yet. */
  function compNameOf(n) {
    if (n === S.tree) return '';
    const a = n.compFrom || n.attrs;
    return a['x:Name'] || a.Name || null;
  }
  /** What one state sets on a node: by its classes (the class editor), then by its name. */
  function compStateVals(map, pc, n) {
    const st = map && map.states[pc];
    if (!st) return null;
    let out = null;
    const classes = ((n.compFrom || n.attrs).Classes || '').split(/\s+/).filter(Boolean);
    for (const r of st.byClass) if (r.type === n.local && r.classes.every((c) => classes.includes(c))) out = Object.assign(out || {}, r.vals);
    const nm = compNameOf(n);
    if (nm !== null && st.byName[nm]) out = Object.assign(out || {}, st.byName[nm]);
    return out;
  }
  /**
   * Gives each node the values it has in the state being recorded: the look its states start from, its own
   * attributes, then what the state sets. n.recOwn holds what the state sets, for the purple rows, and n.recIn the
   * states that change it.
   */
  function applyCompView() {
    if (!S.tree || S.template) return;
    const map = compRuleMap();
    walk(S.tree, (n) => {
      const from = n.compAttrs && n.attrs === n.compAttrs ? n.compFrom : n.attrs;
      n.compFrom = from;
      if (!map) { n.attrs = from; n.compAttrs = null; n.recOwn = null; n.recIn = null; return; }
      const nm = compNameOf(n);
      const base = nm !== null ? map.base[nm] : null;
      const rec = S.compRec ? compStateVals(map, S.compRec, n) : null;
      n.recOwn = rec && Object.keys(rec).length ? rec : null;
      n.recIn = Object.keys(map.states).filter((pc) => { const v = compStateVals(map, pc, n); return !!v && Object.keys(v).length > 0; });
      n.compAttrs = Object.assign({}, base || {}, from, rec || {});
      n.attrs = n.compAttrs;
    });
  }
  /** The component's own border, corners and opacity, which a UserControl draws around its content. */
  function compRootLook(client, root) {
    const a = root.attrs;
    const th = a.BorderThickness !== undefined ? parseThickness(a.BorderThickness) : null;
    if (th && th.some((x) => x > 0)) {
      client.style.borderStyle = 'solid';
      client.style.borderWidth = `${th[1]}px ${th[2]}px ${th[3]}px ${th[0]}px`;
      client.style.boxSizing = 'border-box';
      if (a.BorderBrush) applyBrush(client, 'borderColor', a.BorderBrush);
    }
    if (a.CornerRadius !== undefined) { const r = parseThickness(a.CornerRadius); client.style.borderRadius = `${r[0]}px ${r[1]}px ${r[2]}px ${r[3]}px`; }
    if (parseNum(a.Opacity) !== null) client.style.opacity = String(parseNum(a.Opacity));
  }
  /** Starts recording a state (or with null goes back to Normal), and redraws what shows it. */
  function compSetRec(pc) {
    S.compRec = pc || null;
    S.compMoveWarned = false;
    S.propsSig = null;
    buildCompBar();
    if (S.tree && surfaceInner) renderSurface();
    refreshProps();
    drawClassDialog();
  }
  function closeCompPop() {
    const p = document.getElementById('comp-pop');
    if (p) p.remove();
    document.removeEventListener('mousedown', compPopOutside, true);
  }
  function compPopOutside(e) {
    const p = document.getElementById('comp-pop');
    if (p && !p.contains(e.target) && !(e.target.closest && e.target.closest('.cb-chip.add'))) closeCompPop();
  }
  /** The input for a state of its own: what it will be called in code, then Add, which also starts recording it. */
  function compStateForm(host, onDone) {
    const row = el('div', 'cb-form');
    const inp = el('input', 'pg-input cb-form-input');
    inp.type = 'text';
    inp.placeholder = 'Loading';
    inp.setAttribute('aria-label', 'Name of the new state');
    const add = el('button', 'pg-btn cb-form-add', 'Add and record');
    row.appendChild(inp);
    row.appendChild(add);
    const prev = el('div', 'cb-form-prev');
    const update = () => {
      const nm = compStateNames(inp.value);
      prev.textContent = nm ? 'Adds ' + nm.prop + ' (bool) and the :' + nm.pc + ' state to ' + S.comp.name + '.axaml.cs' : 'A state of its own, such as Loading. Its Is property turns it on.';
      add.disabled = !nm;
    };
    const submit = () => {
      if (!compStateNames(inp.value)) return;
      bridge.send({ type: 'compAddState', label: inp.value.trim() });
      if (onDone) onDone();
    };
    inp.addEventListener('input', update);
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } else if (e.key === 'Escape' && onDone) { e.stopPropagation(); onDone(); } });
    add.addEventListener('click', submit);
    host.appendChild(row);
    host.appendChild(prev);
    update();
    return inp;
  }
  function openCompStatePop(anchor) {
    closeCompPop();
    const pop = el('div', 'cb-pop');
    pop.id = 'comp-pop';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'New state');
    const r = anchor.getBoundingClientRect();
    pop.style.left = Math.max(8, Math.min(r.left, window.innerWidth - 330)) + 'px';
    pop.style.top = r.bottom + 6 + 'px';
    pop.appendChild(el('div', 'cb-pop-title', 'New state'));
    document.getElementById('app').appendChild(pop);
    const inp = compStateForm(pop, closeCompPop);
    inp.focus();
    document.addEventListener('mousedown', compPopOutside, true);
  }
  /** The component bar: what it is, Design or API, and the states. Picking a state other than Normal records it. */
  function buildCompBar() {
    const bar = $('#compbar');
    const rec = $('#comp-rec');
    if (!bar || !rec) return;
    const on = !!S.comp && !S.template;
    document.body.classList.toggle('component-mode', on);
    bar.hidden = !on;
    bar.textContent = '';
    rec.textContent = '';
    if (!on) {
      rec.hidden = true;
      document.body.classList.remove('comp-recording');
      showCompApi(false);
      return;
    }
    const id = el('div', 'cb-id');
    id.appendChild(el('span', 'cb-kind', 'Component'));
    id.appendChild(el('span', 'cb-name', S.comp.name));
    const wip = el('span', 'cb-wip', 'WIP');
    wip.title = 'Create component is a work in progress. For now: parts from the toolbox, classes of their own, recorded states and the Is properties that turn them on.';
    id.appendChild(wip);
    bar.appendChild(id);
    const seg = el('div', 'cb-seg');
    seg.setAttribute('role', 'radiogroup');
    seg.setAttribute('aria-label', 'Component view');
    for (const [k, label, tip] of [['design', 'Design', 'The toolbox, the canvas and the classes of the parts'], ['api', 'API', 'The properties that turn its states on']]) {
      const b = el('button', 'cb-segb' + (S.compView === k ? ' on' : ''), label);
      b.title = tip;
      b.dataset.view = k;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(S.compView === k));
      if (k === 'api') b.appendChild(el('span', 'cb-count', String((S.comp.states || []).length)));
      b.addEventListener('click', () => { S.compView = k; closeCompPop(); buildCompBar(); });
      seg.appendChild(b);
    }
    bar.appendChild(seg);
    const states = el('div', 'cb-states');
    states.setAttribute('role', 'radiogroup');
    states.setAttribute('aria-label', 'State to record');
    states.appendChild(el('span', 'cb-label', 'State'));
    const map = compRuleMap();
    const chip = (pc, label, tip, custom) => {
      const now = (S.compRec || '') === pc;
      const b = el('button', 'cb-chip' + (custom ? ' custom' : '') + (now ? ' on' : ''), label);
      b.dataset.pc = pc;
      b.title = tip;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(now));
      const n = pc && map && map.states[pc] ? map.states[pc].count : 0;
      if (n) b.appendChild(el('span', 'cb-n', String(n)));
      b.addEventListener('click', () => { S.compView = 'design'; compSetRec(pc || null); });
      states.appendChild(b);
    };
    chip('', 'Normal', 'The look it starts with. Changes here apply in every state that does not set the same property.');
    for (const s of compStates()) chip(s.pc, s.label, 'On while ' + s.why + '. Pick it to record: every change goes into this state only.', !!s.prop);
    const add = el('button', 'cb-chip add', '+ State');
    add.title = 'A state of its own, such as Loading: adds an Is property and a pseudo-class';
    add.addEventListener('click', () => (document.getElementById('comp-pop') ? closeCompPop() : openCompStatePop(add)));
    states.appendChild(add);
    bar.appendChild(states);
    const recording = !!S.compRec && S.compView === 'design';
    rec.hidden = !recording;
    document.body.classList.toggle('comp-recording', recording);
    if (recording) {
      const label = compStateLabel(S.compRec);
      rec.appendChild(el('span', 'cr-dot'));
      const t = el('span', 'cr-text');
      t.appendChild(document.createTextNode('Recording '));
      t.appendChild(el('b', '', label));
      t.appendChild(document.createTextNode(': every change applies only while ' + label.toLowerCase()));
      rec.appendChild(t);
      rec.appendChild(el('span', 'cr-sel mono', ':' + S.compRec));
      rec.appendChild(el('span', 'cs-spacer'));
      const n = map && map.states[S.compRec] ? map.states[S.compRec].count : 0;
      rec.appendChild(el('span', 'cr-count', n + ' recorded'));
      const stop = el('button', 'pg-btn cr-stop', 'Back to Normal');
      stop.addEventListener('click', () => compSetRec(null));
      rec.appendChild(stop);
    }
    showCompApi(S.compView === 'api');
  }
  /** The API view: for now only the Is properties that turn the states on, and how a page uses them. */
  function showCompApi(on) {
    const host = $('#comp-api');
    if (!host) return;
    const wrap = $('#canvas-wrap');
    const sb = $('#sizebar');
    host.hidden = !on;
    if (wrap) wrap.hidden = on;
    if (sb) sb.classList.toggle('comp-hide', on);
    // a state name being typed survives the redraw
    const typing = host.querySelector('.cb-form-input');
    const kept = typing ? { value: typing.value, focus: document.activeElement === typing } : null;
    host.textContent = '';
    if (!on || !S.comp) return;
    const map = compRuleMap();
    const head = el('div', 'ca-head');
    const title = el('div', 'ca-title', 'API of ' + S.comp.name);
    title.appendChild(el('span', 'cb-wip', 'WIP'));
    head.appendChild(title);
    head.appendChild(el('div', 'ca-sub', 'For now the API only has the properties that turn its states on. Set or bind them where ' + S.comp.name + ' is used.'));
    host.appendChild(head);
    host.appendChild(el('div', 'ca-h', 'States of its own'));
    const own = S.comp.states || [];
    if (!S.comp.hasCode) host.appendChild(el('div', 'ca-note', S.comp.name + '.axaml.cs is missing, so it cannot have states of its own.'));
    else if (!own.length) host.appendChild(el('div', 'ca-note', 'None yet. Add one, such as Loading, then change what should look different while it is on.'));
    for (const s of own) {
      const card = el('div', 'ca-card');
      card.dataset.pc = s.pc;
      const line = el('div', 'ca-line');
      line.appendChild(el('span', 'ca-prop mono', s.prop));
      line.appendChild(el('span', 'ca-type mono', 'bool'));
      line.appendChild(el('span', 'ca-arrow', 'turns on'));
      line.appendChild(el('span', 'ca-pc mono', ':' + s.pc));
      line.appendChild(el('span', 'cs-spacer'));
      const n = map && map.states[s.pc] ? map.states[s.pc].count : 0;
      line.appendChild(el('span', 'ca-count', n ? n + ' recorded' : 'nothing recorded'));
      const rec = el('button', 'pg-btn ca-rec', 'Record it');
      rec.title = 'Back to Design, recording ' + s.label;
      rec.addEventListener('click', () => { S.compView = 'design'; compSetRec(s.pc); });
      line.appendChild(rec);
      const del = el('button', 'pg-btn ca-del', 'Remove');
      del.title = 'Remove ' + s.prop + ', :' + s.pc + ' and what it recorded';
      del.addEventListener('click', () => {
        if (!del.classList.contains('confirm')) { del.classList.add('confirm'); del.textContent = 'Remove ' + s.prop + '? Click again'; return; }
        if (S.compRec === s.pc) S.compRec = null;
        bridge.send({ type: 'compRemoveState', pc: s.pc });
      });
      del.addEventListener('blur', () => { del.classList.remove('confirm'); del.textContent = 'Remove'; });
      line.appendChild(del);
      card.appendChild(line);
      card.appendChild(el('div', 'ca-why', 'In ' + S.comp.name + '.axaml.cs: OnPropertyChanged turns :' + s.pc + ' on while ' + s.prop + ' is true.'));
      host.appendChild(card);
    }
    if (S.comp.hasCode) {
      const box = el('div', 'ca-add');
      const inp = compStateForm(box, null);
      host.appendChild(box);
      if (kept && kept.value) { inp.value = kept.value; inp.dispatchEvent(new Event('input')); }
      if (kept && kept.focus) inp.focus();
    }
    host.appendChild(el('div', 'ca-h', 'Built in'));
    for (const [pc, label, why] of COMP_BUILT_IN) {
      const row = el('div', 'ca-built');
      row.appendChild(el('span', 'ca-built-name', label));
      row.appendChild(el('span', 'ca-pc mono', ':' + pc));
      row.appendChild(el('span', 'ca-why', 'Avalonia turns it on while ' + why + '. Nothing to bind.'));
      host.appendChild(row);
    }
    host.appendChild(el('div', 'ca-h', 'Use it'));
    const prefix = 'c';
    const attrs = own.map((s) => ' ' + s.prop + '="{Binding ' + s.prop + '}"').join('');
    const code = el('pre', 'ca-code mono');
    code.textContent = '<!-- on the page: xmlns:' + prefix + '="using:' + S.comp.ns + '" -->\n<' + prefix + ':' + S.comp.name + attrs + ' />';
    host.appendChild(code);
  }
  /**
   * While recording, property changes go into the state (one compRecord message). In Normal, a property a state
   * also sets is written to the look the states start from, so it does not beat them as a value on the element would.
   */
  function routeCompOps(ops) {
    const map = compRuleMap();
    if (!map || !S.tree) return ops;
    const rest = [];
    const items = [];
    let structural = false;
    let blocked = '';
    for (const op of ops) {
      if (op.type !== 'setProps') { rest.push(op); structural = true; continue; }
      for (const p of op.paths) {
        const node = findByPath(S.tree, p);
        if (!node) continue;
        const nm = compNameOf(node);
        const plain = {};
        for (const [k, v] of Object.entries(op.changes)) {
          const can = isStylable(k) && !COMP_NO_STATE.has(k) && !styleCannotSet(k, node.local);
          const touched = !S.compRec && can && nm !== null && compTouched(map, nm, node, k);
          if (can && (S.compRec || touched)) items.push({ path: p, property: k, value: v === null || v === undefined ? '' : String(v) });
          else { if (S.compRec && !can) blocked = k; plain[k] = v; }
        }
        if (Object.keys(plain).length) rest.push({ type: 'setProps', paths: [p], changes: plain });
      }
    }
    if (items.length) bridge.send({ type: 'compRecord', pc: S.compRec || '', items });
    if (blocked) toast(blocked + ' is the same in every state, so it changed for all of them.');
    else if (S.compRec && structural && !S.compMoveWarned) {
      S.compMoveWarned = true;
      toast('Adding, moving and removing controls changes every state. To show a control only while ' + compStateLabel(S.compRec).toLowerCase() + ', hide it in Normal and set IsVisible here.');
    }
    return rest;
  }
  function compTouched(map, nm, node, k) {
    if (map.base[nm] && k in map.base[nm]) return true;
    return Object.keys(map.states).some((pc) => { const v = compStateVals(map, pc, node); return !!v && k in v; });
  }
  /** The note above the properties: what is being recorded and its purple rows, or the states that change the control. */
  function markCompProps(nodes) {
    const host = $('#props-body');
    if (!host || !host.parentNode) return;
    let bar = $('#rec-badge');
    if (!bar) {
      bar = el('div', '');
      bar.id = 'rec-badge';
      host.parentNode.insertBefore(bar, host);
    }
    bar.textContent = '';
    const on = !!S.comp && !S.template && S.tab === 'props' && nodes.length > 0;
    const own = new Set();
    if (on && S.compRec) for (const n of nodes) for (const k of Object.keys(n.recOwn || {})) own.add(k);
    host.querySelectorAll('.pg-row[data-prop]').forEach((row) => {
      row.classList.toggle('rec-own', own.has(row.dataset.prop));
      if (own.has(row.dataset.prop)) row.title = row.dataset.prop + ': only while ' + compStateLabel(S.compRec).toLowerCase();
    });
    bar.hidden = !on;
    bar.className = '';
    if (!on) return;
    const n0 = nodes[0];
    const who = n0 === S.tree ? S.comp.name : n0.local + (compNameOf(n0) ? ' #' + compNameOf(n0) : '');
    if (S.compRec) {
      const label = compStateLabel(S.compRec);
      bar.className = 'rec-on';
      const t = el('div', 'rb-title');
      t.appendChild(el('span', 'rb-dot'));
      t.appendChild(document.createTextNode('Recording ' + label));
      bar.appendChild(t);
      bar.appendChild(el('div', 'rb-text', who + ': what you change here applies only while ' + label.toLowerCase() + '.' + (own.size ? ' Marked rows are recorded.' : '')));
      if (own.size && nodes.length === 1) {
        const row = el('div', 'rb-chips');
        for (const k of own) {
          const c = el('button', 'rb-chip', k + ' ' + n0.recOwn[k]);
          c.title = 'Take ' + k + ' out of ' + label;
          c.appendChild(el('span', 'rb-x', '×'));
          c.addEventListener('click', () => bridge.send({ type: 'compRecord', pc: S.compRec, items: [{ path: n0.path, property: k, value: '' }] }));
          row.appendChild(c);
        }
        bar.appendChild(row);
      }
      return;
    }
    const ins = nodes.length === 1 ? n0.recIn || [] : [];
    if (!ins.length) { bar.hidden = true; return; }
    bar.appendChild(el('div', 'rb-text', who + ' also changes while:'));
    const row = el('div', 'rb-chips');
    for (const pc of ins) {
      const c = el('button', 'rb-chip', compStateLabel(pc));
      c.title = 'Record ' + compStateLabel(pc);
      c.addEventListener('click', () => compSetRec(pc));
      row.appendChild(c);
    }
    bar.appendChild(row);
  }
  /** The class of the component a part has (TextBox.input), or null. */
  function compClassOf(n) {
    const map = compRuleMap();
    if (!map || n === S.tree) return null;
    const classes = ((n.compFrom || n.attrs).Classes || '').split(/\s+/).filter(Boolean);
    const hit = map.classes.find((c) => c.type === n.local && classes.includes(c.cls));
    return hit ? hit.cls : null;
  }
  /** The first items of the right-click menu in a component: design the part with a class of its own. */
  function compMenuItems(n) {
    if (!S.comp || S.template || !n || n === S.tree) return [];
    const own = compClassOf(n);
    if (own) return [{ label: 'Edit ' + n.local + '.' + own, hint: 'only inside ' + S.comp.name, run: () => openClassDialog({ type: n.local, cls: own, path: n.path, compSource: S.comp.source }) }, '-'];
    if (!typeInfo(n.local)) return [];
    return [{ label: 'Design this ' + n.local, hint: 'class only inside ' + S.comp.name, run: () => bridge.send({ type: 'compClass', path: n.path }) }, '-'];
  }
  /** Where the class editor sits in a component: under the component bar, so the component stays on screen. */
  function placeCompStudio(wrap) {
    if (!wrap || !wrap.classList.contains('in-comp')) return;
    let top = 0;
    for (const id of ['compbar', 'comp-rec']) { const e = document.getElementById(id); if (e && !e.hidden) top = Math.max(top, e.getBoundingClientRect().bottom); }
    wrap.style.top = top + 'px';
  }
  /** The setters of a rule as attributes, for the class editor's preview of a recorded state. */
  function ruleAttrs(rule) {
    const out = {};
    for (const s of (rule && rule.setters) || []) if (s.property && !s.element) out[s.property] = s.value;
    return out;
  }

  // ------------------------------------------------------------------ boot
  function buildShell() {
    document.body.innerHTML = `
      <div id="app">
        <header id="topbar">
          <h1 id="top-title"></h1>
          <div id="pagebar" class="hidden"><div id="pagetabs"></div><button id="page-add" title="Add a page" aria-label="Add a page">+</button></div>
          <span class="top-grow"></span>
          <span id="errbanner"></span>
          <button id="btn-theme" class="top-btn" title="Show the canvas in its light or dark theme">Theme: Light</button>
        </header>
        <div id="compbar" role="toolbar" aria-label="Component" hidden></div>
        <div id="comp-rec" role="status" hidden></div>
        <div id="main">
          <nav id="rail" aria-label="Sidebar"><button class="rail-btn" data-side="toolbox" aria-pressed="true" title="Toolbox" aria-label="Toolbox"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg></button><button class="rail-btn" data-side="code" aria-pressed="false" title="Code-behind" aria-label="Code-behind"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16"/></svg></button><button class="rail-btn" data-side="resources" aria-pressed="false" title="Resources" aria-label="Resources"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 13l9 5 9-5"/></svg></button><button class="rail-btn" data-side="data" aria-pressed="false" title="Data of the item and the page" aria-label="Data" hidden><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><ellipse cx="12" cy="5.5" rx="8" ry="3"/><path d="M4 5.5v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6M4 11.5v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/></svg></button><button class="rail-btn" data-side="tree" aria-pressed="false" title="Controls tree" aria-label="Controls tree"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="5" rx="1"/><rect x="12" y="10" width="9" height="5" rx="1"/><rect x="12" y="17" width="9" height="5" rx="1"/><path d="M6.5 8v11.5H12M6.5 12.5H12"/></svg></button></nav>
          <div id="toolbox" class="panel">
            <div class="panel-head"><button class="collapse" id="tb-collapse" title="Collapse">&#10094;</button><span>Toolbox</span></div>
            <label class="tb-findwrap"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input id="tb-search" type="search" placeholder="Find a control" aria-label="Find a control"><kbd title="Press / to find a control">/</kbd></label>
            <div id="toolbox-list"></div>
          </div>
          <div id="side-data" class="panel" hidden>
            <div class="panel-head"><span>Data</span></div>
            <div id="fields-box" style="display:none">
              <div class="tb-head fields-head"><span id="fields-title">Fields</span><button id="fields-all" class="pg-btn" title="Add every field of the item with the right control and binding">Add all</button></div>
              <div class="fields-hint">Drag a field onto the item, or double-click it. The right control and binding are chosen for you.</div>
              <div id="fields-list"></div>
            </div>
          </div>
          <div id="side-code" class="panel" hidden>
            <div class="panel-head"><span>Code-behind</span></div>
            <input id="code-search" class="search side-search" type="search" placeholder="Filter members and handlers" aria-label="Filter code-behind">
            <div id="code-list" class="side-body"></div>
          </div>
          <div id="side-res" class="panel" hidden>
            <div class="panel-head"><span>Resources</span></div>
            <input id="res-search" class="search side-search" type="search" placeholder="Filter resources" aria-label="Filter resources">
            <div id="res-list" class="side-body"></div>
            <div class="side-foot">Resources come from the dictionaries in this project. Pick one from the resource dropdown in Properties.</div>
          </div>
          <div id="side-tree" class="panel" hidden>
            <div class="panel-head"><span>Controls</span></div>
            <div class="tree-hint">Right-click a control to add another inside, before or after it.</div>
            <div id="tree-list" class="side-body" role="tree" aria-label="Controls of this file"></div>
          </div>
          <div id="split-l" class="splitter-v"></div>
          <div id="canvas-col">
            <div id="sizebar" role="toolbar" aria-label="Preview size">
              <span class="sb-label">Preview</span>
              <button class="sb-btn" data-size="file" title="The size the file sets (Width and Height, or d:DesignWidth and d:DesignHeight)">File</button>
              <button class="sb-btn" data-size="phone" title="Preview at 390 x 844. The file is not changed.">Phone <span class="sb-dim">390</span></button>
              <button class="sb-btn" data-size="tablet" title="Preview at 768 x 1024. The file is not changed.">Tablet <span class="sb-dim">768</span></button>
              <button class="sb-btn" data-size="desktop" title="Preview at 1280 x 800. The file is not changed.">Desktop <span class="sb-dim">1280</span></button>
              <label class="sb-custom" title="Preview at this width. The file is not changed.">Width <input id="size-w" type="number" min="100" max="4000" step="1" aria-label="Preview width in pixels"> px</label>
              <span id="size-readout" aria-live="polite"></span>
              <button id="size-edit" class="sb-btn sb-edit" aria-pressed="false" hidden></button>
              <span class="sb-grow"></span>
              <div id="view-menu">
                <button id="btn-view" class="sb-btn sb-icon" aria-haspopup="true" aria-label="Canvas options" title="Canvas options"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg></button>
                <div id="view-pop" hidden>
                  <label class="chk-inline"><input type="checkbox" id="chk-snap" checked> Snap to grid</label>
                  <label class="chk-inline" title="Shade the margin and padding of the selected control"><input type="checkbox" id="chk-spacing" checked> Margin and padding</label>
                  <label class="chk-inline" title="Show the dashed row and column lines inside Grids"><input type="checkbox" id="chk-gridlines" checked> Grid lines</label>
                  <label class="chk-inline tpl-only" title="Width of the item preview">Item width <input id="tpl-width" type="number" min="60" max="2000" value="360" style="width:64px"></label>
                  <label class="chk-inline tpl-only" title="Bind new controls to the next unused field of the item"><input type="checkbox" id="chk-autobind" checked> Auto-bind</label>
                </div>
              </div>
            </div>
            <div id="canvas-wrap"><div id="zoomer"><div id="surface-inner"></div></div></div>
            <div id="comp-api" hidden></div>
          </div>
          <div id="split-r" class="splitter-v"></div>
          <div id="props" class="panel">
            <div class="panel-head"><button class="collapse" id="pr-collapse" title="Collapse">&#10095;</button><span id="props-title">Properties</span><button id="props-add" class="pg-btn props-add" title="Add to this file: properties, events, controls">+</button></div>
            <select id="outline" title="Pick any control in the document"></select>
            <div class="ptabs"><button class="ptab active" data-tab="props">Properties</button><button class="ptab" data-tab="events">Events</button><button class="ptab" data-tab="bindings">Binding</button><button id="pg-sort" title="Categorized / A-Z">A-Z</button></div>
            <div class="pg-searchwrap"><input id="pg-search" type="search" placeholder="Search properties" spellcheck="false" /></div>
            <div id="props-body"></div>
            <div id="props-desc"></div>
          </div>
        </div>
        <div id="statusbar"><span id="status-sel"></span><span class="grow"></span><label>Zoom <select id="zoomsel"></select></label><span id="zoomlabel" title="Click to reset zoom">100%</span></div>
        <div id="toast"></div>
        <div id="ctxmenu"></div>
        <input id="textedit" type="text">
        <datalist id="named-colors"></datalist>
        <datalist id="font-families"></datalist>
        <datalist id="font-sizes"></datalist>
      </div>`;
    canvasWrap = $('#canvas-wrap');
    surfaceInner = $('#surface-inner');
    overlay = el('div', 'overlay');
    surfaceInner.appendChild(overlay);

    const zs = $('#zoomsel');
    [25, 50, 75, 100, 125, 150, 200, 300].forEach((z) => { const o = el('option', '', z + '%'); o.value = String(z); zs.appendChild(o); });
    const fitOpt = el('option', '', 'Fit (Ctrl+0)');
    fitOpt.value = 'fit';
    zs.appendChild(fitOpt);
    zs.addEventListener('change', () => { if (zs.value === 'fit') { fitZoom(); applyZoom(); } else zoomTo(Number(zs.value) / 100); });
    $('#zoomlabel').title = 'Click for 100% (Ctrl+1)';
    $('#zoomlabel').addEventListener('click', () => zoomTo(1));
    document.querySelectorAll('#sizebar .sb-btn[data-size]').forEach((b) => b.addEventListener('click', () => setPreview(b.dataset.size === 'file' ? null : { kind: b.dataset.size })));
    $('#size-edit').addEventListener('click', () => setSizeEdit(!sizeEditing()));
    $('#size-w').addEventListener('change', (e) => {
      const v = parseInt(e.target.value, 10);
      if (!Number.isFinite(v)) { updateSizeBar(); return; }
      setPreview({ kind: 'custom', w: Math.max(PREVIEW_MIN, Math.min(PREVIEW_MAX, v)) });
    });
    $('#size-w').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.dispatchEvent(new Event('change')); });
    document.querySelectorAll('#rail .rail-btn').forEach((b) => b.addEventListener('click', () => setSide(b.dataset.side)));
    $('#btn-view').addEventListener('click', (e) => { e.stopPropagation(); $('#view-pop').hidden = !$('#view-pop').hidden; });
    $('#view-pop').addEventListener('click', (e) => e.stopPropagation());
    document.addEventListener('click', () => { $('#view-pop').hidden = true; });
    $('#btn-theme').addEventListener('click', () => { S.theme = S.theme === 'light' ? 'dark' : 'light'; persist(); applyTheme(); if (S.tree && surfaceInner) renderSurface(); buildResourcesPanel(); });
    $('#chk-snap').addEventListener('change', (e) => { S.gridSize = e.target.checked ? S.gridSizeCfg || 8 : 1; });
    $('#fields-all').addEventListener('click', addAllFields);
    $('#page-add').addEventListener('click', (e) => { e.stopPropagation(); showPageMenu(); });
    document.querySelectorAll('.rail-btn').forEach((b) => { if (!b.querySelector('.rail-label')) { const s = document.createElement('span'); s.className = 'rail-label'; s.textContent = b.getAttribute('aria-label') || ''; b.appendChild(s); } });
    $('#props-add').addEventListener('click', (e) => { e.stopPropagation(); showAddMenu(); });
    $('#tpl-width').addEventListener('change', (e) => { S.tplWidth = Math.max(60, Math.min(2000, parseInt(e.target.value, 10) || 360)); renderSurface(); });
    $('#chk-spacing').checked = S.showSpacing;
    $('#chk-spacing').addEventListener('change', (e) => { S.showSpacing = e.target.checked; persist(); updateOverlay(); });
    $('#chk-gridlines').checked = S.gridLines;
    $('#chk-gridlines').addEventListener('change', (e) => { S.gridLines = e.target.checked; persist(); applyGridLines(); });
    applyGridLines();
    $('#tb-search').addEventListener('input', (e) => { S.toolboxFilter = e.target.value; buildToolbox(); });
    // / finds a control, as in the mockup, unless the key is typed into a field
    document.addEventListener('keydown', (e) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      const s = $('#tb-search');
      if (!s || !s.offsetParent && !document.body.contains(s)) return;
      e.preventDefault();
      setSide('toolbox');
      s.focus();
      s.select();
    });
    $('#pg-sort').addEventListener('click', () => { S.propsAlpha = !S.propsAlpha; persist(); S.propsSig = ''; refreshProps(); });
    $('#outline').addEventListener('change', (e) => setSelection([e.target.value]));
    // right-click on the picker, or below the rows of the tree, acts on the selected control (else the root)
    $('#outline').addEventListener('contextmenu', (ev) => openControlMenuFor($('#outline').value, ev));
    $('#tree-list').addEventListener('contextmenu', (ev) => { if (!(ev.target.closest && ev.target.closest('.tr-row'))) openControlMenuFor(S.selection[S.selection.length - 1], ev); });
    document.querySelectorAll('.ptab').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));
    const pgSearch = $('#pg-search');
    pgSearch.addEventListener('input', () => { S.propFilter = pgSearch.value; applyPropFilter(); });
    pgSearch.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { pgSearch.value = ''; S.propFilter = ''; applyPropFilter(); e.stopPropagation(); }
    });
    $('#tb-collapse').addEventListener('click', () => toggleCollapse('toolbox'));
    $('#pr-collapse').addEventListener('click', () => toggleCollapse('props'));
    [['#toolbox', 'toolbox'], ['#props', 'props']].forEach(([sel, key]) => { $(sel).addEventListener('click', (e) => { if (S.collapsed[key] && !e.target.closest('.collapse')) toggleCollapse(key); }); });
    // every left panel (Toolbox, Code, Data, Resources, Controls) shares one width, so switching keeps it
    makeResizer($('#split-l'), {
      panels: () => ['#toolbox', '#side-code', '#side-data', '#side-res', '#side-tree'].map((q) => $(q)), dir: 1, key: 'l', min: 180, max: 720, label: 'the side panel',
      expand: () => { if (S.collapsed.toolbox && !$('#toolbox').hidden) toggleCollapse('toolbox'); }, onResize: () => updateOverlay(),
    });
    makeResizer($('#split-r'), {
      panels: () => [$('#props')], dir: -1, key: 'r', min: 220, max: 800, label: 'Properties',
      expand: () => { if (S.collapsed.props) toggleCollapse('props'); }, onResize: () => updateOverlay(),
    });

    surfaceInner.addEventListener('mousedown', onSurfaceMouseDown);
    surfaceInner.addEventListener('dblclick', (ev) => {
      if (ev.target.closest && ev.target.closest('.titlebar, .win-tag, .tpl-head')) { resetFramePos(); return; }
      const c = nearestCtl(ev.target);
      if (!c) return;
      const n = findByPath(S.tree, c.dataset.path);
      if (n) wireDefaultEvent(n);
    });
    surfaceInner.addEventListener('contextmenu', onContextMenu);
    canvasWrap.addEventListener('dragover', onDragOver);
    canvasWrap.addEventListener('dragleave', (ev) => { if (!canvasWrap.contains(ev.relatedTarget)) clearMarkers(); });
    canvasWrap.addEventListener('drop', onDrop);
    canvasWrap.addEventListener('mousedown', (ev) => { if (ev.target === canvasWrap || ev.target.id === 'zoomer') setSelection([]); });
    // The middle button, or Space and the left button, drags the canvas. Capture phase so controls underneath never start a select or drag.
    let pan = null;
    canvasWrap.addEventListener('mousedown', (ev) => {
      if (ev.button !== 1 && !(ev.button === 0 && S.spaceDown)) return;
      ev.preventDefault();
      ev.stopPropagation();
      pan = { button: ev.button, x: ev.clientX, y: ev.clientY };
      // the canvas keeps at least its present size while panning, so moving the preview never makes it jump
      const zoomer = $('#zoomer');
      S.panRoom = { w: Math.max(S.panRoom.w, zoomer.offsetWidth), h: Math.max(S.panRoom.h, zoomer.offsetHeight) };
      canvasWrap.classList.add('panning');
      setHover(null);
    }, true);
    canvasWrap.addEventListener('auxclick', (ev) => { if (ev.button === 1) ev.preventDefault(); });
    window.addEventListener('mousemove', (ev) => {
      if (!pan) return;
      const dx = ev.clientX - pan.x, dy = ev.clientY - pan.y;
      pan.x = ev.clientX;
      pan.y = ev.clientY;
      panAxis(dx, 'x');
      panAxis(dy, 'y');
      applyZoom();
      updateOverlay();
    });
    window.addEventListener('mouseup', (ev) => {
      if (!pan || ev.button !== pan.button) return;
      pan = null;
      canvasWrap.classList.remove('panning');
      persist();
    });
    // what is under the pointer is outlined and named before it is clicked
    surfaceInner.addEventListener('mousemove', (ev) => {
      if (S.drag || pan || S.spaceDown || ev.buttons) { setHover(null); return; }
      const c = nearestCtl(ev.target);
      setHover(c ? c.dataset.path : null);
    });
    surfaceInner.addEventListener('mouseleave', () => setHover(null));
    window.addEventListener('keyup', (ev) => { if (ev.code === 'Space' || ev.key === ' ') setSpace(false); });
    window.addEventListener('blur', () => setSpace(false));
    canvasWrap.addEventListener('wheel', (ev) => {
      if (ev.ctrlKey || ev.metaKey) {
        ev.preventDefault();
        zoomTo(stepZoom(ev.deltaY < 0 ? 1 : -1), ev.clientX, ev.clientY);
      } else if (ev.shiftKey) {
        ev.preventDefault();
        canvasWrap.scrollLeft += ev.deltaY;
      }
    }, { passive: false });
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('click', (ev) => { if (!ev.target.closest || !ev.target.closest('#ctxmenu')) hideContextMenu(); });
    window.addEventListener('blur', hideContextMenu);
    applyTheme();
    applyCollapse();
  }

  function applyGridLines() {
    document.body.classList.toggle('hide-grid-lines', !S.gridLines);
  }
  function applyTheme() {
    document.body.classList.toggle('canvas-dark', S.theme === 'dark');
    const tb = $('#btn-theme');
    if (tb) tb.textContent = 'Theme: ' + (S.theme === 'dark' ? 'Dark' : 'Light');
  }
  function toggleCollapse(which) {
    S.collapsed[which] = !S.collapsed[which];
    persist();
    applyCollapse();
    setTimeout(() => { applyZoom(); updateOverlay(); }, 0);
  }
  function applyCollapse() {
    $('#toolbox').classList.toggle('collapsed', !!S.collapsed.toolbox);
    $('#props').classList.toggle('collapsed', !!S.collapsed.props);
    $('#tb-collapse').innerHTML = S.collapsed.toolbox ? '&#10095;' : '&#10094;';
    $('#pr-collapse').innerHTML = S.collapsed.props ? '&#10094;' : '&#10095;';
  }
  /**
   * Makes a handle resize sidebars. panels() gives the elements that take the width (every left panel shares one),
   * dir is 1 when the panel is left of the handle and -1 when right of it. The width is kept in S.sideW[key]; a
   * double-click gives the panel its default width back; arrow keys move it by 16 (64 with Shift).
   */
  function makeResizer(handle, opt) {
    const { panels, dir, key, min, label } = opt;
    const maxW = () => Math.max(min + 40, Math.min(opt.max, Math.round(window.innerWidth * (opt.share || 0.45))));
    handle.classList.add('resizer');
    handle.setAttribute('role', 'separator');
    handle.setAttribute('aria-orientation', 'vertical');
    handle.setAttribute('aria-label', 'Resize ' + label);
    handle.title = 'Drag to resize ' + label + '. Double-click for the default width.';
    handle.tabIndex = 0;
    const visible = () => panels().filter((x) => x && !x.hidden);
    const apply = (w) => {
      const v = Math.round(Math.max(min, Math.min(maxW(), w)));
      S.sideW[key] = v;
      for (const x of panels()) if (x) x.style.width = v + 'px';
      handle.setAttribute('aria-valuenow', String(v));
      if (opt.onResize) opt.onResize();
      return v;
    };
    handle.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) return;
      const panel = visible()[0];
      if (!panel) return;
      if (opt.expand) opt.expand();
      const startX = ev.clientX;
      const startW = panel.getBoundingClientRect().width;
      handle.setPointerCapture && handle.setPointerCapture(ev.pointerId);
      document.body.classList.add('is-resizing');
      handle.classList.add('dragging');
      const move = (e) => apply(startW + (e.clientX - startX) * dir);
      const up = () => {
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', up);
        handle.removeEventListener('pointercancel', up);
        document.body.classList.remove('is-resizing');
        handle.classList.remove('dragging');
        persist();
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', up);
      handle.addEventListener('pointercancel', up);
      ev.preventDefault();
    });
    handle.addEventListener('dblclick', () => {
      delete S.sideW[key];
      for (const x of panels()) if (x) x.style.width = '';
      handle.removeAttribute('aria-valuenow');
      persist();
      if (opt.onResize) opt.onResize();
    });
    handle.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const panel = visible()[0];
      if (!panel) return;
      if (opt.expand) opt.expand();
      const step = (e.shiftKey ? 64 : 16) * (e.key === 'ArrowRight' ? 1 : -1) * dir;
      apply(panel.getBoundingClientRect().width + step);
      persist();
      e.preventDefault();
    });
    // the width kept from last time
    if (Number.isFinite(S.sideW[key])) { for (const x of panels()) if (x) x.style.width = S.sideW[key] + 'px'; handle.setAttribute('aria-valuenow', String(S.sideW[key])); }
  }

  function setSide(name) {
    S.side = name;
    document.querySelectorAll('#rail .rail-btn').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.side === name)));
    $('#toolbox').hidden = name !== 'toolbox';
    $('#side-code').hidden = name !== 'code';
    $('#side-data').hidden = name !== 'data';
    $('#side-res').hidden = name !== 'resources';
    $('#side-tree').hidden = name !== 'tree';
    if (name === 'tree') refreshTree();
  }
  function walkTree(node, fn) {
    if (!node) return;
    fn(node);
    (node.children || []).forEach((c) => walkTree(c, fn));
  }
  // collapsible group inside the Code and Resources panels
  function sideGroup(host, title) {
    const g = el('div', 'side-group');
    const head = el('div', 'side-sub', title);
    head.addEventListener('click', () => g.classList.toggle('closed'));
    g.appendChild(head);
    host.appendChild(g);
    return g;
  }
  // one row: a card with a name over a detail line, plus optional trailing controls
  /** A side row that does something when clicked: the hand cursor, and Tab, Enter and Space as for a button. */
  function clickableRow(row) {
    row.classList.add('clickable');
    row.tabIndex = 0;
    row.setAttribute('role', 'button');
    row.addEventListener('keydown', (e) => {
      if (e.target !== row || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      row.click();
    });
  }
  function sideRow(main, detail, lead) {
    const row = el('div', 'side-row');
    if (lead) row.appendChild(lead);
    const col = el('div', 'side-col');
    col.appendChild(el('span', 'side-name', main));
    if (detail) col.appendChild(el('span', 'side-type', detail));
    row.appendChild(col);
    return row;
  }
  /** A bindable member; the view's own members can be renamed, which edits the code-behind and the bindings. */
  function memberRow(m, own) {
    const row = sideRow(m.name, m.type, el('span', 'kind-tag bind', 'bind'));
    if (!own) return row;
    const rename = el('button', 'side-rename', 'Rename');
    rename.title = 'Rename ' + m.name + ' in the code-behind and in its bindings';
    const form = el('div', 'side-renamer');
    form.hidden = true;
    const input = el('input', 'pg-input');
    input.type = 'text';
    input.value = m.name;
    const go = el('button', 'side-action', 'Rename');
    const submit = () => {
      const to = input.value.trim();
      if (csNameProblem(to) || to === m.name) { form.hidden = true; return; }
      bridge.send({ type: 'renameMember', from: m.name, to });
      form.hidden = true;
    };
    go.addEventListener('click', submit);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); if (e.key === 'Escape') form.hidden = true; });
    rename.addEventListener('click', () => { form.hidden = !form.hidden; if (!form.hidden) { input.focus(); input.select(); } });
    form.appendChild(input);
    form.appendChild(go);
    row.classList.add('has-form');
    row.appendChild(rename);
    row.appendChild(form);
    return row;
  }

  /** An unused member, with a Remove button. The removal is an unsaved edit, so Undo brings it back. */
  function unusedRow(name) {
    const row = sideRow(name, 'not used in the code or the bindings', el('span', 'kind-tag unused', 'unused'));
    const remove = el('button', 'side-remove', 'Remove');
    remove.title = 'Remove ' + name + ' and its backing field from the code-behind';
    remove.addEventListener('click', () => bridge.send({ type: 'removeMember', name }));
    row.appendChild(remove);
    return row;
  }

  function buildCodePanel() {
    const host = $('#code-list');
    host.textContent = '';
    // one blue Create button; its menu holds everything that can be created from the code side
    const canProp = !!(S.bindables && (S.bindables.source === 'code-behind' || S.bindables.ownClass));
    const actions = el('div', 'side-actions');
    const create = el('button', 'side-action create', 'Create');
    create.title = 'Create a property or an event handler';
    create.addEventListener('click', (e) => {
      e.stopPropagation(); // keep the window click handler from closing the menu it opens
      const r = create.getBoundingClientRect();
      showContextMenu(r.left, r.bottom + 2, [
        { label: 'New property', disabled: !canProp, hint: canProp ? '' : 'needs a data class you can edit here', run: () => openNewProperty() },
        { label: 'New command', disabled: !canProp, hint: canProp ? '' : 'needs a data class you can edit here', run: () => openNewCommand() },
        { label: 'Create class', hint: 'a data class such as NavItem, in a folder', run: () => openModelClassDialog() },
        { label: 'New control class', hint: 'a .cs file with events', run: () => openControlClass() },
        { label: 'New styled property', disabled: !canProp, hint: canProp ? '' : 'needs a data class you can edit here', run: () => openAvaloniaProperty('styled') },
        { label: 'Expose a control property', disabled: !canProp, hint: canProp ? 'a value of a control inside, as a property of this view' : 'needs a data class you can edit here', run: () => openExposeProperty() },
        { label: 'New attached property', disabled: !canProp, hint: canProp ? '' : 'needs a data class you can edit here', run: () => openAvaloniaProperty('attached') },
        { label: 'New event handler', hint: 'select a control first', run: () => {
          if (!primary()) { toast('Select a control first, then add its event handler.'); return; }
          setTab('events');
        } },
      ]);
    });
    actions.appendChild(create);
    host.appendChild(actions);
    if (canProp) host.appendChild(commandCreator());
    if (canProp) host.appendChild(avaloniaPropertyCreator('styled'));
    if (canProp) host.appendChild(avaloniaPropertyCreator('attached'));
    if (canProp) host.appendChild(exposeCreator());
    if (canProp) {
      const form = propertyCreator();
      form.classList.add('code-newprop');
      form.querySelector('.pg-btn').hidden = true;
      host.appendChild(form);
      form.querySelector('.bd-newprop-form').style.display = 'none';
    }
    const members = (S.bindables && S.bindables.members) || [];
    const gm = sideGroup(host, 'Bindable members');
    if (!members.length) gm.appendChild(el('div', 'side-empty', 'No public members found on the data class.'));
    const own = !!(S.bindables && S.bindables.ownClass);
    for (const m of members) gm.appendChild(memberRow(m, own));
    // every class of the project, in its folder: click one to open its file
    const classes = S.projectClasses || [];
    const gc = sideGroup(host, 'Classes in this project');
    if (!classes.length) gc.appendChild(el('div', 'side-empty', 'No classes found yet. Use Create, Create class.'));
    for (const c of classes) {
      const row = sideRow(c.name, (c.folder ? c.folder + '/' : '') + ' \u00b7 ' + (c.ns || 'no namespace') + ' \u00b7 ' + c.props + (c.props === 1 ? ' property' : ' properties'), el('span', 'kind-tag bind', 'class'));
      row.title = 'Open ' + c.file;
      row.addEventListener('click', () => bridge.send({ type: 'openClassFile', file: c.file }));
      clickableRow(row);
      gc.appendChild(row);
    }
    const unused = (S.bindables && S.bindables.unused) || [];
    if (unused.length) {
      const gu = sideGroup(host, 'Unused members');
      for (const name of unused) gu.appendChild(unusedRow(name));
    }
    const handlers = [];
    if (S.tree) {
      walkTree(S.tree, (n) => {
        if (n === S.tree || !n.path) return;
        for (const e of eventsForNode(n)) {
          const h = n.attrs[e.name];
          if (h) handlers.push({ handler: h, where: (n.attrs.Name || n.attrs['x:Name'] || n.local) + '.' + e.name, path: n.path });
        }
      });
    }
    const ge = sideGroup(host, 'Event handlers');
    if (!handlers.length) ge.appendChild(el('div', 'side-empty', 'No event handlers are wired in this file.'));
    for (const h of handlers) {
      const row = sideRow(h.handler, h.where, el('span', 'kind-tag event', 'event'));
      const go = el('button', 'side-go', 'Go to');
      go.addEventListener('click', () => setSelection([h.path]));
      row.appendChild(go);
      ge.appendChild(row);
    }
    applySideFilter('code');
  }
  /** The colour of a themed brush or colour in the light and in the dark theme, or null when it has one colour. */
  function themeTones(r) {
    if (!r || !r.themes || !(r.kind === 'brush' || r.kind === 'color')) return null;
    const saved = S.theme;
    const at = (theme) => { S.theme = theme; const tv = themedRes(r); return tv.gradient ? gradientCss(tv.gradient) : colorToCss(tv.value); };
    let light, dark;
    try { light = at('light'); dark = at('dark'); } finally { S.theme = saved; }
    return light && dark && light !== dark ? { light, dark } : null;
  }
  function buildResourcesPanel() {
    const host = $('#res-list');
    host.textContent = '';
    const items = S.resources || [];
    if (!items.length) { host.appendChild(el('div', 'side-empty', 'No resources found in this project.')); return; }
    const groups = new Map();
    for (const r of items) {
      const g = r.source || 'Other';
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(r);
    }
    for (const [g, list] of groups) {
      const group = sideGroup(host, g);
      // one row per style class: its state rules (Button.primary:pointerover) and template part rules fold into it
      const classRows = new Set();
      for (const r of list) {
        const fam = r.kind === 'style' ? styleFamily(r.key) : null;
        if (fam) {
          const base = (fam.type || '') + (fam.cls ? '.' + fam.cls : '');
          if (classRows.has(base)) continue;
          classRows.add(base);
          const row = sideRow(base, classSummary(fam.type, fam.cls), el('span', 'kind-tag style', fam.cls ? 'class' : 'style'));
          row.dataset.styleClass = base;
          row.title = 'Edit ' + base + ': its properties and its hover, pressed and other states';
          row.addEventListener('click', () => openClassDialog({ type: fam.type, cls: fam.cls }));
          clickableRow(row);
          // the class may span files: every file with one of its rules is cleaned
          const srcs = [...new Set(list.filter((x) => { const f = x.kind === 'style' && styleFamily(x.key); return f && f.type === fam.type && f.cls === fam.cls; }).map((x) => x.source))];
          resourceMenu(row, base, fam.cls ? 'class' : 'style', [
            { label: 'Edit ' + (fam.cls ? 'class' : 'style') + '...', run: () => openClassDialog({ type: fam.type, cls: fam.cls }) },
            ...(fam.cls ? [{ label: 'Rename class...', run: () => bridge.send({ type: 'renameClass', control: fam.type || '', cls: fam.cls }) }] : []),
            '-',
            { label: 'Delete ' + (fam.cls ? 'class' : 'style'), danger: true, run: () => bridge.send({ type: 'deleteResource', what: 'class', key: base, source: srcs[0] || r.source }) },
          ]);
          group.appendChild(row);
          continue;
        }
        const sw = el('span', 'swatch');
        // the colour the app shows: #AARRGGBB read the Avalonia way, and a resource that points at another followed
        const tv = themedRes(r);
        const css = r.kind === 'brush' || r.kind === 'color' ? (tv.gradient ? gradientCss(tv.gradient) : colorToCss(tv.value)) : null;
        const tones = css ? themeTones(r) : null;
        if (tones) { sw.style.background = 'linear-gradient(135deg, ' + tones.light + ' 50%, ' + tones.dark + ' 50%)'; sw.classList.add('swatch-split'); sw.title = 'Light and dark tones'; }
        else if (css) sw.style.background = css;
        else if (r.kind === 'corner' || r.kind === 'thickness' || r.kind === 'number') { sw.classList.add('swatch-text'); sw.textContent = String(resolveValue(r.value) || ''); }
        else if (r.kind === 'font') { sw.classList.add('swatch-text', 'swatch-font'); sw.textContent = 'Aa'; const fc = fontCss(r.value); if (fc) sw.style.fontFamily = fc; }
        if (r.kind === 'style') {
          const row = sideRow(r.key, String(r.value || ''), el('span', 'kind-tag style', 'style'));
          const edit = styleEditor(r);
          edit.hidden = true;
          row.addEventListener('click', () => { edit.hidden = !edit.hidden; row.setAttribute('aria-expanded', String(!edit.hidden)); });
          clickableRow(row);
          row.setAttribute('aria-expanded', 'false');
          resourceMenu(row, r.key, 'style', [
            { label: 'Delete style', danger: true, run: () => bridge.send({ type: 'deleteResource', what: 'style', key: r.key, source: r.source }) },
          ]);
          group.appendChild(row);
          group.appendChild(edit);
          continue;
        }
        const both = r.themes ? Object.keys(r.themes).map((k) => k + ' ' + (r.themes[k].value || '')).join('  ') : String(r.value || '');
        const row = sideRow(r.key, both, sw);
        row.dataset.resKey = r.key;
        const fluent = r.source === 'Fluent theme';
        const editable = !fluent && ['brush', 'color', 'corner', 'thickness', 'number', 'font'].includes(r.kind) && !(r.gradient || /^</.test(String(r.value || '')));
        let editor = null;
        const toggle = () => {
          if (!editable) return;
          if (!editor) { editor = resourceValueEditor(r); row.after(editor); }
          editor.hidden = !editor.hidden;
          row.setAttribute('aria-expanded', String(!editor.hidden));
          if (!editor.hidden) { const f = editor.querySelector('input[type="text"]'); if (f) f.focus(); }
        };
        if (editable) {
          row.title = 'Click to change ' + r.key;
          row.setAttribute('aria-expanded', 'false');
          row.addEventListener('click', toggle);
          clickableRow(row);
          if (S.resEditOpen === r.key) { S.resEditOpen = null; toggle(); }
        }
        resourceMenu(row, r.key, 'resource', [
          ...(editable ? [{ label: 'Edit value...', run: toggle }] : []),
          ...(fluent ? [] : [{ label: 'Rename key...', run: () => bridge.send({ type: 'renameResource', key: r.key, source: r.source }) }]),
          ...(editable || !fluent ? ['-'] : []),
          { label: 'Copy key', run: () => { try { navigator.clipboard.writeText(r.key); } catch { /* no clipboard */ } } },
          { label: 'Copy {DynamicResource ' + r.key + '}', run: () => { try { navigator.clipboard.writeText('{DynamicResource ' + r.key + '}'); } catch { /* no clipboard */ } } },
          '-',
          fluent
            ? { label: 'Delete (part of the Fluent theme)', disabled: true }
            : { label: 'Delete resource', danger: true, run: () => bridge.send({ type: 'deleteResource', what: 'resource', key: r.key, source: r.source }) },
        ]);
        group.appendChild(row);
      }
    }
    applySideFilter('res');
  }
  /** Resource keys of the project other than `key`: a rename to one of them is refused. */
  function takenResourceKeys(key) {
    return new Set((S.resources || []).filter((x) => x.kind !== 'style' && x.source !== 'Fluent theme' && x.key !== key).map((x) => x.key));
  }
  const RES_KEY_RE = /^[A-Za-z_][\w.]*$/;
  /** The key of a resource as an editable line: Enter renames it, and every use it reaches follows (renameResource). */
  function resourceKeyLine(r) {
    const row = el('div', 'res-edit-row res-edit-key');
    row.appendChild(el('span', 'res-edit-label', 'Key'));
    const input = el('input', 'pg-input mono');
    input.type = 'text';
    input.value = r.key;
    input.spellcheck = false;
    input.setAttribute('aria-label', r.key + ' key');
    input.title = 'Rename ' + r.key + ': its uses are renamed too';
    const err = el('div', 'cs-err');
    err.hidden = true;
    const commit = () => {
      const v = input.value.trim();
      const msg = !RES_KEY_RE.test(v) ? 'Use letters, digits and underscores, such as PrimaryBackground.' : takenResourceKeys(r.key).has(v) ? v + ' is already a resource in this project.' : '';
      err.hidden = !msg; err.textContent = msg;
      input.classList.toggle('bad', !!msg);
      if (msg || v === r.key) return;
      S.resEditOpen = v;
      bridge.send({ type: 'renameResource', key: r.key, source: r.source, to: v });
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } if (e.key === 'Escape') { input.value = r.key; err.hidden = true; input.classList.remove('bad'); input.blur(); } });
    input.addEventListener('change', commit);
    row.appendChild(input);
    row.appendChild(err);
    return row;
  }
  /**
   * The inline editor of a resource's value, under its row: one line, or a Light and a Dark line for a themed one.
   * A colour has a picker and a text box; other kinds a text box. Each value is checked before it is sent.
   */
  function resourceValueEditor(r) {
    const box = el('div', 'res-edit');
    const kind = r.kind === 'color' ? 'color' : r.kind;
    const line = (label, value, theme) => {
      const row = el('div', 'res-edit-row');
      if (label) row.appendChild(el('span', 'res-edit-label', label));
      const input = el('input', 'pg-input mono');
      input.type = 'text';
      input.value = String(value || '');
      input.spellcheck = false;
      input.setAttribute('aria-label', r.key + (theme ? ' ' + theme : '') + ' value');
      const err = el('div', 'cs-err');
      err.hidden = true;
      let pick = null;
      if (kind === 'brush' || kind === 'color') {
        pick = colorPickButton(r.key + (theme ? ' ' + theme : ''), () => input.value, (c) => { input.value = c; commit(c); }, 'res-edit-pick');
        input.addEventListener('input', () => pick.refresh());
        row.appendChild(pick);
      }
      const commit = (v) => {
        v = String(v).trim();
        if (kind === 'brush' || kind === 'color') v = normalizeColorText(v);
        const msg = kind === 'font' ? (FONT_VALUE_RE.test(v) ? '' : 'A font name has letters, digits, spaces and commas.') : valueProblemKind(kind, v, null, '');
        err.hidden = !msg; err.textContent = msg;
        input.classList.toggle('bad', !!msg);
        if (msg || !v || v === String(value || '')) return;
        value = v;
        S.resEditOpen = r.key;
        bridge.send({ type: 'setResourceValue', key: r.key, value: v, theme: theme || undefined, source: r.source });
      };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); commit(input.value); } if (e.key === 'Escape') { input.value = String(value || ''); input.blur(); } });
      input.addEventListener('change', () => commit(input.value));
      if (kind === 'font') {
        const fb = el('button', 'cs-tb cs-fontpick', 'Fonts');
        fb.type = 'button';
        fb.addEventListener('click', () => openFontMenu(fb, { current: input.value, onPick: (val) => { input.value = val; commit(val); } }));
        row.appendChild(input);
        row.appendChild(fb);
      } else row.appendChild(input);
      row.appendChild(err);
      box.appendChild(row);
    };
    box.appendChild(resourceKeyLine(r));
    if (r.themes && Object.keys(r.themes).length) for (const t of ['Light', 'Dark']) { if (r.themes[t]) line(t, r.themes[t].value, t); }
    else line('', r.value, null);
    box.hidden = true;
    return box;
  }
  /**
   * The values of an item written as data: one row per property of its class (an enum as a list of its values,
   * a bool as true or false, the rest as text). Empty takes the attribute away.
   */
  function dataItemForm(n, t) {
    const sec = el('div', 'pg-cat data-item-form');
    sec.appendChild(el('div', 'pg-cat-head', t.name + ' item'));
    const body = el('div', 'pg-cat-body');
    sec.appendChild(body);
    body.appendChild(el('div', 'bd-note', t.missing
      ? t.name + ' was not found in the project, so only the values written here are listed.'
      : 'The values of this item. The list draws it with its ItemTemplate.'));
    const members = t.members.slice();
    for (const k of Object.keys(n.attrs)) if (!members.some((m) => m.name === k) && !/^(x:|d:|xmlns)/.test(k)) members.push({ name: k, type: '', kind: 'string' });
    for (const m of members) {
      const row = el('div', 'pg-row');
      row.dataset.prop = m.name;
      const label = el('label', 'pg-name', m.name);
      label.title = m.type ? m.name + ' : ' + m.type : m.name;
      row.appendChild(label);
      const cell = el('div', 'pg-cell');
      const cur = n.attrs[m.name] !== undefined ? n.attrs[m.name] : '';
      let input;
      if (m.kind === 'enum' || m.kind === 'bool') {
        input = el('select', 'pg-input');
        const opts = ['', ...(m.kind === 'bool' ? ['True', 'False'] : m.values)];
        for (const v of opts) { const o = el('option', '', v || '(not set)'); o.value = v; input.appendChild(o); }
        if (cur && !opts.includes(cur)) { const o = el('option', '', cur); o.value = cur; input.appendChild(o); }
        input.value = cur;
      } else {
        input = el('input', 'pg-input' + (m.name === 'Icon' || /Data$/.test(m.name) ? ' mono' : ''));
        input.type = 'text';
        input.value = cur;
        input.spellcheck = false;
      }
      input.setAttribute('aria-label', m.name);
      const err = el('div', 'cs-err');
      err.hidden = true;
      // an icon property (Icon, MenuIcon, IconData...): type path data or pick one from the icon set
      let iconBtn = null;
      if (m.kind === 'string' && /icon/i.test(m.name)) {
        input.placeholder = 'Path data, or pick an icon';
        iconBtn = el('button', 'pg-btn data-icon-pick', 'Icons...');
        iconBtn.type = 'button';
        iconBtn.title = 'Browse all 7,000+ icons';
        iconBtn.addEventListener('click', () => openIconPicker(input.value || '', (d) => { input.value = d; input.dispatchEvent(new Event('change')); }));
      }
      input.addEventListener('change', () => {
        const v = String(input.value).trim();
        const bad = v && m.kind === 'number' && !/^-?(\d+(\.\d+)?|\.\d+)$/.test(v) && !isMarkupRef(v) ? 'Use a number, such as 3.' : '';
        err.hidden = !bad; err.textContent = bad;
        input.classList.toggle('bad', !!bad);
        if (bad || v === cur) return;
        setProps([n.path], { [m.name]: v || null });
      });
      if (iconBtn) { const wrap = el('div', 'pg-color'); wrap.appendChild(input); wrap.appendChild(iconBtn); cell.appendChild(wrap); }
      else cell.appendChild(input);
      cell.appendChild(err);
      row.appendChild(cell);
      body.appendChild(row);
    }
    return sec;
  }
  /** Right-click (or the context menu key) on a Resources row opens its menu. */
  function resourceMenu(row, key, what, items) {
    row.dataset.what = what;
    row.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      let x = ev.clientX, y = ev.clientY;
      if (!x && !y) { const b = row.getBoundingClientRect(); x = b.left + 16; y = b.bottom; }
      showContextMenu(x, y, items);
    });
  }
  // filter the Code or Resources rows by the search box; groups with no match are hidden
  function applySideFilter(which) {
    const host = $(which === 'code' ? '#code-list' : '#res-list');
    const q = ((S.sideQuery || {})[which] || '').trim().toLowerCase();
    host.querySelectorAll('.side-group').forEach((g) => {
      let shown = 0;
      g.querySelectorAll('.side-row').forEach((row) => {
        const hit = !q || row.textContent.toLowerCase().includes(q);
        row.hidden = !hit;
        if (hit) shown++;
      });
      g.hidden = shown === 0;
    });
  }
  /**
   * Edits a style class in its file. It lists the states the class already has (Normal, and each state with a rule),
   * each removable, and an "Add a new state" form: pick the state, the property, the value, then Add.
   */
  function styleEditor(r) {
    const box = el('div', 'style-edit');
    box.addEventListener('click', (e) => e.stopPropagation());
    const post = (selector, property, value) => {
      bridge.send({ type: 'editStyle', source: r.source, selector, property, value });
    };
    const ruleFor = (key) => (S.resources || []).find((x) => x.kind === 'style' && x.key === key);
    // one line per setter: change its value, or remove it with ×
    const setterRows = (selector, setters, into) => {
      for (const st of setters) {
        const line = el('div', 'style-set');
        line.appendChild(el('span', 'style-prop', st.property));
        line.appendChild(valueSwatch(st.value));
        const val = el('input', 'pg-input');
        val.type = 'text';
        val.value = st.value;
        const save = el('button', 'pg-btn', 'Save');
        save.addEventListener('click', () => post(selector, st.property, val.value.trim()));
        const x = el('button', 'class-x', '\u00d7');
        x.title = 'Remove ' + st.property;
        x.addEventListener('click', () => post(selector, st.property, null));
        line.appendChild(val);
        line.appendChild(save);
        line.appendChild(x);
        into.appendChild(line);
      }
    };
    // the states this class has now: Normal is the rule itself, the others are rules with a pseudo-class
    for (const [st, label] of STATE_LABELS) {
      const key = r.key + STATE_PSEUDO[st];
      const rule = st === 'normal' ? r : ruleFor(key);
      if (!rule) continue;
      const block = el('div', 'style-block');
      const head = el('div', 'style-head');
      head.appendChild(el('span', 'class-sub', label));
      head.appendChild(el('span', 'style-key', key));
      const remove = el('button', 'pg-btn style-del', st === 'normal' ? 'Remove class style' : 'Remove state');
      remove.addEventListener('click', () => {
        bridge.send({ type: 'editStyle', source: r.source, selector: key, remove: true });
      });
      head.appendChild(remove);
      block.appendChild(head);
      box.appendChild(block);
      setterRows(key, rule.setters || [], block);
    }
    // Add a new state: state, property, value, Add
    const add = el('div', 'style-add');
    add.appendChild(el('div', 'class-sub', 'Add a new state'));
    const state = el('select', 'pg-input');
    for (const [st, label] of STATE_LABELS) { const o = el('option', '', label); o.value = st; state.appendChild(o); }
    const prop = el('select', 'pg-input');
    for (const p of STYLE_PROPS) { const o = el('option', '', p); o.value = p; prop.appendChild(o); }
    const val = el('input', 'pg-input');
    val.type = 'text';
    val.placeholder = 'Value, for example #4a8cff';
    const go = el('button', 'pg-btn', 'Add');
    go.addEventListener('click', () => {
      if (!val.value.trim()) return;
      post(r.key + STATE_PSEUDO[state.value], prop.value, val.value.trim());
      val.value = '';
    });
    add.appendChild(state);
    add.appendChild(prop);
    add.appendChild(val);
    add.appendChild(go);
    box.appendChild(add);
    return box;
  }


  const STYLE_PROPS = ['Background', 'Foreground', 'BorderBrush', 'BorderThickness', 'CornerRadius', 'Padding', 'Margin', 'FontSize', 'FontWeight', 'Opacity'];
  /** "+ Resource" in the Resources panel opens the new resource dialog, empty. */
  function buildResourceCreator() {
    const add = el('button', 'side-action create', '+ Resource');
    add.title = 'Make a color, brush, gradient, size or style class the whole app can use';
    add.addEventListener('click', () => openResourceDialog({}));
    const cls = el('button', 'side-action create', '+ Style class');
    cls.title = 'Make a style class: pick the control, then set how it looks in each state';
    cls.addEventListener('click', () => openNewClassDialog({}));
    const row = el('div', 'side-actions res-actions');
    row.appendChild(add);
    $('#res-list').before(row);
  }

  // ------------------------------------------------------------------ new resource dialog
  const DLG_KINDS = [
    ['brushes', 'Brushes', 'Fills for Background, Foreground or BorderBrush: one or many, each the same in every theme or with its own Light and Dark value'],
    ['colours', 'Colors', 'Colors other resources can build on: one or many, each the same in every theme or with its own Light and Dark value'],
    ['fonts', 'Fonts', 'Font families to reuse: one or many, from your project, a font file or the installed fonts'],
    ['gradient', 'Gradient', 'Colors that blend into each other, with any number of stops'],
    ['corner', 'Corner radius', 'Rounded corners, such as 8'],
    ['thickness', 'Thickness', 'Padding, Margin or BorderThickness, such as 16,8'],
    ['number', 'Number', 'A size such as a FontSize'],
    // one tile for styles: its next step makes a class, or styles every control of the type with its checkbox
    ['styleClass', 'Style class', 'A property for every control with a class, or for every control of a type'],
  ];
  /** One line under each kind in the new resource gallery. */
  const KIND_SHORT = {
    brushes: 'Fills, one or many', colours: 'Colors to build on', fonts: 'Families to reuse', gradient: 'Colors that blend',
    corner: 'Rounded corners', thickness: 'Padding and margins', number: 'A size, such as 16', styleClass: 'For controls with a class',
  };
  /** A small picture of what a kind of resource is, for its card in the gallery. */
  function kindArt(id) {
    const a = el('span', 'rk-art rk-' + id);
    a.setAttribute('aria-hidden', 'true');
    const add = (cls, text) => { const s = el('span', cls, text || ''); a.appendChild(s); return s; };
    if (id === 'brushes') { add('rk-sw s1'); add('rk-sw s2'); add('rk-sw s3'); }
    else if (id === 'colours') { ['#e5534b', '#f2b01e', '#5cb85c', '#2f6fed', '#8957e5'].forEach((c) => { add('rk-dot').style.background = c; }); }
    else if (id === 'fonts') { add('rk-aa serif', 'Aa'); add('rk-aa sans', 'Aa'); add('rk-aa mono', 'Aa'); }
    else if (id === 'gradient') { add('rk-grad'); }
    else if (id === 'corner') { add('rk-round'); }
    else if (id === 'thickness') { const o = add('rk-pad'); o.appendChild(el('span', 'rk-pad-in')); }
    else if (id === 'number') { add('rk-num', '16'); add('rk-ruler'); }
    else if (id === 'styleClass') { add('rk-btn', 'Button'); add('rk-tag', '.primary'); }
    return a;
  }
  /** The resource kind a property's value makes. */
  function resourceKindFor(prop) {
    if (prop.kind === 'color') return 'brush';
    if (prop.kind === 'corner' || prop.name === 'CornerRadius') return 'corner';
    if (/^(Padding|Margin|BorderThickness)$/.test(prop.name)) return 'thickness';
    if (prop.name === 'FontSize' || prop.name === 'Opacity' || prop.name === 'Spacing') return 'number';
    if (prop.kind === 'font' || prop.name === 'FontFamily') return 'font';
    return null;
  }
  /** A readable colour name from its hue and lightness, such as Blue, Teal or Ink. */
  function colorWord(css) {
    const hex = toHex6(css);
    if (!hex) return 'Brand';
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
    if (d < 0.08) return l > 0.9 ? 'Surface' : l < 0.2 ? 'Ink' : 'Gray';
    let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
    const names = [[15, 'Red'], [45, 'Orange'], [65, 'Yellow'], [160, 'Green'], [195, 'Teal'], [255, 'Blue'], [290, 'Purple'], [335, 'Pink'], [361, 'Red']];
    return names.find((n) => h < n[0])[1];
  }
  /** A free name for a new resource, made from what it is: BlueBrush, Radius8, Spacing16x8, FontSize15. */
  function suggestResourceName(kind, value, prop) {
    const v = String(value || '').trim();
    const digits = (s) => s.replace(/[^\d.,]/g, '').replace(/\./g, '_').split(',').filter(Boolean);
    let base;
    if (kind === 'brush' || kind === 'color') base = colorWord(colorToCss(v)) + (kind === 'brush' ? 'Brush' : 'Color');
    else if (kind === 'corner') base = 'Radius' + (digits(v)[0] || '');
    else if (kind === 'thickness') base = (prop && /Margin/.test(prop) ? 'Margin' : 'Spacing') + digits(v).filter((x, i, a) => a.indexOf(x) === i).join('x');
    else if (kind === 'number') base = (prop || 'Size') + (digits(v)[0] || '');
    else return '';
    const taken = new Set((S.resources || []).map((r) => r.key));
    let name = base, n = 2;
    while (taken.has(name)) name = base + n++;
    return name;
  }
  /** The XAML the dialog will write, shown so the user can see the result before creating it. */
  function resourcePreviewXaml(o) {
    const v = o.value.trim();
    if (o.kind === 'styleClass' || o.kind === 'styleType') {
      const sel = o.kind === 'styleClass' ? o.control + '.' + o.name : o.control;
      return '<Style Selector="' + sel + '">\n    <Setter Property="' + o.property + '" Value="' + v + '" />\n</Style>';
    }
    const tag = { brush: 'SolidColorBrush', color: 'Color', corner: 'CornerRadius', thickness: 'Thickness', number: 'x:Double' }[o.kind];
    const where = o.theme ? '<!-- in the ' + o.theme + ' theme dictionary of App.axaml -->\n' : '';
    let out = o.kind === 'brush' ? '<SolidColorBrush x:Key="' + o.name + '" Color="' + v + '" />' : '<' + tag + ' x:Key="' + o.name + '">' + v + '</' + tag + '>';
    if (o.apply) out += '\n\n<' + o.applyLocal + ' ' + o.applyProp + '="{DynamicResource ' + o.name + '}" />';
    return where + out;
  }

  /**
   * The new resource dialog. opts.prop and opts.value come from a property row ("make this a resource"): the value,
   * a suggested name and the property are filled in, so creating it and pointing the property at it is one click.
   */
  function openResourceDialog(opts) {
    closeResourceDialog();
    const fromProp = opts.prop || null;
    const nodes = fromProp ? selectedNodes() : [];
    const single = nodes.length === 1 ? nodes[0] : null;
    const st = {
      kind: opts.kind && opts.kind !== 'brush' && opts.kind !== 'color' ? opts.kind : 'corner',
      value: opts.value || '',
      name: '',
      nameTouched: false,
      scope: 'app',
      theme: '',
      apply: !!fromProp,
      control: (single && single.local) || 'Button',
      property: 'Background',
    };
    const wrap = el('div', 'res-dialog-wrap');
    const dlg = el('div', 'res-dialog');
    dlg.setAttribute('role', 'dialog');
    dlg.setAttribute('aria-modal', 'true');
    dlg.setAttribute('aria-label', 'New resource');
    wrap.appendChild(dlg);
    wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) closeResourceDialog(); });
    wrap.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeResourceDialog(); } });

    const head = el('div', 'rd-head');
    const titles = el('div', 'rd-titles');
    titles.appendChild(el('div', 'rd-title', 'New resource'));
    titles.appendChild(el('div', 'rd-sub', fromProp ? 'From ' + (single ? single.local : nodes.length + ' controls') + '.' + fromProp : 'Pick what it is, give it a value and a name'));
    head.appendChild(titles);
    const x = el('button', 'rd-close', '×');
    x.setAttribute('aria-label', 'Close');
    x.addEventListener('click', closeResourceDialog);
    head.appendChild(x);
    dlg.appendChild(head);

    const kinds = el('div', 'rd-kinds');
    kinds.setAttribute('role', 'radiogroup');
    kinds.setAttribute('aria-label', 'Kind');
    const kindSearch = gallerySearch(kinds, 'Search resources: color, font, corner...');
    dlg.appendChild(kindSearch);
    dlg.appendChild(kinds);
    dlg.appendChild(kindSearch.noneNote);

    const body = el('div', 'rd-body');
    const fields = el('div', 'rd-fields');
    const field = (label, input) => { const l = el('label', 'rd-field'); l.appendChild(el('span', '', label)); l.appendChild(input); fields.appendChild(l); return l; };
    const value = el('input', 'pg-input rd-value'); value.type = 'text';
    const name = el('input', 'pg-input rd-name'); name.type = 'text';
    const control = el('input', 'pg-input rd-control'); control.type = 'text';
    const controlDl = el('datalist'); controlDl.id = 'rd-control-types';
    Object.keys((S.catalog && S.catalog.types) || {}).sort().forEach((t) => { const o = el('option'); o.value = t; controlDl.appendChild(o); });
    control.setAttribute('list', controlDl.id);
    dlg.appendChild(controlDl);
    const prop = el('select', 'pg-input rd-prop');
    for (const p of STYLE_PROPS) { const o = el('option', '', p); o.value = p; prop.appendChild(o); }
    const fControl = field('Control', control);
    const fProp = field('Property', prop);
    // a colour value has the picker beside it
    const valueLine = el('div', 'rd-value-line');
    const valuePick = colorPickButton('Value', () => value.value, (c) => { value.value = c; st.value = c; draw(); }, 'rd-value-pick');
    valueLine.appendChild(valuePick);
    valueLine.appendChild(value);
    field('Value', valueLine);
    const fName = field('Name', name);
    const note = el('div', 'rd-note');
    fields.appendChild(note);
    body.appendChild(fields);
    const preview = el('div', 'rd-preview');
    const sample = el('div', 'rd-sample');
    preview.appendChild(sample);
    preview.appendChild(el('span', 'rd-preview-label', 'Preview'));
    body.appendChild(preview);
    dlg.appendChild(body);

    // a value for one theme only: Always is a plain resource, Light and Dark go to the ThemeDictionaries of App.axaml
    const themeBox = el('div', 'rd-theme-box');
    themeBox.appendChild(el('div', 'rd-label', 'Used in'));
    const themes = el('div', 'rd-themes');
    themes.setAttribute('role', 'radiogroup');
    themes.setAttribute('aria-label', 'Theme');
    themeBox.appendChild(themes);
    dlg.appendChild(themeBox);
    const scopeBox = el('div', 'rd-scope-box');
    scopeBox.appendChild(el('div', 'rd-label', 'Available in'));
    const scopes = el('div', 'rd-scopes');
    scopes.setAttribute('role', 'radiogroup');
    scopes.setAttribute('aria-label', 'Where it lives');
    scopeBox.appendChild(scopes);
    dlg.appendChild(scopeBox);

    const applyRow = el('label', 'rd-apply');
    const applyChk = el('input'); applyChk.type = 'checkbox';
    applyRow.appendChild(applyChk);
    applyRow.appendChild(el('span', '', 'Use it right away on ' + (single ? single.local : 'the selected controls') + '.' + (fromProp || '')));
    if (fromProp) dlg.appendChild(applyRow);

    const code = el('pre', 'rd-code');
    dlg.appendChild(code);
    const foot = el('div', 'rd-foot');
    const cancel = el('button', 'pg-btn rd-cancel', 'Cancel');
    cancel.addEventListener('click', closeResourceDialog);
    const create = el('button', 'pg-btn rd-create', 'Create');
    foot.appendChild(cancel);
    foot.appendChild(create);
    dlg.appendChild(foot);

    const isStyle = () => st.kind === 'styleClass' || st.kind === 'styleType';
    const effectiveName = () => (st.nameTouched ? st.name.trim() : suggestResourceName(st.kind, st.value, fromProp));
    const pageFile = (S.pages && S.pages.current ? String(S.pages.current).split(/[\\/]/).pop() : 'this page');
    const problem = () => {
      const n = effectiveName();
      if (!st.value.trim()) return 'Give it a value.';
      if (st.kind === 'styleType') return /^[A-Za-z_][\w.:]*$/.test(st.control.trim()) ? '' : 'Give a control name, such as TextBlock.';
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(n)) return 'Use letters, digits and underscores, not starting with a digit, such as AccentBrush.';
      if (['brush', 'color', 'corner', 'thickness', 'number'].includes(st.kind)) { const vp = valueProblemKind(st.kind, st.value, null, ''); if (vp) return vp; }
      if (st.kind === 'styleClass') return /^[A-Za-z_][\w.:]*$/.test(st.control.trim()) ? '' : 'Give a control name, such as Button.';
      const taken = (S.resources || []).find((r) => r.key === n && r.kind !== 'style' && r.source !== 'Fluent theme');
      if (taken && (!st.theme || !taken.themes || taken.themes[st.theme])) return n + (st.theme ? ' already has a ' + st.theme + ' value.' : ' is already a resource. Pick another name.');
      return '';
    };
    const draw = () => {
      kinds.textContent = '';
      for (const [id, label, hint] of DLG_KINDS) {
        if (fromProp && (id === 'styleClass' || id === 'styleType' || id === 'gradient' || id === 'colours' || id === 'brushes' || id === 'fonts')) continue;
        const b = el('button', 'rd-kind' + (id === st.kind ? ' on' : ''));
        b.appendChild(kindArt(id));
        b.appendChild(el('span', 'rd-kind-name', label));
        b.appendChild(el('span', 'rd-kind-hint', KIND_SHORT[id] || ''));
        b.type = 'button';
        b.dataset.kind = id;
        b.title = hint;
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', id === st.kind ? 'true' : 'false');
        // a style class starts by picking its control, in its own step
        b.addEventListener('click', () => {
          if (id === 'styleClass' || id === 'styleType') { openNewClassDialog({ back: true }); return; }
          if (id === 'gradient') { closeResourceDialog(); openGradientDialog(null, [], { back: true }); return; }
          if (id === 'fonts') { closeResourceDialog(); openFontsDialog({ back: true }); return; }
          if (id === 'colours' || id === 'brushes') { closeResourceDialog(); openBulkDialog({ kind: id === 'colours' ? 'color' : 'brush', back: true }); return; }
          st.kind = id; if (!st.nameTouched) st.name = ''; draw();
        });
        kinds.appendChild(b);
      }
      if (typeof kindSearch !== 'undefined') kindSearch.refilter();
      fControl.hidden = !isStyle();
      fProp.hidden = !isStyle();
      fName.hidden = st.kind === 'styleType';
      fName.firstChild.textContent = st.kind === 'styleClass' ? 'Class name' : 'Name';
      if (document.activeElement !== value) value.value = st.value;
      value.placeholder = { brush: '#2D6CDF', color: '#2D6CDF', corner: '8', thickness: '16,8', number: '14' }[st.kind] || 'Value, for example #2D6CDF';
      control.value = st.control;
      prop.value = st.property;
      const n = effectiveName();
      if (document.activeElement !== name) name.value = st.nameTouched ? st.name : '';
      name.placeholder = st.kind === 'styleClass' ? 'primary' : n || 'AccentBrush';
      const p = problem();
      note.textContent = p || (st.kind === 'styleClass' || st.kind === 'styleType' ? 'Adds the property to the style, or creates it.' : st.nameTouched ? '' : 'Suggested from the value. Type to change it.');
      note.classList.toggle('bad', !!p && !!st.value.trim());
      // preview: the resource drawn the way the canvas draws it
      sample.textContent = '';
      sample.removeAttribute('style');
      const v = st.value.trim();
      const colorValue = st.kind === 'brush' || st.kind === 'color' || (isStyle() && /Brush|Background|Foreground/.test(st.property));
      valuePick.hidden = !colorValue;
      if (colorValue) valuePick.refresh();
      if (colorValue) {
        const css = colorToCss(v);
        sample.className = 'rd-sample swatchy';
        if (css) sample.style.background = css; else sample.textContent = v ? 'Not a color' : '';
      } else if (st.kind === 'corner') {
        sample.className = 'rd-sample corner';
        const c = parseThickness(v);
        sample.style.borderRadius = `${c[0]}px ${c[1]}px ${c[2]}px ${c[3]}px`;
      } else if (st.kind === 'thickness') {
        sample.className = 'rd-sample pad';
        const t = parseThickness(v);
        sample.style.padding = `${t[1]}px ${t[2]}px ${t[3]}px ${t[0]}px`;
        sample.appendChild(el('span', 'rd-pad-inner', 'Content'));
      } else if (st.kind === 'number') {
        sample.className = 'rd-sample text';
        const num = parseNum(v);
        if (num !== null) sample.style.fontSize = Math.min(48, Math.max(6, num)) + 'px';
        sample.textContent = 'Aa';
      } else {
        sample.className = 'rd-sample text';
        sample.textContent = st.kind === 'styleClass' ? '.' + (n || 'class') : st.control;
      }
      // scope: styles always go to App.axaml; a control scope needs one control
      scopes.textContent = '';
      // a Light or Dark value is a whole-app resource, so the page and control choices go away
      themeBox.hidden = isStyle();
      themes.textContent = '';
      for (const [id, label] of [['', 'Always'], ['Light', 'Light'], ['Dark', 'Dark']]) {
        const b = el('button', 'rd-theme' + (id === st.theme ? ' on' : ''), label);
        b.type = 'button';
        b.dataset.theme = id;
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', id === st.theme ? 'true' : 'false');
        b.addEventListener('click', () => { st.theme = id; if (id) st.scope = 'app'; draw(); });
        themes.appendChild(b);
      }
      const options = isStyle() || st.theme ? [['app', 'Whole app', 'App.axaml']] : [['app', 'Whole app', 'App.axaml'], ['page', 'This page', pageFile]].concat(single ? [['control', 'This control', single.local + '.Resources']] : []);
      if (!options.some((o) => o[0] === st.scope)) st.scope = 'app';
      for (const [id, label, file] of options) {
        const b = el('button', 'rd-scope' + (id === st.scope ? ' on' : ''));
        b.type = 'button';
        b.dataset.scope = id;
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', id === st.scope ? 'true' : 'false');
        b.appendChild(el('span', 'rd-scope-name', label));
        b.appendChild(el('span', 'rd-scope-file', file));
        b.addEventListener('click', () => { st.scope = id; draw(); });
        scopes.appendChild(b);
      }
      applyRow.hidden = isStyle();
      applyChk.checked = st.apply;
      code.textContent = resourcePreviewXaml({ theme: st.theme, kind: st.kind, value: st.value, name: n, control: st.control.trim(), property: st.property, apply: st.apply && !!fromProp && !isStyle(), applyLocal: single ? single.local : 'Control', applyProp: fromProp });
      create.textContent = isStyle() ? 'Set property' : 'Create ' + (n || 'resource');
      create.disabled = !!p;
    };
    value.addEventListener('input', () => { st.value = value.value; draw(); });
    name.addEventListener('input', () => { st.name = name.value; st.nameTouched = name.value.trim() !== ''; draw(); });
    control.addEventListener('input', () => { st.control = control.value; draw(); });
    prop.addEventListener('change', () => { st.property = prop.value; draw(); });
    applyChk.addEventListener('change', () => { st.apply = applyChk.checked; draw(); });
    const submit = () => {
      if (!valuePick.hidden) { const c = normalizeColorText(st.value); if (c !== st.value.trim()) { st.value = c; value.value = c; } }
      if (problem()) { draw(); return; }
      const n = effectiveName();
      const msg = { type: 'addResource', kind: st.kind, name: st.kind === 'styleType' ? '' : n, value: st.value.trim() };
      if (isStyle()) Object.assign(msg, { control: st.control.trim(), property: st.property });
      else {
        msg.scope = st.scope;
        if (st.theme) msg.theme = st.theme;
        if (st.scope === 'control' && single) msg.targetPath = single.path;
        if (st.apply && fromProp) msg.applyTo = { paths: nodes.map((x) => x.path), prop: fromProp };
      }
      bridge.send(msg);
      closeResourceDialog();
    };
    create.addEventListener('click', submit);
    for (const i of [value, name, control]) i.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
    draw();
    document.getElementById('app').appendChild(wrap);
    (fromProp ? (create.disabled ? value : create) : value).focus();
  }
  // ------------------------------------------------------------------ gradient brushes
  const GRAD_TAG = { linear: 'LinearGradientBrush', radial: 'RadialGradientBrush', conic: 'ConicGradientBrush' };
  const GRAD_ATTRS = { linear: ['StartPoint', 'EndPoint'], radial: ['Center', 'GradientOrigin', 'RadiusX', 'RadiusY'], conic: ['Center', 'Angle'] };
  const GRAD_ALL = ['StartPoint', 'EndPoint', 'Center', 'GradientOrigin', 'RadiusX', 'RadiusY', 'Angle'];

  function pctNum(s, def) {
    const m = /^\s*(-?[\d.]+)\s*%?\s*$/.exec(String(s === undefined || s === null ? '' : s));
    return m ? Number(m[1]) : def;
  }
  function pointPct(s, dx, dy) {
    const p = String(s || '').split(/[ ,]+/).filter(Boolean);
    return [pctNum(p[0], dx), pctNum(p[1], dy)];
  }
  /** The CSS the canvas draws a gradient with, or null when it has fewer than two stops. Close to Avalonia, not identical. */
  function gradientCss(g) {
    if (!g || !g.stops || g.stops.length < 2) return null;
    const stops = g.stops.slice().sort((a, b) => a.offset - b.offset).map((s) => (colorToCss(s.color) || 'transparent') + ' ' + +(s.offset * 100).toFixed(2) + '%').join(', ');
    const a = g.attrs || {};
    if (g.kind === 'radial') {
      const c = pointPct(a.Center, 50, 50);
      return `radial-gradient(ellipse ${pctNum(a.RadiusX, 50)}% ${pctNum(a.RadiusY, 50)}% at ${c[0]}% ${c[1]}%, ${stops})`;
    }
    if (g.kind === 'conic') {
      const c = pointPct(a.Center, 50, 50);
      return `conic-gradient(from ${Number(a.Angle) || 0}deg at ${c[0]}% ${c[1]}%, ${stops})`;
    }
    const s = pointPct(a.StartPoint, 0, 0), e = pointPct(a.EndPoint, 100, 100);
    return `linear-gradient(${+(Math.atan2(e[1] - s[1], e[0] - s[0]) * 180 / Math.PI + 90).toFixed(2)}deg, ${stops})`;
  }
  const attrEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  /** The AXAML element of a gradient. */
  function gradientXml(g) {
    const tag = GRAD_TAG[g.kind];
    const own = new Set(GRAD_ATTRS[g.kind]);
    const names = Object.keys(g.attrs || {}).filter((k) => !GRAD_ALL.includes(k) || own.has(k));
    const attrs = names.filter((k) => g.attrs[k] !== '' && g.attrs[k] !== undefined).map((k) => ' ' + k + '="' + attrEsc(g.attrs[k]) + '"').join('');
    const stops = g.stops.slice().sort((a, b) => a.offset - b.offset).map((s) => '    <GradientStop Color="' + attrEsc(s.color) + '" Offset="' + +Number(s.offset).toFixed(3) + '" />');
    return '<' + tag + attrs + '>\n' + stops.join('\n') + '\n</' + tag + '>';
  }
  /** The points of a linear gradient that run at the angle (0 is left to right, 90 is top to bottom) through the middle. */
  function linearPoints(angle) {
    const r = angle * Math.PI / 180;
    const f = (n) => +n.toFixed(1) + '%';
    return { StartPoint: f(50 - 50 * Math.cos(r)) + ',' + f(50 - 50 * Math.sin(r)), EndPoint: f(50 + 50 * Math.cos(r)) + ',' + f(50 + 50 * Math.sin(r)) };
  }
  function angleOf(g) {
    const a = g.attrs || {};
    const s = pointPct(a.StartPoint, 0, 0), e = pointPct(a.EndPoint, 100, 100);
    return Math.round((Math.atan2(e[1] - s[1], e[0] - s[0]) * 180 / Math.PI + 360) % 360);
  }
  const cloneGradient = (g) => ({ kind: g.kind, attrs: Object.assign({}, g.attrs), stops: g.stops.map((s) => ({ color: s.color, offset: s.offset })) });

  /** The gradient a property has now (written on the control, or through a resource), a copy to edit. */
  function gradientOfProp(node, prop) {
    if (node.gradients && node.gradients[prop]) return cloneGradient(node.gradients[prop]);
    const m = /^\{\s*(?:Dynamic|Static)Resource\s+([^}\s]+)\s*\}$/.exec(String(node.attrs[prop] || ''));
    const r = m ? themedRes((S.resources || []).find((x) => x.key === m[1])) : null;
    return r && r.gradient ? cloneGradient(r.gradient) : null;
  }

  function closeGradientDialog() {
    const w = document.querySelector('.grad-dialog-wrap');
    if (w) w.remove();
  }

  /** The gradient editor: type, color stops on a bar, the settings of the type, and where to write it. */
  function openGradientDialog(prop, nodes, gopts) {
    closeGradientDialog();
    // with no control it makes a gradient resource, to use from any property later
    const resourceOnly = !prop || !nodes || !nodes.length;
    nodes = nodes || [];
    const first = nodes[0] || null;
    let g = first ? gradientOfProp(first, prop) : null;
    const existing = !!(first && first.gradients && first.gradients[prop]);
    if (!g) {
      const solid = first ? colorToCss(first.attrs[prop]) : null;
      g = { kind: 'linear', attrs: { StartPoint: '0%,50%', EndPoint: '100%,50%' }, stops: [{ color: first && first.attrs[prop] && solid ? first.attrs[prop] : '#1A237E', offset: 0 }, { color: '#42A5F5', offset: 1 }] };
    }
    const st = { g, sel: 0, asRes: resourceOnly, name: '' };

    const wrap = el('div', 'res-dialog-wrap grad-dialog-wrap');
    const dlg = el('div', 'res-dialog grad-dialog');
    dlg.setAttribute('role', 'dialog');
    dlg.setAttribute('aria-modal', 'true');
    dlg.setAttribute('aria-label', 'Gradient');
    wrap.appendChild(dlg);
    wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) closeGradientDialog(); });
    wrap.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeGradientDialog(); } });

    const head = el('div', 'rd-head');
    if (gopts && gopts.back) head.appendChild(backToResources(closeGradientDialog));
    const titles = el('div', 'rd-titles');
    titles.appendChild(el('div', 'rd-title', resourceOnly ? 'New gradient resource' : 'Gradient'));
    titles.appendChild(el('div', 'rd-sub', resourceOnly ? 'Saved in App.axaml, use it from any Background, Foreground or Fill' : 'For ' + (nodes.length === 1 ? first.local : nodes.length + ' controls') + '.' + prop));
    head.appendChild(titles);
    const x = el('button', 'rd-close', '×');
    x.setAttribute('aria-label', 'Close');
    x.addEventListener('click', closeGradientDialog);
    head.appendChild(x);
    dlg.appendChild(head);

    const preview = el('div', 'gr-preview');
    dlg.appendChild(preview);
    const bar = el('div', 'gr-bar');
    const barFill = el('div', 'gr-bar-fill');
    bar.appendChild(barFill);
    dlg.appendChild(bar);
    dlg.appendChild(el('div', 'gr-hint', 'Drag a stop on the bar to move it, or edit it in the list. Add stop makes another.'));

    const kindRow = el('div', 'gr-row');
    kindRow.appendChild(el('label', 'gr-label', 'Type'));
    const kindSel = el('select', 'pg-input gr-kind');
    [['linear', 'Linear'], ['radial', 'Radial'], ['conic', 'Conic']].forEach(([v, t]) => { const o = el('option', '', t); o.value = v; kindSel.appendChild(o); });
    kindSel.value = g.kind;
    kindRow.appendChild(kindSel);
    dlg.appendChild(kindRow);

    const stopBox = el('div', 'gr-stop-box');
    dlg.appendChild(stopBox);
    const settings = el('div', 'gr-settings');
    dlg.appendChild(settings);

    const resRow = el('div', 'gr-row gr-res');
    const resChk = el('input', 'gr-res-chk');
    resChk.type = 'checkbox';
    resChk.id = 'gr-res-chk';
    const resLbl = el('label', 'gr-label', resourceOnly ? 'Name' : 'Save as a resource in App.axaml');
    resLbl.setAttribute('for', 'gr-res-chk');
    const resName = el('input', 'pg-input gr-res-name');
    resName.type = 'text';
    resName.placeholder = 'Name, for example HeroGradient';
    resName.setAttribute('aria-label', 'Resource name');
    resName.disabled = !resourceOnly;
    if (resourceOnly) { resChk.checked = true; resChk.hidden = true; }
    resRow.appendChild(resChk);
    resRow.appendChild(resLbl);
    resRow.appendChild(resName);
    dlg.appendChild(resRow);
    const themeRow = el('div', 'gr-row gr-theme-row');
    themeRow.appendChild(el('label', 'gr-label', 'Used in'));
    const themeSel = el('select', 'pg-input gr-theme');
    themeSel.setAttribute('aria-label', 'Theme');
    [['', 'Always'], ['Light', 'Light theme only'], ['Dark', 'Dark theme only']].forEach(([v, t]) => { const o = el('option', '', t); o.value = v; themeSel.appendChild(o); });
    themeSel.disabled = !resourceOnly;
    themeRow.appendChild(themeSel);
    dlg.appendChild(themeRow);
    const warn = el('div', 'gr-warn');
    dlg.appendChild(warn);

    const foot = el('div', 'rd-foot');
    if (existing) {
      const rm = el('button', 'pg-btn gr-remove', 'Remove gradient');
      rm.addEventListener('click', () => { bridge.send({ type: 'setGradient', paths: nodes.map((n) => n.path), prop, xml: '' }); closeGradientDialog(); });
      foot.appendChild(rm);
    }
    const cancel = el('button', 'pg-btn', 'Cancel');
    cancel.addEventListener('click', closeGradientDialog);
    const apply = el('button', 'pg-btn pg-btn-primary gr-apply', 'Apply');
    foot.appendChild(cancel);
    foot.appendChild(apply);
    dlg.appendChild(foot);

    const setStops = () => st.g.stops.sort((a, b) => a.offset - b.offset);
    /** The color of the gradient at an offset, so a new stop blends in; a color that cannot be read takes the nearest stop. */
    const colorAt = (off) => {
      const ss = st.g.stops.slice().sort((a, b) => a.offset - b.offset);
      const rgb = (c) => { const css = colorToCss(c) || ''; let m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(css); if (m) return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16), 1]; m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(css); if (m) return m.slice(1).map((x) => parseInt(x + x, 16)).concat(1); m = /^rgba\(\s*(\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/.exec(css); return m ? [+m[1], +m[2], +m[3], +m[4]] : null; };
      let lo = ss[0], hi = ss[ss.length - 1];
      for (const s of ss) { if (s.offset <= off) lo = s; }
      for (const s of ss.slice().reverse()) { if (s.offset >= off) hi = s; }
      const a = rgb(lo.color), b = rgb(hi.color);
      if (!a || !b || lo === hi) return (Math.abs(lo.offset - off) <= Math.abs(hi.offset - off) ? lo : hi).color;
      const t = hi.offset === lo.offset ? 0 : (off - lo.offset) / (hi.offset - lo.offset);
      const mix = a.map((v, i) => v + (b[i] - v) * t);
      const hx = (n) => Math.round(n).toString(16).padStart(2, '0').toUpperCase();
      return '#' + (mix[3] < 0.999 ? hx(mix[3] * 255) : '') + hx(mix[0]) + hx(mix[1]) + hx(mix[2]);
    };
    const addStopAt = (off) => {
      off = +Math.min(1, Math.max(0, off)).toFixed(3);
      st.g.stops.push({ color: colorAt(off), offset: off });
      setStops();
      st.sel = st.g.stops.findIndex((s) => s.offset === off);
      drawAll();
      selectStop(st.sel, true);
    };
    const clamp01 = (n) => Math.min(1, Math.max(0, n));
    const drawBar = () => {
      const css = gradientCss(st.g);
      preview.style.background = css || '';
      barFill.style.background = css ? gradientCss({ kind: 'linear', attrs: { StartPoint: '0%,50%', EndPoint: '100%,50%' }, stops: st.g.stops }) : '';
      bar.querySelectorAll('.gr-stop').forEach((m) => m.remove());
      st.g.stops.forEach((s, i) => {
        const m = el('button', 'gr-stop' + (i === st.sel ? ' sel' : ''));
        m.type = 'button';
        m.style.left = s.offset * 100 + '%';
        m.style.background = colorToCss(s.color) || '#000';
        m.setAttribute('aria-label', 'Stop ' + (i + 1) + ' at ' + Math.round(s.offset * 100) + '%');
        m.addEventListener('mousedown', (e) => {
          e.preventDefault();
          st.sel = i;
          const stop = s;
          const move = (ev) => {
            const r = bar.getBoundingClientRect();
            if (!r.width) return;
            stop.offset = +clamp01((ev.clientX - r.left) / r.width).toFixed(3);
            drawBar();
            const field = stopBox.querySelectorAll('.gr-offset')[i];
            if (field) field.value = String(Math.round(stop.offset * 100));
          };
          const up = () => { document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); setStops(); st.sel = st.g.stops.indexOf(stop); drawAll(); };
          document.addEventListener('mousemove', move);
          document.addEventListener('mouseup', up);
          selectStop(i, true);
        });
        m.addEventListener('keydown', (e) => {
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); s.offset = +clamp01(s.offset + (e.key === 'ArrowLeft' ? -0.01 : 0.01)).toFixed(3); const field = stopBox.querySelectorAll('.gr-offset')[i]; if (field) field.value = String(Math.round(s.offset * 100)); drawBar(); const mm = bar.querySelectorAll('.gr-stop')[i]; if (mm) mm.focus(); }
          else if ((e.key === 'Delete' || e.key === 'Backspace') && st.g.stops.length > 2) { e.preventDefault(); st.g.stops.splice(i, 1); st.sel = Math.min(st.sel, st.g.stops.length - 1); drawAll(); }
        });
        m.addEventListener('click', () => selectStop(i, true));
        bar.appendChild(m);
      });
    };
    // pressing the bar only picks the nearest stop: stops are added with the button, so a stray click never adds one
    bar.addEventListener('mousedown', (e) => {
      if (e.target !== bar && e.target !== barFill) return;
      const r = bar.getBoundingClientRect();
      if (!r.width || !st.g.stops.length) return;
      const at = (e.clientX - r.left) / r.width;
      let best = 0;
      st.g.stops.forEach((s, i) => { if (Math.abs(s.offset - at) < Math.abs(st.g.stops[best].offset - at)) best = i; });
      selectStop(best, true);
    });
    /** The stop shown as selected on the bar and in the list; the list scrolls to its row. */
    const selectStop = (i, scroll) => {
      st.sel = i;
      bar.querySelectorAll('.gr-stop').forEach((b, j) => b.classList.toggle('sel', j === i));
      stopBox.querySelectorAll('.gr-stoprow').forEach((r, j) => {
        r.classList.toggle('sel', j === i);
        if (j === i && scroll && r.scrollIntoView) r.scrollIntoView({ block: 'nearest' });
      });
    };
    const addInTheWidestGap = () => {
      const ss = st.g.stops.slice().sort((a, b) => a.offset - b.offset);
      let best = 0, at = 0.5;
      for (let i = 0; i < ss.length - 1; i++) { const gap = ss[i + 1].offset - ss[i].offset; if (gap > best) { best = gap; at = (ss[i].offset + ss[i + 1].offset) / 2; } }
      if (ss[0].offset > best) { best = ss[0].offset; at = ss[0].offset / 2; }
      if (1 - ss[ss.length - 1].offset > best) at = (1 + ss[ss.length - 1].offset) / 2;
      addStopAt(at);
    };
    /** Every stop as a row (color, position, remove) in a list that scrolls, so many stops stay tidy. */
    const drawStop = () => {
      const keep = stopBox.querySelector('.gr-stops');
      const top = keep ? keep.scrollTop : 0;
      stopBox.textContent = '';
      const head = el('div', 'gr-stops-head');
      head.appendChild(el('span', 'gr-count', st.g.stops.length + ' color stops'));
      const add = el('button', 'pg-btn gr-add', '+ Add stop');
      add.type = 'button';
      add.title = 'Adds a stop in the widest gap, blended from its neighbours';
      add.addEventListener('click', addInTheWidestGap);
      head.appendChild(add);
      stopBox.appendChild(head);
      const list = el('div', 'gr-stops');
      list.setAttribute('role', 'list');
      st.g.stops.forEach((s, i) => {
        const row = el('div', 'gr-stoprow' + (i === st.sel ? ' sel' : ''));
        row.setAttribute('role', 'listitem');
        row.dataset.index = String(i);
        const txt = el('input', 'pg-input gr-color-text');
        const sw = colorPickButton('Color of stop ' + (i + 1), () => s.color, (c) => { s.color = c; txt.value = c; drawBar(); }, 'pg-swatch gr-color', (c) => { s.color = c; txt.value = c; drawBar(); });
        txt.type = 'text';
        txt.setAttribute('aria-label', 'Color value of stop ' + (i + 1));
        txt.value = s.color;
        const off = el('input', 'pg-input gr-offset');
        off.type = 'number';
        off.min = '0'; off.max = '100';
        off.setAttribute('aria-label', 'Position of stop ' + (i + 1) + ' in percent');
        off.value = String(Math.round(s.offset * 100));
        const del = el('button', 'gr-del', '×');
        del.type = 'button';
        del.title = 'Remove this stop';
        del.setAttribute('aria-label', 'Remove stop ' + (i + 1));
        del.disabled = st.g.stops.length <= 2;
        row.addEventListener('focusin', () => { if (st.sel !== i) selectStop(i, false); });
        row.addEventListener('mousedown', () => { if (st.sel !== i) selectStop(i, false); });
        txt.addEventListener('change', () => { if (txt.value.trim()) { s.color = normalizeColorText(txt.value); txt.value = s.color; sw.refresh(); drawBar(); } });
        off.addEventListener('change', () => { s.offset = +clamp01((Number(off.value) || 0) / 100).toFixed(3); setStops(); st.sel = st.g.stops.indexOf(s); drawAll(); });
        del.addEventListener('click', () => { st.g.stops.splice(i, 1); st.sel = Math.min(st.sel, st.g.stops.length - 1); drawAll(); });
        row.appendChild(sw); row.appendChild(txt);
        const pos = el('span', 'gr-pos');
        pos.appendChild(off);
        pos.appendChild(el('span', 'gr-unit', '%'));
        row.appendChild(pos); row.appendChild(del);
        list.appendChild(row);
      });
      stopBox.appendChild(list);
      list.scrollTop = top;
    };
    const numField = (label, get, set, min, max, unit) => {
      const row = el('div', 'gr-row');
      row.appendChild(el('label', 'gr-label', label));
      const inp = el('input', 'pg-input gr-num');
      inp.type = 'number';
      if (min !== undefined) inp.min = String(min);
      if (max !== undefined) inp.max = String(max);
      inp.setAttribute('aria-label', label);
      inp.value = String(get());
      inp.addEventListener('change', () => { set(Number(inp.value) || 0); drawBar(); });
      row.appendChild(inp);
      if (unit) row.appendChild(el('span', 'gr-unit', unit));
      settings.appendChild(row);
    };
    const drawSettings = () => {
      settings.textContent = '';
      const a = st.g.attrs;
      const center = () => pointPct(a.Center, 50, 50);
      const setCenter = (i, v) => { const c = center(); c[i] = v; a.Center = c[0] + '%,' + c[1] + '%'; };
      if (st.g.kind === 'linear') {
        numField('Angle', () => angleOf(st.g), (v) => { Object.assign(a, linearPoints(v)); }, 0, 360, 'deg');
      } else {
        numField('Center X', () => center()[0], (v) => setCenter(0, v), 0, 100, '%');
        numField('Center Y', () => center()[1], (v) => setCenter(1, v), 0, 100, '%');
        if (st.g.kind === 'radial') {
          numField('Radius X', () => pctNum(a.RadiusX, 50), (v) => { a.RadiusX = v + '%'; }, 0, 200, '%');
          numField('Radius Y', () => pctNum(a.RadiusY, 50), (v) => { a.RadiusY = v + '%'; }, 0, 200, '%');
        } else numField('Start angle', () => Number(a.Angle) || 0, (v) => { a.Angle = String(v); }, 0, 360, 'deg');
      }
    };
    const drawAll = () => { drawBar(); drawStop(); drawSettings(); };
    kindSel.addEventListener('change', () => {
      const k = kindSel.value;
      st.g.kind = k;
      st.g.attrs = k === 'linear' ? { StartPoint: '0%,50%', EndPoint: '100%,50%' } : k === 'radial' ? { Center: '50%,50%', RadiusX: '50%', RadiusY: '50%' } : { Center: '50%,50%', Angle: '0' };
      drawAll();
    });
    resChk.addEventListener('change', () => { st.asRes = resChk.checked; resName.disabled = !resChk.checked; themeSel.disabled = !resChk.checked; if (resChk.checked) resName.focus(); });
    apply.addEventListener('click', () => {
      warn.textContent = '';
      if (st.g.stops.length < 2) { warn.textContent = 'A gradient needs at least two stops.'; return; }
      const xml = gradientXml(st.g);
      if (st.asRes) {
        const n = resName.value.trim();
        if (!/^[A-Za-z_]\w*$/.test(n)) { warn.textContent = 'Give the resource a name made of letters, digits and underscores.'; return; }
        const msg = { type: 'addResource', kind: 'brush', name: n, value: xml, scope: 'app' };
        if (!resourceOnly) msg.applyTo = { paths: nodes.map((q) => q.path), prop };
        if (themeSel.value) msg.theme = themeSel.value;
        bridge.send(msg);
      } else bridge.send({ type: 'setGradient', paths: nodes.map((q) => q.path), prop, xml });
      closeGradientDialog();
    });
    document.body.appendChild(wrap);
    drawAll();
    kindSel.focus();
  }

  // ------------------------------------------------------------------ several resources at once
  /**
   * Reads a pasted list, one resource per line: a name and a colour split by a space, colon, equals sign, comma or tab,
   * such as "Primary #2D6CDF", "--primary-dark: #1B4FAF;" or "PrimaryBrush=Red". A line with only a colour is named after it.
   */
  function parseBulkList(text, kind, theme) {
    const rows = [];
    const used = new Set();
    const taken = (n) => {
      const r = (S.resources || []).find((x) => x.key === n && x.kind !== 'style' && x.source !== 'Fluent theme');
      return !!r && (!theme || !r.themes || !!r.themes[theme]);
    };
    for (const raw of String(text || '').split(/\r?\n/)) {
      let line = raw.trim().replace(/^\/\/.*$|^#\s.*$/, '').replace(/[;,]+$/, '').trim();
      if (!line) continue;
      let name = '', value = '';
      const m = /^(?:--)?["']?([A-Za-z_][\w-]*)["']?\s*[:=,\t ]\s*(.+)$/.exec(line);
      if (m && !/^#[0-9a-fA-F]+$/.test(line)) { name = m[1]; value = m[2].trim().replace(/^["']|["']$/g, ''); }
      else value = line.replace(/^["']|["']$/g, '');
      const row = { line: raw.trim(), name, value, problem: '' };
      if (!colorToCss(value) || /^\{/.test(value)) row.problem = 'Not a color';
      if (!row.name) row.auto = true;
      else if (/-/.test(row.name)) row.name = row.name.split('-').filter(Boolean).map((p) => p[0].toUpperCase() + p.slice(1)).join('');
      if (!row.problem && row.auto) {
        const base = colorWord(colorToCss(value)) + (kind === 'brush' ? 'Brush' : 'Color');
        let n = base, i = 2;
        while (used.has(n) || taken(n)) n = base + i++;
        row.name = n;
      }
      if (!row.problem && !/^[A-Za-z_]\w*$/.test(row.name)) row.problem = 'Not a valid name';
      if (!row.problem && used.has(row.name)) row.problem = 'Name used twice';
      if (!row.problem && taken(row.name)) row.problem = theme && (S.resources || []).some((x) => x.key === row.name && x.themes) ? 'Already has a ' + theme + ' value' : 'Already a resource';
      if (!row.problem) used.add(row.name);
      rows.push(row);
    }
    return rows;
  }

  function closeBulkDialog() {
    closeColorPicker();
    closeColorMenu();
    const w = document.querySelector('.bulk-dialog-wrap');
    if (w) w.remove();
  }

  /** A colour value field: a swatch picker beside the text, kept in step. */
  function colourField(label, placeholder, tone) {
    const box = el('div', 'bk-field' + (tone ? ' tone-' + tone : ''));
    box.appendChild(el('label', 'bk-flabel', label));
    const line = el('div', 'bk-fline');
    const txt = el('input', 'pg-input bk-value-input');
    const sw = colorPickButton(label, () => txt.value, (c) => { txt.value = c; txt.dispatchEvent(new Event('input', { bubbles: true })); }, 'pg-swatch bk-swatch');
    txt.type = 'text';
    txt.placeholder = placeholder || '#2D6CDF';
    txt.setAttribute('aria-label', label);
    txt.addEventListener('input', () => sw.refresh());
    txt.addEventListener('change', () => { const c = normalizeColorText(txt.value); if (c !== txt.value.trim()) { txt.value = c; txt.dispatchEvent(new Event('input', { bubbles: true })); } });
    const open = el('button', 'cm-open');
    open.type = 'button';
    open.title = 'Choose a named color';
    open.setAttribute('aria-label', label + ': choose a named color');
    open.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
    open.addEventListener('click', () => openColorMenu(open, { current: txt.value, onPick: (v) => { txt.value = v; txt.dispatchEvent(new Event('input', { bubbles: true })); txt.focus(); } }));
    line.appendChild(sw);
    line.appendChild(txt);
    line.appendChild(open);
    box.appendChild(line);
    return { box, input: txt, get: () => txt.value.trim(), set: (v) => { txt.value = v; txt.dispatchEvent(new Event('input')); } };
  }

  /**
   * "Add colour": type a name and a value and press the button to put it on the list, as one value for always or as a pair
   * for the Light and Dark themes. Create writes the whole list to App.axaml. A pasted list can be added too.
   */
  function openBulkDialog(opts) {
    opts = opts || {};
    closeBulkDialog();
    const st = { kind: opts.kind === 'color' ? 'color' : 'brush', mode: 'always', rows: [], apply: !!opts.prop };
    const word = st.kind === 'color' ? 'color' : 'brush';
    const Title = st.kind === 'color' ? 'Colors' : 'Brushes';
    const wrap = el('div', 'res-dialog-wrap bulk-dialog-wrap');
    const dlg = el('div', 'res-dialog bulk-dialog');
    dlg.setAttribute('role', 'dialog');
    dlg.setAttribute('aria-modal', 'true');
    dlg.setAttribute('aria-label', Title);
    wrap.appendChild(dlg);
    wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) closeBulkDialog(); });
    wrap.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeBulkDialog(); } });

    const head = el('div', 'rd-head');
    if (opts && opts.back) head.appendChild(backToResources(closeBulkDialog));
    const titles = el('div', 'rd-titles');
    titles.appendChild(el('div', 'rd-title', Title));
    titles.appendChild(el('div', 'rd-sub', 'Name it, give it one value or a Light and a Dark one, press Add ' + word + '. Make as many as you like, then Create.'));
    head.appendChild(titles);
    const x = el('button', 'rd-close', '×');
    x.setAttribute('aria-label', 'Close');
    x.addEventListener('click', closeBulkDialog);
    head.appendChild(x);
    dlg.appendChild(head);

    const segmented = (label, items, key, onPick) => {
      const box = el('div', 'rd-theme-box bk-seg bk-seg-' + key);
      box.appendChild(el('div', 'rd-label', label));
      const row = el('div', 'rd-themes');
      row.setAttribute('role', 'radiogroup');
      row.setAttribute('aria-label', label);
      box.appendChild(row);
      const draw = () => {
        row.textContent = '';
        for (const [id, text] of items) {
          const b = el('button', 'rd-theme bk-' + key + (id === st[key] ? ' on' : ''), text);
          b.type = 'button';
          b.dataset.value = id;
          b.setAttribute('role', 'radio');
          b.setAttribute('aria-checked', id === st[key] ? 'true' : 'false');
          b.addEventListener('click', () => { st[key] = id; draw(); onPick(); });
          row.appendChild(b);
        }
      };
      return { box, draw };
    };


    // the form for one colour
    const form = el('div', 'bk-form');
    const nameBox = el('div', 'bk-field bk-name-field');
    nameBox.appendChild(el('label', 'bk-flabel', 'Name'));
    const nameInput = el('input', 'pg-input bk-name-input');
    nameInput.type = 'text';
    nameInput.placeholder = st.kind === 'color' ? 'PrimaryColor' : 'PrimaryBrush';
    nameInput.setAttribute('aria-label', 'Name');
    nameBox.appendChild(nameInput);
    const top = el('div', 'bk-top');
    top.appendChild(nameBox);
    const modeSeg = segmented('Value', [['always', 'Always'], ['both', 'Light and Dark']], 'mode', () => fields());
    top.appendChild(modeSeg.box);
    form.appendChild(top);
    const valuesBox = el('div', 'bk-values');
    form.appendChild(valuesBox);
    const always = colourField('Color');
    const light = colourField('Light theme', '#FFFFFF', 'light');
    const dark = colourField('Dark theme', '#1B1D22', 'dark');
    const fields = () => {
      modeSeg.draw();
      valuesBox.textContent = '';
      valuesBox.classList.toggle('two', st.mode !== 'always');
      if (st.mode === 'always') valuesBox.appendChild(always.box);
      else { valuesBox.appendChild(light.box); valuesBox.appendChild(dark.box); }
    };
    const addBtn = el('button', 'pg-btn bk-add');
    addBtn.type = 'button';
    addBtn.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
    addBtn.appendChild(document.createTextNode('Add ' + word));
    const warn = el('div', 'bk-warn');
    warn.setAttribute('role', 'status');
    const bottom = el('div', 'bk-bottom');
    bottom.appendChild(warn);
    bottom.appendChild(addBtn);
    form.appendChild(bottom);
    dlg.appendChild(form);

    // what is on the list
    const list = el('div', 'bk-rows');
    list.setAttribute('role', 'list');
    dlg.appendChild(list);

    // a pasted list adds to the same list, one value for always
    const more = el('details', 'bk-paste');
    more.appendChild(el('summary', '', 'Paste a list instead'));
    const area = el('textarea', 'pg-input bk-text');
    area.rows = 5;
    area.spellcheck = false;
    area.setAttribute('aria-label', 'Names and colors, one per line');
    area.placeholder = 'Primary #2D6CDF\nSurface: #1B1D22\n--accent-soft: #6AA9FF';
    more.appendChild(area);
    const addPasted = el('button', 'pg-btn bk-add-pasted', 'Add these');
    addPasted.type = 'button';
    more.appendChild(addPasted);
    dlg.appendChild(more);

    // opened from a property: the first colour on the list is used for it
    let applyChk = null;
    if (opts.prop) {
      const lab = el('label', 'bk-apply');
      applyChk = el('input');
      applyChk.type = 'checkbox';
      applyChk.checked = st.apply;
      applyChk.addEventListener('change', () => { st.apply = applyChk.checked; });
      lab.appendChild(applyChk);
      const target = (opts.paths || []).length === 1 ? ((findByPath(S.tree, opts.paths[0]) || {}).local || 'the control') + '.' + opts.prop : opts.prop + ' of the selected controls';
      lab.appendChild(document.createTextNode(' Use the first color on the list for ' + target));
      dlg.appendChild(lab);
    }

    const foot = el('div', 'rd-foot');
    const summary = el('span', 'bk-summary');
    const cancel = el('button', 'pg-btn', 'Cancel');
    cancel.addEventListener('click', closeBulkDialog);
    const create = el('button', 'pg-btn bk-create', 'Create');
    foot.appendChild(summary);
    foot.appendChild(cancel);
    foot.appendChild(create);
    dlg.appendChild(foot);

    /** The names the list will write, for a theme: its Always value counts for both themes. */
    const valuesOf = (r) => (r.mode === 'both' ? [['Light', r.light], ['Dark', r.dark]] : [['', r.value]]);
    const takenBy = (name, theme) => {
      const r = (S.resources || []).find((q) => q.key === name && q.kind !== 'style' && q.source !== 'Fluent theme');
      return !!r && (!theme || !r.themes || !!r.themes[theme]);
    };
    /** Why a row cannot be added, or ''. */
    const problemFor = (row, ignore) => {
      if (!/^[A-Za-z_]\w*$/.test(row.name)) return 'Give it a name of letters, digits and underscores, not starting with a digit.';
      if (st.rows.some((o) => o !== ignore && o.name === row.name)) return row.name + ' is already on the list.';
      for (const [theme, v] of valuesOf(row)) {
        const label = theme ? theme + ' value' : 'value';
        if (!v || !colorToCss(v) || v.charAt(0) === '{') return 'The ' + label + ' is not a color, such as #2D6CDF or red.';
        if (takenBy(row.name, theme)) return row.name + (theme ? ' already has a ' + theme + ' value' : ' is already a resource') + '.';
      }
      return '';
    };
    const autoName = (v) => {
      const base = colorWord(colorToCss(v)) + (st.kind === 'brush' ? 'Brush' : 'Color');
      let n = base, i = 2;
      while (st.rows.some((o) => o.name === n) || takenBy(n, '')) n = base + i++;
      return n;
    };
    const stage = (row) => {
      const p = problemFor(row);
      if (p) return p;
      st.rows.push(row);
      return '';
    };
    const render = () => {
      list.textContent = '';
      if (!st.rows.length) list.appendChild(el('div', 'bk-empty', 'No ' + Title.toLowerCase() + ' yet. Add the first one above.'));
      st.rows.forEach((r, i) => {
        const row = el('div', 'bk-row');
        row.setAttribute('role', 'listitem');
        const chip = el('span', 'bk-chip');
        const vals = valuesOf(r).map(([, v]) => colorToCss(v) || 'transparent');
        chip.style.background = vals.length > 1 ? 'linear-gradient(135deg, ' + vals[0] + ' 50%, ' + vals[1] + ' 50%)' : vals[0];
        chip.title = r.mode === 'both' ? 'Light ' + r.light + ', Dark ' + r.dark : r.value;
        row.appendChild(chip);
        const text = el('span', 'bk-textcol');
        text.appendChild(el('span', 'bk-name', r.name));
        text.appendChild(el('span', 'bk-value', r.mode === 'both' ? 'Light ' + r.light + '  ·  Dark ' + r.dark : r.value));
        row.appendChild(text);
        row.appendChild(el('span', 'bk-badge' + (r.mode === 'both' ? ' both' : ''), r.mode === 'both' ? 'Light + Dark' : 'Always'));
        const edit = el('button', 'bk-edit');
        edit.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
        edit.title = 'Edit ' + r.name;
        edit.type = 'button';
        edit.setAttribute('aria-label', 'Edit ' + r.name);
        edit.addEventListener('click', () => {
          st.rows.splice(i, 1);
          st.mode = r.mode;
          nameInput.value = r.name;
          if (r.mode === 'both') { light.set(r.light); dark.set(r.dark); } else always.set(r.value);
          fields();
          render();
          nameInput.focus();
        });
        const del = el('button', 'bk-del');
        del.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';
        del.type = 'button';
        del.title = 'Remove ' + r.name + ' from the list';
        del.setAttribute('aria-label', 'Remove ' + r.name);
        del.addEventListener('click', () => { st.rows.splice(i, 1); render(); });
        const actions = el('span', 'bk-actions');
        actions.appendChild(edit);
        actions.appendChild(del);
        row.appendChild(actions);
        list.appendChild(row);
      });
      const n = st.rows.reduce((a, r) => a + valuesOf(r).length, 0);
      summary.textContent = st.rows.length ? st.rows.length + (st.rows.length === 1 ? ' ' + word : ' ' + Title.toLowerCase()) + ' on the list' : 'The list is empty';
      create.textContent = 'Create';
      create.disabled = n === 0;
    };
    const add = () => {
      warn.textContent = '';
      const row = st.mode === 'both'
        ? { name: nameInput.value.trim(), mode: 'both', light: light.get(), dark: dark.get() }
        : { name: nameInput.value.trim(), mode: 'always', value: always.get() };
      if (!row.name) {
        const first = row.mode === 'both' ? row.light : row.value;
        if (first && colorToCss(first)) row.name = autoName(first);
      }
      const p = stage(row);
      if (p) { warn.textContent = p; return; }
      nameInput.value = '';
      always.set(''); light.set(''); dark.set('');
      render();
      nameInput.focus();
    };
    addBtn.addEventListener('click', add);
    for (const i of [nameInput, always.input, light.input, dark.input]) i.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
    addPasted.addEventListener('click', () => {
      warn.textContent = '';
      const skipped = [];
      for (const r of parseBulkList(area.value, st.kind, '')) {
        if (r.problem) { skipped.push(r.name || r.value); continue; }
        const p = stage({ name: r.name, mode: 'always', value: r.value });
        if (p) skipped.push(r.name);
      }
      area.value = '';
      if (skipped.length) warn.textContent = 'Skipped ' + skipped.join(', ') + '.';
      render();
    });
    create.addEventListener('click', () => {
      const items = [];
      for (const r of st.rows) for (const [theme, v] of valuesOf(r)) items.push(theme ? { name: r.name, value: v, theme } : { name: r.name, value: v });
      if (!items.length) return;
      bridge.send({ type: 'addResources', kind: st.kind, items });
      if (opts.prop && st.apply && st.rows[0] && (opts.paths || []).length) setProps(opts.paths, { [opts.prop]: '{DynamicResource ' + st.rows[0].name + '}' });
      closeBulkDialog();
    });
    fields();
    // a value brought from a property starts on the list, named after its colour
    if (opts.value && colorToCss(opts.value)) {
      let base = suggestResourceName('brush', opts.value, opts.prop), name = base, i = 2;
      while (takenBy(name, '') || st.rows.some((r) => r.name === name)) name = base + i++;
      stage({ name, mode: 'always', value: opts.value });
    }
    render();
    document.getElementById('app').appendChild(wrap);
    nameInput.focus();
  }

  /** "Back" in a step opened from the New resource gallery: closes the step and shows the gallery again. */
  function backToResources(closeStep) {
    const b = el('button', 'rd-back');
    b.type = 'button';
    b.title = 'Back to New resource';
    b.setAttribute('aria-label', 'Back to New resource');
    b.addEventListener('click', () => { closeStep(); openResourceDialog({}); });
    return b;
  }
  function closeResourceDialog() {
    closeColorPicker();
    const w = document.querySelector('.res-dialog-wrap');
    if (w) w.remove();
  }

  /** "New control class": a class that derives from a control and raises pointer events, written as a .cs file. */
  const CTL_BASES = [
    ['Control', 'The base for a custom control with its own drawing.'],
    ['Border', 'One child with a background and a border.'],
    ['ContentControl', 'One piece of content, such as text or another control.'],
    ['Button', 'A button, with Click and the default button behaviour.'],
  ];
  const CTL_EVENTS = [
    ['hover', 'Hover (enter and leave)', 'HoverChanged(bool)'],
    ['pressed', 'Pressed', 'Pressed(PointerPressedEventArgs)'],
    ['released', 'Released', 'Released(PointerReleasedEventArgs)'],
    ['tapped', 'Tapped', 'Tapped(TappedEventArgs)'],
  ];
  function buildControlClassCreator() {
    const form = el('div', 'side-form ctl-create');
    form.hidden = true;
    const head = el('div', 'ctl-head', 'New control class');
    const name = el('input', 'pg-input');
    name.type = 'text';
    name.placeholder = 'Class name, for example HoverCard';
    const check = el('div', 'ctl-check');
    const fp = folderPicker('(project folder)', '');
    const base = el('select', 'pg-input');
    for (const [v] of CTL_BASES) { const o = el('option', '', v); o.value = v; base.appendChild(o); }
    const baseHint = el('div', 'ctl-hint');
    const events = el('div', 'ctl-events');
    const boxes = [];
    for (const [id, label, sig] of CTL_EVENTS) {
      const card = el('label', 'ctl-event');
      const box = el('input');
      box.type = 'checkbox';
      box.dataset.id = id;
      box.addEventListener('change', () => { card.classList.toggle('on', box.checked); preview(); });
      const text = el('span', 'ctl-event-text');
      text.appendChild(el('span', 'ctl-event-name', label));
      text.appendChild(el('span', 'ctl-event-sig', sig));
      card.appendChild(box);
      card.appendChild(text);
      events.appendChild(card);
      boxes.push(box);
    }
    const summary = el('div', 'ctl-preview');
    const go = el('button', 'pg-btn ctl-go', 'Create class');
    go.disabled = true;
    const msg = el('div', 'bd-note');
    const chosen = () => boxes.filter((b) => b.checked).map((b) => b.dataset.id);
    const validName = () => !csNameProblem(name.value) && !/^(Control|Border|Button|ContentControl|Window|Page)$/.test(name.value.trim());
    function preview() {
      const n = name.value.trim();
      const ok = validName();
      name.classList.toggle('bad', n !== '' && !ok);
      check.textContent = n === '' ? 'Pick a name, such as HoverCard.' : ok ? 'Good name.' : n + ' is not a valid class name.';
      check.classList.toggle('ok', ok);
      const count = chosen().length;
      baseHint.textContent = CTL_BASES.find((b) => b[0] === base.value)[1];
      summary.textContent = 'public class ' + (ok ? n : 'Name') + ' : ' + base.value + ' with ' + (count ? count + ' event' + (count === 1 ? '' : 's') : 'no events');
      go.disabled = !ok || !!fp.problem();
    }
    fp.onChange(preview);
    name.addEventListener('input', preview);
    base.addEventListener('change', preview);
    go.addEventListener('click', () => {
      bridge.send({ type: 'addControlClass', name: name.value.trim(), base: base.value, events: chosen(), folder: fp.value() });
      name.value = '';
      boxes.forEach((b) => { b.checked = false; b.closest('.ctl-event').classList.remove('on'); });
      form.hidden = true;
      preview();
    });
    const cancel = el('button', 'pg-btn', 'Cancel');
    cancel.addEventListener('click', () => { form.hidden = true; });
    const actions = el('div', 'ctl-actions');
    actions.appendChild(cancel);
    actions.appendChild(go);
    for (const n of [head, name, check, fp.wrap, base, baseHint, events, summary, actions, msg]) form.appendChild(n);
    form.dataset.ready = '1';
    $('#code-list').before(form);
    preview();
  }

  function openControlClass() {
    setSide('code');
    const form = document.querySelector('#side-code .ctl-create');
    if (!form) return;
    form.hidden = false;
    const name = form.querySelector('input');
    if (name) name.focus();
  }

  function refreshSide() {
    buildCodePanel();
    buildResourcesPanel();
  }

  // accent: a "#rrggbb" color from the host, or undefined to keep the default blue
  function applyAccent(color) {
    const root = document.documentElement;
    if (!/^#[0-9a-f]{6}$/i.test(color || '')) {
      root.style.removeProperty('--ui-accent');
      root.style.removeProperty('--ui-accent-hover');
      root.style.removeProperty('--ui-accent-ink');
      for (const k of ['--user-accent', '--user-accent-hover', '--user-accent-ink']) root.style.removeProperty(k);
      return;
    }
    const n = parseInt(color.slice(1), 16);
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    // readable text on the accent: dark ink on light accents, white on dark ones
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    const mix = (c) => Math.round(c + (255 - c) * 0.25).toString(16).padStart(2, '0');
    root.style.setProperty('--ui-accent', color);
    root.style.setProperty('--ui-accent-hover', '#' + mix(r) + mix(g) + mix(b));
    root.style.setProperty('--ui-accent-ink', lum > 0.6 ? '#0b1a2e' : '#ffffff');
    // the warm theme defines its tokens on body, so the choice reaches it through these
    root.style.setProperty('--user-accent', color);
    root.style.setProperty('--user-accent-hover', root.style.getPropertyValue('--ui-accent-hover'));
    root.style.setProperty('--user-accent-ink', lum > 0.6 ? '#0b1a2e' : '#ffffff');
  }
  function init(catalog, gridSize) {
    S.catalog = catalog;
    useDesignData(catalog.design || {});
    S.gridSizeCfg = gridSize || 8;
    S.gridSize = S.gridSizeCfg;
    catalog.namedColors.forEach((c) => { const o = el('option'); o.value = c; $('#named-colors').appendChild(o); });
    catalog.fontFamilies.forEach((c) => { const o = el('option'); o.value = c; $('#font-families').appendChild(o); });
    catalog.fontSizes.forEach((c) => { const o = el('option'); o.value = c; $('#font-sizes').appendChild(o); });
    buildToolbox();
    setSide('toolbox');
    S.sideQuery = { code: '', res: '' };
    $('#code-search').addEventListener('input', (e) => { S.sideQuery.code = e.target.value; applySideFilter('code'); });
    $('#res-search').addEventListener('input', (e) => { S.sideQuery.res = e.target.value; applySideFilter('res'); });
    buildResourceCreator();
    buildControlClassCreator();
    refreshSide();
  }

  bridge.onMessage((msg) => {
    switch (msg.type) {
      case 'init': init(msg.catalog, msg.gridSize); break;
      case 'doc': onDoc(msg); refreshSide(); drawClassDialog(); break;
      case 'projectControls':
        S.projectControls = Array.isArray(msg.items) ? msg.items : [];
        if (S.catalog) buildToolbox();
        {
          const trees = msg.trees && typeof msg.trees === 'object' ? msg.trees : {};
          if (JSON.stringify(trees) !== JSON.stringify(S.ctlTrees || {})) { S.ctlTrees = trees; if (S.tree && surfaceInner) renderSurface(); }
        }
        break;
      case 'formModels':
        S.formModels = Array.isArray(msg.items) ? msg.items : [];
        if (S.formRefresh) S.formRefresh();
        else if (S.wantModels && S.selection.length === 1) { S.propsSig = null; refreshProps(); }
        break;
      case 'icons':
        S.icons = Array.isArray(msg.items) ? msg.items : [];
        S.iconIndex = null;
        if (S.iconRefresh) S.iconRefresh();
        break;
      case 'resources': {
        S.resources = msg.items || [];
        S.propsSig = null;
        // styles paint the canvas, so it is redrawn with the new rules
        if (S.tree && surfaceInner) {
          const scroll = canvasWrap ? [canvasWrap.scrollLeft, canvasWrap.scrollTop] : [0, 0];
          renderSurface();
          if (canvasWrap) { canvasWrap.scrollLeft = scroll[0]; canvasWrap.scrollTop = scroll[1]; }
        }
        refreshProps();
        refreshSide();
        drawClassDialog();
        // the counts of the states come from the component's styles
        if (S.comp) buildCompBar();
        break;
      }
      case 'pages': S.pages = { current: msg.current, items: msg.items, project: msg.project || '' }; buildPageBar(); break;
      case 'listItemTypes': S.projectEnums = msg.enums || []; S.listResources = msg.lists || []; S.itemTypes = Object.fromEntries((msg.items || []).map((t) => [t.name, t])); S.propsSig = null; if (S.tree) renderSurface(); refreshProps(); break;
      case 'bindables': S.bindables = msg.info; S.propsSig = null; buildFields(); refreshProps(); refreshSide(); break;
      case 'toast': toast(msg.message); break;
      case 'projectClasses':
        S.projectClasses = Array.isArray(msg.items) ? msg.items : [];
        refreshSide();
        break;
      case 'projectFolders':
        S.projectFolders = Array.isArray(msg.items) ? msg.items : [''];
        S.rootNs = msg.root || '';
        break;
      case 'projectFonts':
        loadProjectFonts(msg.items);
        if (S.tree && surfaceInner && document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (S.tree && surfaceInner) renderSurface(); });
        break;
      case 'systemFonts':
        S.systemFonts = Array.isArray(msg.items) ? msg.items : [];
        break;
      case 'fontImported': {
        const d = document.querySelector('.fonts-dialog');
        if (d) d.dispatchEvent(new CustomEvent('font-imported', { detail: msg.items || [] }));
        // a font loaded from a font menu is picked straight away
        if (S.fontPickCb) { const cb = S.fontPickCb; S.fontPickCb = null; if ((msg.items || []).length) cb(msg.items[0].value); }
        break;
      }
      case 'accent': applyAccent(msg.color); break;
      case 'selectPath': setSelection(msg.paths || [], { silent: true }); break;
      case 'compOpenClass':
        if (S.comp) openClassDialog({ type: msg.ctlType, cls: msg.cls, path: findByPath(S.tree, msg.path) ? msg.path : null, compSource: S.comp.source });
        break;
      case 'compStateAdded':
        S.compView = 'design';
        if (S.comp && (S.comp.states || []).some((s) => s.pc === msg.pc)) compSetRec(msg.pc);
        else S.compPendingRec = msg.pc;
        break;
      default: break;
    }
  });

  buildShell();
  bridge.send({ type: 'ready' });

  // test hooks
  window.__designer = { openModelClassDialog, S, transformCss, originCss, effectCss, openFontsDialog, openFontMenu, fontCss, fontResourceName, openSelectMenu, closeSelectMenu, openColorMenu, closeColorMenu, parseBulkList, openBulkDialog, gradientCss, gradientXml, openGradientDialog, renderNode, parseThickness, colorToCss, defsToCss, onDoc, init, findByPath, propsForNode, setSelection, snap, setProps, fitViewboxes, csNameProblem, valueProblemKind };
})();

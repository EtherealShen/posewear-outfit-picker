const MODULE = 'posewearOutfitPicker';
const LOG = '[PoseWear服装库]';
const MODULE_URL = new URL('.', import.meta.url).href;
const CATALOG_URL = new URL('data/anime_catalog.json', MODULE_URL).href;
const KIS_CATALOG_URL = new URL('data/kisegaeningyou.json', MODULE_URL).href;
const POSE_CATALOG_URL = new URL('data/depth_poses.json', MODULE_URL).href;
const DEFAULT_LOCAL_ASSETS = new URL('assets/', MODULE_URL).href;
const PAGE_SIZE = 48;

const DEFAULTS = {
    insertMode: 'wb_req',        // wb_req | zh_kw | zh_only | kw_only | en_only
    closeAfterInject: false,
    showQuickButton: true,
    preferLocalImages: true,
    customImageBase: '',         // 可选：自定义本地图片服务 URL，如 http://127.0.0.1:8787/
};
const REQ_PREFIX = 'Request: 参考';
const REQ_SUFFIX = '的服装描述，并确保人物和对应服装关系不出错。';
const POSE_REQ_PREFIX = 'Request: 参考';
const POSE_REQ_SUFFIX = '的姿势描述，并确保人物动作与视角准确还原。';

const ctx = () => SillyTavern.getContext();
let S;

let activeTab = 'outfit'; // 'outfit' | 'pose'
let catalog = null;
let poseCatalog = null;
let activeCat = '全部';
let searchQuery = '';
let currentPage = 1;

function initSettings() {
    const es = ctx().extensionSettings;
    es[MODULE] = es[MODULE] || {};
    const s = es[MODULE];
    for (const [k, v] of Object.entries(DEFAULTS)) {
        if (s[k] === undefined) s[k] = v;
    }
    S = s;
}
const saveSettings = () => ctx().saveSettingsDebounced?.();

function escapeHtml(s) {
    return String(s ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function notify(msg, type = 'success') {
    if (typeof toastr !== 'undefined' && toastr[type]) {
        toastr[type](msg, 'PoseWear 服装库');
        return;
    }
    let el = document.getElementById('pw-local-toast');
    if (!el) {
        el = document.createElement('div');
        el.id = 'pw-local-toast';
        el.className = 'pw-toast';
        document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(el._timer);
    el._timer = setTimeout(() => el.classList.remove('show'), 2200);
}

function formatInjection(item) {
    const zh = (item.zh || '').trim();
    const kw = (item.kw || '').trim();
    const en = (item.en || '').trim();
    const ti = (item.ti || '').trim();
    if (S.insertMode === 'zh_only') return zh || ti;
    if (S.insertMode === 'kw_only') return kw || en;
    if (S.insertMode === 'en_only') return en || kw;
    const parts = [];
    if (zh) parts.push(`服装描述：${zh}`);
    else if (ti) parts.push(`服装：${ti}`);
    if (kw) parts.push(`服装关键词：${kw}`);
    return parts.join('\n');
}

function injectToInput(item, selectedAngle = null) {
    const ta = document.getElementById('send_textarea');
    if (!ta) {
        notify('未找到输入框 (#send_textarea)', 'error');
        return;
    }
    const cur = ta.value || '';
    const isPose = activeTab === 'pose';

    if (S.insertMode === 'wb_req') {
        const baseCode = (item.id || item.ti || '').trim();
        if (!baseCode) {
            notify('该条目缺少编号关键词', 'warning');
            return;
        }
        const code = (isPose && selectedAngle?.zh) ? `${baseCode}(${selectedAngle.zh})` : baseCode;
        const prefix = isPose ? POSE_REQ_PREFIX : REQ_PREFIX;
        const suffix = isPose ? POSE_REQ_SUFFIX : REQ_SUFFIX;
        const escapedPrefix = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const escapedSuffix = suffix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp(`(${escapedPrefix})([^\\n]*?)(${escapedSuffix})`);
        const m = cur.match(re);
        if (m) {
            const existing = m[2].split('、').map((s) => s.trim()).filter(Boolean);
            if (existing.includes(code)) {
                notify(`「${code}」已经引入过了`, 'info');
                return;
            }
            existing.push(code);
            ta.value = cur.replace(re, `${prefix}${existing.join('、')}${suffix}`);
            ta.dispatchEvent(new Event('input', { bubbles: true }));
            ta.focus();
            try { ta.setSelectionRange(ta.value.length, ta.value.length); } catch { /* ignore */ }
            if (S.closeAfterInject) closeModal();
            notify(`已合并注入：${code}（${item.ti || ''}）`);
            return;
        }
        const line = `${prefix}${code}${suffix}`;
        const sep = cur.trim().length > 0 ? '\n' : '';
        ta.value = cur + sep + line;
        ta.dispatchEvent(new Event('input', { bubbles: true }));
        ta.focus();
        try { ta.setSelectionRange(ta.value.length, ta.value.length); } catch { /* ignore */ }
        if (S.closeAfterInject) closeModal();
        notify(`已注入：${code}（${item.ti || ''}）`);
        return;
    }

    let text = formatInjection(item);
    if (isPose && selectedAngle) {
        text += `\n视角：${selectedAngle.zh}${selectedAngle.en ? ` (${selectedAngle.en})` : ''}`;
    }
    const sep = cur.trim().length > 0 ? '\n' : '';
    ta.value = cur + sep + text;
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    ta.focus();
    try { ta.setSelectionRange(ta.value.length, ta.value.length); } catch { /* ignore */ }
    if (S.closeAfterInject) closeModal();
    notify(`已注入：${item.ti || item.id}`);
}

function resolveImageUrls(item) {
    const encodedLocal = item.img
        ? item.img.split('/').map(encodeURIComponent).join('/')
        : '';
    const base = (S.customImageBase || '').trim()
        ? S.customImageBase.trim().replace(/\/+$/, '') + '/'
        : DEFAULT_LOCAL_ASSETS;
    const localUrl = encodedLocal ? base + encodedLocal : '';
    const remoteUrl = item.url || '';

    if (S.preferLocalImages && localUrl) {
        return { primary: localUrl, fallback: remoteUrl };
    }
    return { primary: remoteUrl || localUrl, fallback: localUrl };
}

function activeCatalogData() {
    return activeTab === 'pose' ? poseCatalog : catalog;
}

function getFilteredItems() {
    const data = activeCatalogData();
    if (!data) return [];
    const q = searchQuery.trim().toLowerCase();
    return data.items.filter((it) => {
        if (activeCat !== '全部' && it.cat !== activeCat) return false;
        if (!q) return true;
        return (
            (it.ti && it.ti.toLowerCase().includes(q)) ||
            (it.zh && it.zh.toLowerCase().includes(q)) ||
            (it.kw && it.kw.toLowerCase().includes(q)) ||
            (it.en && it.en.toLowerCase().includes(q)) ||
            (it.id && it.id.toLowerCase().includes(q)) ||
            (it.sub && it.sub.toLowerCase().includes(q))
        );
    });
}

function renderCategories(modal) {
    const box = modal.querySelector('.pw-cats');
    const data = activeCatalogData();
    if (!box || !data) return;
    box.innerHTML = '';

    const allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = 'pw-cat-btn' + (activeCat === '全部' ? ' active' : '');
    allBtn.textContent = `全部 (${data.total})`;
    allBtn.addEventListener('click', () => {
        activeCat = '全部';
        currentPage = 1;
        renderCategories(modal);
        renderGrid(modal);
    });
    box.appendChild(allBtn);

    for (const c of data.categories) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'pw-cat-btn' + (activeCat === c.name ? ' active' : '');
        btn.textContent = `${c.name} (${c.count})`;
        btn.addEventListener('click', () => {
            activeCat = c.name;
            currentPage = 1;
            renderCategories(modal);
            renderGrid(modal);
        });
        box.appendChild(btn);
    }
}

function renderGrid(modal) {
    const grid = modal.querySelector('.pw-grid');
    const stat = modal.querySelector('.pw-stat');
    const pageInfo = modal.querySelector('.pw-page-info');
    const prevBtn = modal.querySelector('.pw-prev');
    const nextBtn = modal.querySelector('.pw-next');
    const body = modal.querySelector('.pw-body');

    const items = getFilteredItems();
    const totalPages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
    if (currentPage > totalPages) currentPage = totalPages;

    const start = (currentPage - 1) * PAGE_SIZE;
    const slice = items.slice(start, start + PAGE_SIZE);

    grid.innerHTML = '';
    for (const it of slice) {
        const card = document.createElement('div');
        card.className = 'pw-card';
        const isPose = activeTab === 'pose' && Array.isArray(it.angles) && it.angles.length > 0;
        let angleIdx = 0;
        const curImgObj = isPose ? it.angles[0] : it;
        const { primary, fallback } = resolveImageUrls(curImgObj);

        card.title = `${it.ti}\n${it.zh}\n${it.en || it.kw || ''}`;
        card.innerHTML = `
          <div class="pw-thumb-wrap">
            <img loading="lazy" referrerpolicy="no-referrer" alt="${escapeHtml(it.ti || it.id)}" />
            <span class="pw-badge">${escapeHtml(it.cat)}</span>
          </div>
          ${isPose ? '<div class="pw-angle-bar"></div>' : ''}
          <div class="pw-info">
            <div class="pw-card-title">${escapeHtml(it.ti || it.id)}</div>
            <div class="pw-card-desc">${escapeHtml(it.zh || it.kw || '')}</div>
          </div>
        `;
        const img = card.querySelector('img');
        const applyImg = (obj) => {
            const urls = resolveImageUrls(obj);
            delete img.dataset.pwFallbackDone;
            img.src = urls.primary;
            img.onerror = () => {
                if (img.dataset.pwFallbackDone || !urls.fallback || urls.fallback === urls.primary) return;
                img.dataset.pwFallbackDone = '1';
                img.src = urls.fallback;
            };
        };
        applyImg(curImgObj);

        if (isPose) {
            const bar = card.querySelector('.pw-angle-bar');
            it.angles.forEach((ang, idx) => {
                const chip = document.createElement('button');
                chip.type = 'button';
                chip.className = 'pw-angle-chip' + (idx === 0 ? ' active' : '');
                chip.textContent = ang.zh;
                chip.addEventListener('click', (ev) => {
                    ev.stopPropagation();
                    angleIdx = idx;
                    bar.querySelectorAll('.pw-angle-chip').forEach((b, bi) => b.classList.toggle('active', bi === idx));
                    applyImg(ang);
                });
                bar.appendChild(chip);
            });
        }

        card.addEventListener('click', () => injectToInput(it, isPose ? it.angles[angleIdx] : null));
        grid.appendChild(card);
    }

    const unit = activeTab === 'pose' ? '个深度姿势' : '件服装';
    stat.textContent = `当前匹配 ${items.length} ${unit} · 点击卡片即可注入输入框`;
    pageInfo.textContent = `第 ${currentPage} / ${totalPages} 页`;
    prevBtn.disabled = currentPage <= 1;
    nextBtn.disabled = currentPage >= totalPages;
    if (body) body.scrollTop = 0;
}

function ensureModal() {
    let modal = document.getElementById('pw-local-modal');
    if (modal) return modal;

    modal = document.createElement('div');
    modal.id = 'pw-local-modal';
    modal.innerHTML = `
      <div class="pw-dialog" role="dialog" aria-label="PoseWear 动漫服装库">
        <div class="pw-header">
          <div class="pw-title"><i class="fa-solid fa-shirt"></i><span>PoseWear 图库</span></div>
          <div class="pw-tabs">
            <button type="button" class="pw-tab-btn active" data-tab="outfit">👗 动漫服装 (2190)</button>
            <button type="button" class="pw-tab-btn" data-tab="pose">🧍 深度姿势 (288)</button>
          </div>
          <input type="text" class="pw-search" placeholder="搜索名称、中文描述、英文关键词或编号..." />
          <select class="pw-mode-select" title="点击卡片时的注入格式">
            <option value="wb_req">注入：世界书编号模板（可合并）</option>
            <option value="zh_kw">注入：中文描述 + 关键词</option>
            <option value="zh_only">注入：仅中文描述</option>
            <option value="kw_only">注入：仅关键词</option>
            <option value="en_only">注入：仅英文提示词</option>
          </select>
          <button type="button" class="pw-close-btn" title="关闭 (Esc)">×</button>
        </div>
        <div class="pw-cats"></div>
        <div class="pw-body">
          <div class="pw-grid"></div>
        </div>
        <div class="pw-footer">
          <div class="pw-stat">加载中...</div>
          <div class="pw-pager">
            <button type="button" class="pw-prev">上一页</button>
            <span class="pw-page-info">第 1 / 1 页</span>
            <button type="button" class="pw-next">下一页</button>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    modal.querySelectorAll('.pw-tab-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const tab = btn.dataset.tab;
            if (tab === activeTab) return;
            activeTab = tab;
            activeCat = '全部';
            currentPage = 1;
            modal.querySelectorAll('.pw-tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
            if (tab === 'pose' && !poseCatalog) {
                modal.querySelector('.pw-stat').textContent = '正在加载深度姿势库...';
                try {
                    const res = await fetch(POSE_CATALOG_URL);
                    if (!res.ok) throw new Error(`HTTP ${res.status}`);
                    poseCatalog = await res.json();
                } catch (err) {
                    modal.querySelector('.pw-stat').textContent = `加载深度姿势库失败: ${err.message}`;
                    return;
                }
            }
            renderCategories(modal);
            renderGrid(modal);
        });
    });

    modal.querySelector('.pw-close-btn').addEventListener('click', closeModal);
    modal.addEventListener('click', (e) => {
        if (e.target === modal) closeModal();
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && modal.classList.contains('pw-open')) closeModal();
    });

    const searchInput = modal.querySelector('.pw-search');
    let debounce = null;
    searchInput.addEventListener('input', () => {
        clearTimeout(debounce);
        debounce = setTimeout(() => {
            searchQuery = searchInput.value;
            currentPage = 1;
            renderGrid(modal);
        }, 150);
    });

    const modeSel = modal.querySelector('.pw-mode-select');
    modeSel.value = S.insertMode;
    modeSel.addEventListener('change', () => {
        S.insertMode = modeSel.value;
        saveSettings();
        const setSel = document.getElementById('pw_set_mode');
        if (setSel) setSel.value = S.insertMode;
    });

    modal.querySelector('.pw-prev').addEventListener('click', () => {
        if (currentPage > 1) {
            currentPage--;
            renderGrid(modal);
        }
    });
    modal.querySelector('.pw-next').addEventListener('click', () => {
        currentPage++;
        renderGrid(modal);
    });

    return modal;
}

function closeModal() {
    document.getElementById('pw-local-modal')?.classList.remove('pw-open');
}

function normalizeRawAnimeList(rawList) {
    const ASSET_HOST = 'https://pwimg.0vo.pro/';
    const SITE_HOST = 'https://posewear.pages.dev/';
    const catCounts = {};
    const items = rawList.map((it) => {
        const cat = String(it.cat || '未分类').replace(/[\\/:*?"<>|]+/g, '_').trim() || '未分类';
        catCounts[cat] = (catCounts[cat] || 0) + 1;
        const t = it.t || '';
        const m = it.m || '';
        const o = it.o || '';
        const remote = it.ext
            ? (t || m || o)
            : (t ? ASSET_HOST + t.replace(/^\/+/, '') : (m ? SITE_HOST + m.replace(/^\/+/, '') : ''));
        return {
            id: it.id || '',
            cat,
            ti: it.ti || '',
            zh: it.zh || '',
            kw: it.kw || '',
            en: it.en || '',
            img: '',
            url: remote,
        };
    });
    return {
        total: items.length,
        categories: Object.entries(catCounts).map(([name, count]) => ({ name, count })),
        items,
    };
}

async function fetchRemoteKisegaeningyou() {
    // 优先读取随扩展同源分发的 data/kisegaeningyou.json（无跨域限制且带中文名）
    try {
        const localRes = await fetch(KIS_CATALOG_URL);
        if (localRes.ok) {
            const arr = await localRes.json();
            if (Array.isArray(arr) && arr.length) return arr;
        }
    } catch { /* ignore */ }
    return [];
}

async function fetchRemoteAnimeCatalog() {
    const site = 'https://posewear.pages.dev/';
    const homeRes = await fetch(site);
    if (!homeRes.ok) throw new Error(`远端主页加载失败 HTTP ${homeRes.status}`);
    const html = await homeRes.text();
    const appMatch = html.match(/<script\b[^>]*\bsrc=["']((?:\/assets\/app\.[a-f0-9]+|\/?app)\.js)["']/);
    let animeUrl = new URL('anime.json', site).href;
    if (appMatch) {
        const appRes = await fetch(new URL(appMatch[1], site).href);
        if (appRes.ok) {
            const appJs = await appRes.text();
            const jsonMatch = appJs.match(/["']((?:\/assets\/)?anime(?:\.[a-f0-9]+)?\.json)["']/);
            if (jsonMatch) animeUrl = new URL(jsonMatch[1], site).href;
        }
    }
    const [dataRes, kisItems] = await Promise.all([
        fetch(animeUrl),
        fetchRemoteKisegaeningyou().catch(() => []),
    ]);
    if (!dataRes.ok) throw new Error(`远端目录加载失败 HTTP ${dataRes.status}`);
    const raw = await dataRes.json();
    const list = Array.isArray(raw) ? raw : (raw.items || []);
    const base = normalizeRawAnimeList(list);
    if (kisItems.length) {
        base.items = base.items.concat(kisItems);
        base.total = base.items.length;
        base.categories.push({ name: '更衣人偶', count: kisItems.length });
    }
    return base;
}

async function loadCatalog(modal) {
    const stat = modal.querySelector('.pw-stat');
    // 1. 优先尝试本地 data/anime_catalog.json
    try {
        const res = await fetch(CATALOG_URL);
        if (res.ok) return await res.json();
    } catch { /* fallback to remote */ }

    // 2. 兜底：从 PoseWear + 更衣人偶线上自动拉取全部服装目录
    if (stat) stat.textContent = '本地目录未配置，正在从线上自动拉取 2190 套服装目录...';
    return await fetchRemoteAnimeCatalog();
}

async function openModal() {
    const modal = ensureModal();
    modal.classList.add('pw-open');
    if (!catalog) {
        try {
            catalog = await loadCatalog(modal);
            renderCategories(modal);
            renderGrid(modal);
        } catch (err) {
            modal.querySelector('.pw-stat').textContent = `加载服装索引失败: ${err.message}`;
        }
    }
}

/* ---------------- 扩展设置抽屉与入口 ---------------- */

function settingsHtml() {
    return `
<div class="pw-settings">
  <div class="inline-drawer">
    <div class="inline-drawer-toggle inline-drawer-header">
      <b>PoseWear 动漫服装库 · 快捷注入</b>
      <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
    </div>
    <div class="inline-drawer-content">
      <div class="flex-container">
        <div id="pw_open_btn" class="menu_button"><i class="fa-solid fa-shirt"></i> 打开服装库 (2190)</div>
      </div>
      <label class="flex-container" style="margin-top:8px;align-items:center;gap:8px;">
        <span>默认注入格式</span>
        <select id="pw_set_mode" class="text_pole" style="flex:1;">
          <option value="wb_req">世界书编号模板（可合并）</option>
          <option value="zh_kw">中文描述 + 关键词</option>
          <option value="zh_only">仅中文描述</option>
          <option value="kw_only">仅关键词</option>
          <option value="en_only">仅英文提示词</option>
        </select>
      </label>
      <label class="checkbox_label"><input type="checkbox" id="pw_set_close"> 注入后自动关闭面板</label>
      <label class="checkbox_label"><input type="checkbox" id="pw_set_quick"> 在输入框旁显示快捷按钮</label>
      <label class="checkbox_label"><input type="checkbox" id="pw_set_local"> 优先加载本地 assets/ 图片（缺失时自动回退在线图）</label>
      <label class="flex-container" style="margin-top:6px;flex-direction:column;gap:4px;">
        <span>自定义本地图片基址（可选，留空默认使用插件内 assets/）</span>
        <input id="pw_set_base" class="text_pole" placeholder="例如 http://127.0.0.1:8787/" />
      </label>
    </div>
  </div>
</div>`;
}

function bindSettings() {
    document.getElementById('pw_open_btn')?.addEventListener('click', openModal);

    const modeSel = document.getElementById('pw_set_mode');
    if (modeSel) {
        modeSel.value = S.insertMode;
        modeSel.addEventListener('change', () => {
            S.insertMode = modeSel.value;
            saveSettings();
            const mSel = document.querySelector('#pw-local-modal .pw-mode-select');
            if (mSel) mSel.value = S.insertMode;
        });
    }

    const bindChk = (id, key, after) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.checked = !!S[key];
        el.addEventListener('change', () => {
            S[key] = el.checked;
            saveSettings();
            after?.();
        });
    };
    bindChk('pw_set_close', 'closeAfterInject');
    bindChk('pw_set_quick', 'showQuickButton', updateQuickButton);
    bindChk('pw_set_local', 'preferLocalImages');

    const baseInput = document.getElementById('pw_set_base');
    if (baseInput) {
        baseInput.value = S.customImageBase || '';
        baseInput.addEventListener('input', () => {
            S.customImageBase = baseInput.value.trim();
            saveSettings();
        });
    }
}

function addMenuEntries() {
    const menu = document.getElementById('extensionsMenu');
    if (menu && !document.getElementById('pw_menu_btn')) {
        const item = document.createElement('div');
        item.id = 'pw_menu_btn';
        item.className = 'list-group-item flex-container flexGap5 interactable';
        item.tabIndex = 0;
        item.innerHTML = '<div class="fa-solid fa-shirt extensionsMenuExtensionButton"></div><span>动漫服装库 (2190)</span>';
        item.addEventListener('click', () => openModal());
        menu.appendChild(item);
    }
    updateQuickButton();
}

function updateQuickButton() {
    let btn = document.getElementById('pw_quick_btn');
    if (!S.showQuickButton) { btn?.remove(); return; }
    if (btn) return;
    const form = document.getElementById('leftSendForm');
    if (!form) return;
    btn = document.createElement('div');
    btn.id = 'pw_quick_btn';
    btn.className = 'fa-solid fa-shirt interactable';
    btn.title = 'PoseWear 动漫服装库';
    btn.tabIndex = 0;
    btn.addEventListener('click', () => openModal());
    form.appendChild(btn);
}

/* ---------------- 启动 ---------------- */

jQuery(async () => {
    try {
        initSettings();
        const host = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
        host?.insertAdjacentHTML('beforeend', settingsHtml());
        if (host) bindSettings();
        addMenuEntries();

        const { eventSource, event_types } = ctx();
        eventSource?.on?.(event_types?.APP_READY, addMenuEntries);
        console.log(LOG, '已加载');
    } catch (e) {
        console.error(LOG, '初始化失败', e);
    }
});

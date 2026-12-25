'use strict';

const telemetryChannels = [
    ['speed', 'سرعت', 'km/h', 1], ['delta', 'اختلاف زمان', 's', 0],
    ['throttle', 'گاز', '%', 2], ['brake', 'ترمز', '', 3],
    ['gear', 'دنده', '', 4], ['rpm', 'دور موتور', 'rpm', 5],
    ['wing', 'وضعیت بال عقب', 'کد', 6],
];

document.querySelectorAll('.hlt').forEach(root => {
    const catalog = JSON.parse(root.dataset.catalog);
    const query = new URLSearchParams(location.search);
    const palette = ['#ff637d', '#62dcfa', '#ffd477', '#a895ff', '#65e7a5', '#ff9ed7',
        '#ff9d68', '#97b7ff', '#cde879', '#30d8c6', '#ffb1a1', '#dde5f3'];
    const patterns = [[], [7, 3], [2, 3], [10, 3, 2, 3], [5, 4], [12, 4],
        [3, 5], [12, 3, 4, 3], [8, 5], [1, 4], [10, 3, 1, 3, 1, 3], [15, 4]];
    const traceColor = index => palette[index] ?? `hsl(${(index * 137.508) % 360}, 80%, 71%)`;
    const capacity = () => Math.max(palette.length, Object.keys(active?.drivers || {}).length) +
        entries.filter(entry => entry.session !== selectedSession).length;
    const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
    const $ = selector => root.querySelector(selector);
    const create = (tag, content = '', className = '') => {
        const node = document.createElement(tag);
        node.className = className;
        node.textContent = content;
        return node;
    };

    root.classList.add('hlt-studio');
    root.innerHTML = `
        <header class="hlt-workbench-head">
            <h1>مقایسهٔ دورها</h1>
        </header>
        <div class="hlt-setup-grid">
        <aside class="hlt-workspace hlt-save-sidebar" aria-label="مقایسه‌های ذخیره‌شده">
            <div class="hlt-section-heading"><h2>مقایسه‌های من</h2></div>
            <button type="button" class="hlt-fetch" data-save-open disabled>ذخیرهٔ مقایسه</button>
            <div class="hlt-saved-list" data-saved-sidebar></div>
            <p data-saved-note role="status"></p>
        </aside>
        <div class="hlt-setup-main">
        <section class="hlt-workspace hlt-session-picker" aria-label="انتخاب جلسه">
        <div class="hlt-section-heading"><h2>جلسه</h2><p class="hlt-availability" data-availability></p></div>
        <div class="hlt-session-filters">
            <label>فصل <select data-season></select></label>
            <div class="hlt-session-type"><span id="session-type-label">نوع جلسه</span><div class="hlt-session-kinds" role="group" aria-labelledby="session-type-label">
                <button type="button" data-kind="" aria-pressed="true">همه</button>
                <button type="button" data-kind="qualifying" aria-pressed="false">تعیین خط</button>
                <button type="button" data-kind="race" aria-pressed="false">مسابقه</button>
                <button type="button" data-kind="practice" aria-pressed="false">تمرین</button>
                <button type="button" data-kind="sprint" aria-pressed="false">اسپرینت</button>
            </div></div>
        </div>
        <div class="hlt-session-fields">
            <label>جست‌وجوی جلسه <input type="search" data-search-session placeholder="پیست یا گرندپری"></label>
            <label>جلسه <select data-session></select></label>
        </div>
        <div class="hlt-error" data-error hidden role="status">
            <div><strong data-error-title></strong><p data-error-detail></p><small data-retry-in hidden></small></div>
            <div class="hlt-error-actions">
                <button type="button" data-retry>تلاش دوباره</button>
                <button type="button" data-open-token hidden>توکن OpenF1</button>
            </div>
        </div>
        </section>
        <section class="hlt-workspace hlt-lap-picker" data-lap-picker aria-label="انتخاب دورها" hidden>
        <div class="hlt-section-heading"><div><h2>دورهای انتخابی</h2><p data-active-session></p></div><span data-count></span></div>
        <div class="hlt-pick-actions hlt-lap-tools">
            <button type="button" class="hlt-add" data-add aria-haspopup="dialog">+ انتخاب راننده و دور</button>
            <button type="button" data-cross-open>+ دور از جلسهٔ دیگر</button>
            <label>انتخاب سریع
                <select data-top aria-label="انتخاب سریع سریع‌ترین رانندگان">
                    <option value="">سریع‌ترین رانندگان</option>
                    <option value="2">۲ راننده</option><option value="3">۳ راننده</option>
                    <option value="4">۴ راننده</option><option value="6">۶ راننده</option>
                    <option value="8">۸ راننده</option><option value="12">۱۲ راننده</option>
                    <option value="all">همهٔ رانندگان دارای دور</option>
                </select>
            </label>
            <button type="button" class="hlt-fetch" data-fetch disabled>دریافت و نمایش دورها</button>
        </div>
        <details class="hlt-filters" data-filters hidden>
            <summary>فیلتر دورها</summary>
            <div><label>لاستیک <select data-compound></select></label>
            <label><span>شرایط پیست <span class="hlt-estimate" title="از پیام‌های کنترل مسابقه برآورد می‌شود">برآوردی</span></span><select data-flag><option value="">همهٔ دورها</option>
            <option value="green">پرچم سبز</option><option value="restricted">پرچم یا محدودیت</option></select></label>
            <p data-filter-note role="status"></p></div>
        </details>
        <div class="hlt-picks" data-picks></div>
        <p class="hlt-status" role="status"></p>
        </section>
        </div>
        </div>
        <dialog class="hlt-loading" data-loading aria-labelledby="load-title" aria-describedby="load-info" hidden>
            <div class="hlt-load-head">
                <span class="hlt-spinner" aria-hidden="true"></span>
                <div><h3 id="load-title" data-load-title>دریافت تله‌متری</h3><p id="load-info" data-load-info aria-live="polite"></p></div>
                <span class="hlt-load-percent" data-load-percent aria-hidden="true"></span>
            </div>
            <progress class="hlt-load-progress" data-load-progress aria-label="پیشرفت دریافت داده"></progress>
            <div class="hlt-load-actions"><button type="button" data-cancel autofocus>لغو</button></div>
        </dialog>
        <div class="hlt-dashboard" data-dashboard hidden>
            <aside class="hlt-side">
                <section class="hlt-panel hlt-circuit">
                    <div class="hlt-card-title"><h3>نقشهٔ پیست</h3><span class="hlt-estimate" title="موقعیت‌ها از نمونه‌های GPS بازسازی شده‌اند">تقریبی</span></div>
                    <canvas data-map aria-label="نقشهٔ پیست و موقعیت نشانگر"></canvas>
                    <div class="hlt-corner-buttons" data-corner-buttons aria-label="انتخاب پیچ"></div>
                    <p data-map-note></p>
                </section>
                <section class="hlt-panel">
                    <h3>زمان دور و سکتورها</h3>
                    <div class="hlt-table-wrap"><table>
                        <thead><tr><th scope="col">دور</th><th scope="col">لاستیک</th><th scope="col">زمان</th><th scope="col">S1</th><th scope="col">S2</th><th scope="col">S3</th><th scope="col" title="اختلاف زمان کل دور">Δ (s)</th></tr></thead>
                        <tbody data-sectors></tbody>
                    </table></div>
                    <p data-reference></p>
                </section>
            </aside>
            <div class="hlt-board">
                <p class="hlt-layout" data-layout hidden role="status"></p>
                <div class="hlt-legend" data-legend aria-label="نمایش دورها در نمودار"></div>
                <div class="hlt-panel hlt-controls">
                    <div class="hlt-export-row">
                        <label>دور مرجع <select data-baseline></select></label>
                        <button type="button" data-export="csv">خروجی CSV</button>
                        <button type="button" data-export="png">تصویر PNG</button>
                    </div>
                    <div class="hlt-tool-row">
                        <button type="button" data-zoom="in" aria-label="زوم بیشتر" title="Ctrl + +" aria-keyshortcuts="Control+Plus Control+Equal">+</button>
                        <button type="button" data-zoom="out" aria-label="زوم کمتر" title="Ctrl + −" aria-keyshortcuts="Control+Minus">−</button>
                        <button type="button" data-pan="-1" aria-label="جابجایی زوم به ابتدای دور">←</button>
                        <button type="button" data-pan="1" aria-label="جابجایی زوم به انتهای دور">→</button>
                        <button type="button" data-reset>کل دور</button>
                        <button type="button" data-play aria-pressed="false">پخش نشانگر</button>
                        <label class="hlt-axis">سرعت پخش <select data-rate>
                            <option value="1">1×</option><option value="2">2×</option>
                            <option value="4" selected>4×</option><option value="8">8×</option>
                        </select></label>
                        <label class="hlt-axis">واحد محور <select data-axis>
                            <option value="percent">درصد دور</option><option value="seconds">ثانیه</option>
                        </select></label>
                        <output data-domain dir="ltr"></output>
                    </div>
                    <label class="hlt-cursor">موقعیت در دور <input data-cursor type="range" min="0" max="300" value="0"><output data-position dir="ltr"></output></label>
                </div>
                <fieldset class="hlt-metrics"><legend>نمودارهای قابل‌نمایش</legend><div data-toggles></div></fieldset>
                <div data-graphs class="hlt-graphs-stack"></div>
            </div>
        </div>
        <details class="hlt-panel hlt-session-view" data-corner-panel hidden>
            <summary>اختلاف زمان در پیچ‌ها <span class="hlt-estimate">تقریبی</span></summary>
            <p>اختلاف زمان هر بخش نسبت به دور مرجع، بر حسب ثانیه. برای زوم روی شمارهٔ پیچ بزن.</p>
            <div class="hlt-table-wrap"><table><thead data-corner-head></thead><tbody data-corner-table></tbody></table></div>
        </details>
        <details class="hlt-panel hlt-session-view" data-pace hidden>
            <summary>ریتم مسابقه و افت تایر</summary>
            <div class="hlt-find"><label>رانندهٔ اول <select data-pace-first></select></label>
            <label>رانندهٔ دوم <select data-pace-second></select></label>
            <label>محور افقی <select data-pace-axis><option value="number">شمارهٔ دور</option><option value="age">عمر لاستیک</option></select></label></div>
            <canvas data-pace-chart aria-label="نمودار مقایسهٔ زمان دور و عمر تایر"></canvas>
            <p data-pace-note></p>
            <div class="hlt-table-wrap"><table><thead><tr><th>راننده</th><th>استینت</th><th>لاستیک</th><th>دورها</th><th>میانگین</th><th>تغییر ثانیه در هر دور <span class="hlt-estimate">برآورد</span></th></tr></thead>
            <tbody data-pace-table></tbody></table></div>
        </details>
        <details class="hlt-panel hlt-session-view" data-analysis hidden>
            <summary>زمان دورها در این جلسه</summary>
            <label>راننده <select data-trend-driver></select></label>
            <canvas data-trend aria-label="نمودار زمان دورهای راننده"></canvas>
            <div class="hlt-table-wrap"><table>
                <thead><tr><th scope="col">دور</th><th scope="col">لاستیک</th><th scope="col">زمان</th></tr></thead>
                <tbody data-lap-table></tbody>
            </table></div>
        </details>
        <dialog class="hlt-dialog hlt-chooser" data-chooser aria-labelledby="chooser-title">
            <header class="hlt-chooser-head">
                <div><h3 id="chooser-title" data-chooser-title></h3><p data-chooser-session></p></div>
                <form method="dialog"><button aria-label="بستن">×</button></form>
            </header>
            <div class="hlt-chooser-tools">
                <label data-chooser-cross hidden>جلسهٔ دیگر از همین پیست <select data-cross-session></select></label>
                <label data-chooser-driver-tools hidden>جست‌وجوی راننده <input type="search" data-search-driver placeholder="نام، کد، شماره یا تیم راننده" autocomplete="off"></label>
                <div data-chooser-lap-tools class="hlt-chooser-lap-tools" hidden>
                    <button type="button" data-chooser-back>تغییر راننده</button>
                    <label>لاستیک <select data-chooser-tyre></select></label>
                </div>
            </div>
            <p class="hlt-chooser-note" data-chooser-note role="status" hidden></p>
            <div class="hlt-chooser-list" data-chooser-list></div>
        </dialog>
        <dialog class="hlt-dialog" data-library-dialog aria-labelledby="library-title">
            <form method="dialog"><button aria-label="بستن">×</button></form>
            <h3 id="library-title">ذخیرهٔ مقایسه</h3>
            <label>نام مقایسه <input data-save-name maxlength="80" placeholder="مثلاً تعیین خط ابوظبی"></label>
            <button type="button" class="hlt-fetch" data-save>ذخیرهٔ مقایسهٔ فعلی</button>
            <p data-library-note role="status"></p>
        </dialog>
        <div class="hlt-saved-menu" data-saved-menu role="menu" aria-label="گزینه‌های مقایسه" hidden>
            <button type="button" data-saved-delete role="menuitem">حذف مقایسه</button>
        </div>
        <dialog class="hlt-dialog" data-delete-dialog aria-labelledby="delete-title" aria-describedby="delete-message">
            <h3 id="delete-title">حذف مقایسه</h3>
            <p id="delete-message" data-delete-message></p>
            <div class="hlt-delete-actions">
                <button type="button" data-delete-cancel autofocus>انصراف</button>
                <button type="button" data-delete-confirm>حذف</button>
            </div>
        </dialog>
        <dialog class="hlt-dialog" data-token-dialog aria-labelledby="token-title">
            <form method="dialog"><button aria-label="بستن">×</button></form>
            <h3 id="token-title">اتصال OpenF1</h3>
            <p>اگر اشتراک OpenF1 داری، توکن دسترسی معتبرت را وارد کن. توکن تا زمان بستن برنامه استفاده می‌شود.</p>
            <label>توکن دسترسی <input type="password" dir="ltr" data-token maxlength="3000" autocomplete="off"></label>
            <p data-token-note role="status"></p>
            <button type="button" class="hlt-fetch" data-token-save>اتصال و تلاش دوباره</button>
            <button type="button" data-token-clear>اتصال بدون توکن</button>
        </dialog>
        <p class="hlt-source">منبع داده <a data-source href="https://openf1.org/">OpenF1</a> است. اختلاف زمان بر اساس تخمین موقعیت در طول دور محاسبه می‌شود.</p>`;

    const session = $('[data-session]');
    let selectedSession = '';
    const kindButtons = [...root.querySelectorAll('[data-kind]')];
    let sessionType = '';
    const axis = $('[data-axis]');
    const indicator = $('[data-cursor]');
    const status = $('.hlt-status');
    const retry = $('[data-retry]');
    const errorPanel = $('[data-error]');
    const lapPicker = $('[data-lap-picker]');
    const fetchButton = $('[data-fetch]');
    const progress = $('[data-load-progress]');
    const loading = $('[data-loading]');
    const dashboard = $('[data-dashboard]');
    const analysis = $('[data-analysis]');
    const map = $('[data-map]');
    const trend = $('[data-trend]');
    const trendDriver = $('[data-trend-driver]');
    const picked = $('[data-picks]');
    const graphHost = $('[data-graphs]');
    const add = $('[data-add]');
    const top = $('[data-top]');
    const baseline = $('[data-baseline]');
    const season = $('[data-season]');
    const selectedMetrics = new Set((query.get('charts') ?? 'speed,delta,throttle,brake,gear,rpm')
        .split(',').filter(key => telemetryChannels.some(item => item[0] === key)));
    const channels = new Map();
    const requests = new Map();
    const manifests = new Map();
    const tracks = new Map();
    const muted = new Set();
    const layoutBySession = new Map();
    let batch = null;
    let mapTask = null;
    let retryTimer;
    let retryAction;
    let flags = {};
    let flagEpoch = 0;
    let active = null;
    let entries = [];
    let plotted = [];
    let comparisons = [];
    let series = new Map();
    let base = 0;
    let epoch = 0;
    let frame = 0;
    let playback = 0;
    let playing = false;
    let domain = [0, 300];
    let drag = null;
    let mapPoints = [];
    let mapPending = false;
    let position = 0;
    let reference = query.get('ref') || '';

    const lapKey = entry => entry.driver + '-' + entry.lap;
    const entryKey = entry => entry.session + ':' + lapKey(entry);
    const isVisible = entry => !muted.has(entryKey(entry));
    const entryLabel = entry => entry.driver + ' #' + entry.lap +
        (entries.some(item => item.session !== selectedSession) ? ' · ' + (catalog[entry.session]?.year ?? '') +
         ' ' + (names[catalog[entry.session]?.session] || catalog[entry.session]?.session || '') : '');
    const post = async (route, data) => {
        const response = await fetch(route, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(data)});
        if (!response.ok) throw Error('Request failed');
        return response.json();
    };

    async function manifest(id, task, trackProgress = false) {
        if (!manifests.has(id)) {
            const meta = catalog[id];
            if (!meta) throw Error('Session unavailable');
            if (!meta.manifest) {
                manifests.set(id, meta);
                return meta;
            }
            const signal = task?.controller.signal;
            let tracking = trackProgress;
            const timer = tracking ? setInterval(async () => {
                try {
                    const data = await fromJson(meta.manifest.replace(/session\.json$/, 'progress.json'), {signal});
                    if (tracking && batch === task && data.completed > task.completed) {
                        setLoadProgress(task, Math.min(data.completed, 2), sessionLoadNotes[Math.min(data.completed, 2)]);
                    }
                } catch {
                    // The manifest request reports connection failures.
                }
            }, 300) : null;
            try {
                const route = task ? meta.manifest + '?batch=' + task.token : meta.manifest;
                manifests.set(id, await fromJson(route, {signal}));
            } finally {
                tracking = false;
                clearInterval(timer);
            }
        }
        return manifests.get(id);
    }

    function remember() {
        if (!active) return;
        const url = new URL(location.href);
        url.search = new URLSearchParams({
            session: selectedSession, laps: entries.filter(entry => entry.session === selectedSession).map(lapKey).join(','),
            charts: [...selectedMetrics].join(','),
            axis: axis.value, ref: reference, type: sessionType, season: season.value,
        });
        history.replaceState(null, '', url);
    }

    function options(select, values, selected) {
        select.replaceChildren(...values.map(([key, label]) => new Option(label, key)));
        if (values.some(([key]) => String(key) === String(selected))) select.value = String(selected);
    }

    function lapTime(seconds) {
        const ms = Math.round(seconds * 1000);
        return Math.floor(ms / 60000) + ':' + ((ms % 60000) / 1000).toFixed(3).padStart(6, '0');
    }

    async function fromJson(url, options) {
        const response = await fetch(url, options).catch(error => {
            if (error.name === 'AbortError') throw error;
            throw Object.assign(new Error('Connection lost'), {code: 'connection'});
        });
        if (!response.ok) {
            const payload = await response.json().catch(() => ({}));
            const error = new Error('Data unavailable');
            error.code = payload.error || 'connection';
            error.retryAfter = payload.retryAfter;
            throw error;
        }
        return response.json();
    }

    function clearError() {
        clearInterval(retryTimer);
        retryAction = null;
        errorPanel.hidden = true;
    }

    function showError(code, scope, action, delay = 0) {
        clearError();
        const messages = {
            'live-restricted': ['دسترسی OpenF1 موقتاً محدود است',
                'حین برگزاری یک جلسهٔ زنده، OpenF1 دسترسی عمومی به جلسات قبلی را هم محدود کرده است.'],
            unauthorized: ['دسترسی OpenF1 تأیید نشد',
                'توکن جدید را وارد کن یا برای استفاده از دسترسی عمومی، اتصال بدون توکن را انتخاب کن.'],
            'rate-limit': ['تعداد درخواست‌ها به سقف رسید', 'کمی بعد دوباره برای دریافت داده اقدام می‌کنیم.'],
            unavailable: scope === 'laps'
                ? ['تله‌متری این دورها موجود نیست', 'یک دور دیگر از همان راننده را انتخاب کن.']
                : ['دور قابل‌مقایسه‌ای برای این جلسه پیدا نشد', 'جلسهٔ دیگری را از فهرست انتخاب کن.'],
            canceled: ['دریافت متوقف شد', 'هر وقت خواستی دوباره دریافت را شروع کن.'],
            connection: ['ارتباط با منبع داده برقرار نشد', 'اینترنت را بررسی کن و دوباره تلاش کن.'],
        };
        const [title, detail] = messages[code] || messages.connection;
        $('[data-error-title]').textContent = title;
        $('[data-error-detail]').textContent = detail;
        $('[data-open-token]').hidden = !['live-restricted', 'unauthorized'].includes(code);
        retryAction = action;
        errorPanel.hidden = false;
        const clock = $('[data-retry-in]');
        clock.hidden = !delay;
        if (delay) {
            const expires = Date.now() + delay * 1000;
            const tick = () => {
                const seconds = Math.max(0, Math.ceil((expires - Date.now()) / 1000));
                clock.textContent = 'تلاش خودکار بعدی در ' + seconds.toLocaleString('fa-IR') + ' ثانیه';
                if (!seconds) runRetry();
            };
            retryTimer = setInterval(tick, 1000);
            tick();
        }
    }

    function runRetry() {
        const action = retryAction;
        clearError();
        action?.();
    }

    const tyreNames = {SOFT:'سافت', MEDIUM:'مدیوم', HARD:'هارد', INTERMEDIATE:'اینترمدیت', WET:'وت'};

    function tyreName(compound) {
        return tyreNames[compound] || 'نامشخص';
    }

    function tyreChip(compound) {
        const badge = create('span', tyreName(compound), 'hlt-tyre');
        badge.dataset.compound = tyreNames[compound] ? compound.toLowerCase() : 'unknown';
        return badge;
    }

    function lapInfo(entry) {
        return manifests.get(entry.session)?.drivers[entry.driver]?.find(item => Number(item.number) === Number(entry.lap));
    }

    function lapChoices(id, driver) {
        const laps = manifests.get(id)?.drivers[driver] || [];
        if (id !== selectedSession) return laps;
        const compound = $('[data-compound]').value, flag = $('[data-flag]').value;
        return laps.filter(lap => (!compound || lap.compound === compound) &&
            (!flag || (lap.flag || flags[driver + '-' + lap.number + '.json']) === flag));
    }

    function driverOptions(showPending = true, id = selectedSession) {
        const context = manifests.get(id);
        if (!context) return [];
        const published = Object.keys(context.drivers);
        const all = showPending ? [...new Set([...published, ...Object.keys(context.roster || {})])].sort() : published;
        return all.map(code => {
            const name = context.roster?.[code];
            const label = name && name !== code ? code + ' · ' + name : code;
            return [code, lapChoices(id, code).length ? label : label + ' — دور منطبق ندارد'];
        });
    }

    function pushLap(driver, lap, id = selectedSession) {
        if (entries.length >= 48 || (id === selectedSession && entries.length >= capacity())) return;
        const number = lapChoices(id, driver).find(item => String(item.number) === String(lap))?.number;
        if (number !== undefined && !entries.some(item => entryKey(item) === entryKey({session: id, driver, lap: number})))
            entries.push({session: id, driver, lap: number});
    }

    function renderPickers() {
        picked.replaceChildren(...entries.map((entry, index) => {
            const card = create('div', '', 'hlt-pick');
            const slot = plotted.findIndex(item => entryKey(item) === entryKey(entry));
            card.style.setProperty('--lap-color', slot >= 0 ? traceColor(slot) : plotted.length ? '#8996a2' : traceColor(index));
            if (entry.session !== selectedSession) card.append(create('p', sessionLabel(entry.session), 'hlt-pick-session'));
            const driver = create('div', '', 'hlt-pick-value');
            const lap = create('div', '', 'hlt-pick-value');
            driver.dataset.pickDriver = '';
            lap.dataset.pickLap = '';
            driver.append(create('small', 'راننده'), create('span', driverName(entry.session, entry.driver)));
            lap.append(create('small', 'دور'), create('span', 'دور ' + entry.lap.toLocaleString('fa-IR')));
            const tyre = create('div', '', 'hlt-pick-tyre');
            tyre.append(tyreChip(lapInfo(entry)?.compound));
            card.append(driver, lap, tyre);
            const remove = create('button', '×');
            remove.type = 'button';
            remove.setAttribute('aria-label', 'حذف دور ' + (index + 1));
            remove.addEventListener('click', () => {
                entries.splice(index, 1);
                renderPickers();
                add.focus();
                selectionChanged();
            });
            card.append(remove);
            return card;
        }));
        const lapCount = active ? Object.keys(active.drivers).reduce((total, driver) =>
            total + lapChoices(selectedSession, driver).length, 0) : 0;
        const primaryCount = new Set(entries.filter(entry => entry.session === selectedSession).map(lapKey)).size;
        add.disabled = !active || entries.length >= Math.min(48, capacity()) || primaryCount >= lapCount;
        top.disabled = !active;
        fetchButton.disabled = !entries.length;
        fetchButton.hidden = !entries.some(entry => manifests.get(entry.session)?.onDemand);
        const available = active ? Object.keys(active.drivers).filter(driver => lapChoices(selectedSession, driver).length).length : 0;
        for (const item of top.options) item.disabled = Number(item.value) > available;
        $('[data-count]').textContent = active ? entries.length.toLocaleString('fa-IR') + ' دور انتخاب شده' : '';
        $('[data-active-session]').textContent = active ? sessionLabel(selectedSession) : '';
        lapPicker.hidden = !active;
        $('[data-save-open]').disabled = !entries.length;
        $('[data-cross-open]').disabled = !active;
    }

    function buildSeries() {
        const fastest = comparisons.reduce((best, lap, i) =>
            isVisible(plotted[i]) && (!isVisible(plotted[best]) || lap.samples[300][0] < comparisons[best].samples[300][0]) ? i : best, 0);
        const requested = reference ? plotted.findIndex(entry => reference === entryKey(entry) || reference === lapKey(entry)) : -1;
        base = requested >= 0 ? requested : fastest;
        reference = requested >= 0 ? reference : '';
        options(baseline, [['', 'سریع‌ترین دورِ نمایان'], ...plotted.map(entry => [entryKey(entry), entryLabel(entry)])],
                requested >= 0 ? entryKey(plotted[requested]) : '');
        updateLayouts();
        series = new Map(telemetryChannels.map(([key, , , col]) => [key, comparisons.map((lap, slot) =>
            lap.samples.map((sample, i) => key === 'delta'
                ? layoutAllows(plotted[base].session, plotted[slot].session)
                    ? sample[0] - comparisons[base].samples[i][0] : null
                : sample[col] ?? null))]));
        renderSectors();
        renderLegend();
        renderCorners();
        remember();
    }

    const loadNumber = new Intl.NumberFormat('fa-IR');
    const loadPercent = new Intl.NumberFormat('fa-IR', {style: 'percent'});
    const sessionLoadNotes = ['در حال دریافت فهرست رانندگان…', 'در حال دریافت اطلاعات لاستیک…', 'در حال دریافت زمان دورها…'];

    function setLoadProgress(task, completed, message) {
        if (batch !== task) return;
        task.completed = completed;
        progress.value = completed;
        $('[data-load-percent]').textContent = loadPercent.format(completed / task.total);
        if (message) $('[data-load-info]').textContent = message;
    }

    function beginLoad(title, message, total, onCancel) {
        const task = {token: crypto.randomUUID(), controller: new AbortController(), total, onCancel};
        batch = task;
        $('[data-load-title]').textContent = title;
        progress.max = total;
        setLoadProgress(task, 0, message);
        loading.hidden = false;
        if (!loading.open) loading.showModal();
        return task;
    }

    function dismissLoad(task) {
        if (batch !== task) return;
        batch = null;
        loading.close();
        loading.hidden = true;
    }

    function cancelLoad(user = false) {
        if (!batch) return;
        const task = batch;
        dismissLoad(task);
        if (!task.onCancel) ++epoch;
        task.controller.abort();
        post('cancel', {token: task.token}).catch(() => {});
        if (user) {
            if (task.onCancel) { task.onCancel(); return; }
            status.textContent = '';
            fetchButton.disabled = !entries.length;
            showError('canceled', task.data ? 'laps' : 'session', task.data ? loadLaps : selectSession);
        }
    }

    function cancelTrack() {
        if (!mapTask) return;
        mapTask.controller.abort();
        post('cancel', {token: mapTask.token}).catch(() => {});
        mapTask = null;
        mapPending = false;
    }

    async function loadLaps() {
        if (!entries.length) return;
        cancelLoad();
        cancelTrack();
        const current = ++epoch;
        const total = entries.length;
        const task = beginLoad('دریافت تله‌متری', 'در حال آماده‌کردن دورهای انتخاب‌شده', total);
        task.data = true;
        let completed = 0;
        const failures = [];
        const errors = [];
        status.textContent = '';
        fetchButton.disabled = true;
        clearError();
        stopPlayback();
        dashboard.hidden = true;
        try {
            const chosen = [...entries];
            const selected = Array(total).fill(null);
            let next = 0;
            async function worker() {
                while (next < total && !task.controller.signal.aborted) {
                    const index = next++;
                    const entry = chosen[index];
                    const url = manifests.get(entry.session).url + '/' + lapKey(entry) + '.json';
                    try {
                        const memory = requests.has(url);
                        const queryString = url.startsWith('online/') ? '?batch=' + task.token : '';
                        const item = memory ? await requests.get(url) :
                            await fromJson(url + queryString, {signal: task.controller.signal});
                        if (item.samples?.length !== 301 || item.sectors?.length !== 3) throw Error('Incomplete lap');
                        if (task.controller.signal.aborted) return;
                        selected[index] = item;
                        if (!memory) {
                            requests.set(url, Promise.resolve(item));
                            if (requests.size > 48) requests.delete(requests.keys().next().value);
                        }
                    } catch (error) {
                        if (task.controller.signal.aborted) return;
                        failures.push(entryLabel(entry));
                        errors.push(error);
                    }
                    if (epoch === current) {
                        completed++;
                        setLoadProgress(task, completed, loadNumber.format(completed) + ' از ' + loadNumber.format(total) + ' دور بررسی شد');
                    }
                }
            }
            await Promise.all(Array.from({length: Math.min(4, total)}, worker));
            if (epoch !== current) return;
            if (!selected.some(Boolean)) throw errors.find(error => error.code === 'live-restricted') ||
                errors.find(error => error.code === 'rate-limit') || errors[0];
            plotted = chosen.filter((_, index) => selected[index]);
            renderPickers();
            if (plotted.every(entry => muted.has(entryKey(entry)))) muted.delete(entryKey(plotted[0]));
            comparisons = selected.filter(Boolean);
            buildSeries();
            const wing = channels.get('wing');
            wing.toggle.hidden = !series.get('wing').some(values => values.some(Number.isFinite));
            const confirmed = Object.keys(active.roster || {}).length || Object.keys(active.drivers).length;
            status.textContent = failures.length
                ? 'دورهای دریافت‌شده نمایش داده شدند. دریافت این دورها ممکن نشد: ' + failures.join('، ')
                : comparisons.length + ' دور آماده · ' + confirmed + ' راننده در جلسه';
            dashboard.hidden = false;
            const transient = errors.find(error => error.retryAfter || error.code === 'connection');
            if (transient) showError(transient.code, 'laps', loadLaps, transient.retryAfter || 30);
            loadTrack(current, task);
            syncPanels();
            draw();
        } catch (error) {
            if (epoch !== current) return;
            dashboard.hidden = true;
            showError(error?.code || 'unavailable', 'laps', loadLaps, error?.retryAfter || (error?.code === 'connection' ? 30 : 0));
        } finally {
            if (epoch === current) {
                dismissLoad(task);
                fetchButton.disabled = false;
            }
        }
    }

    async function loadTrack(current, task) {
        mapPending = true;
        mapTask = task;
        const representatives = new Map([[plotted[base].session, plotted[base]]]);
        for (const entry of plotted) if (!representatives.has(entry.session)) representatives.set(entry.session, entry);
        await Promise.all([...representatives].map(async ([id, entry]) => {
            if (tracks.get(id)?.corners.length) return;
            try {
                const track = await fromJson('maps/' + id + '/' + lapKey(entry) + '.json?batch=' + task.token,
                    {signal: task.controller.signal});
                if (epoch === current && track.points?.length) tracks.set(id, track);
            } catch {
                // Chart data is independent of map availability.
            }
        }));
        if (epoch === current) {
            mapPending = false;
            buildSeries();
            draw();
            if (mapTask === task) mapTask = null;
        }
    }

    function selectionChanged() {
        cancelLoad();
        cancelTrack();
        if (entries.length && !entries.some(entry => manifests.get(entry.session)?.onDemand)) return loadLaps();
        ++epoch;
        mapPending = false;
        stopPlayback();
        dashboard.hidden = true;
        clearError();
        fetchButton.disabled = !entries.length;
        $('[data-corner-panel]').hidden = true;
        status.textContent = entries.length ? 'دورها را انتخاب کن و «دریافت و نمایش دورها» را بزن.' :
            'برای شروع، «انتخاب راننده و دور» را بزن.';
        remember();
    }

    async function selectSession(params = new URLSearchParams(), workspace = null, autoCompare = false) {
        cancelLoad();
        cancelTrack();
        clearError();
        const id = selectedSession;
        const current = ++epoch;
        stopPlayback();
        active = null;
        entries = [];
        plotted = [];
        comparisons = [];
        muted.clear();
        renderPickers();
        dashboard.hidden = analysis.hidden = $('[data-corner-panel]').hidden = $('[data-pace]').hidden =
            $('[data-filters]').hidden = true;
        mapPending = false;
        status.textContent = '';
        const saved = Array.isArray(workspace?.entries) ? workspace.entries.slice(0, 48) : [];
        const keys = [...new Set(saved.map(item => item.session))].filter(key => key !== id && sameCircuit(id, key));
        const task = beginLoad('آماده‌سازی جلسه', sessionLoadNotes[0], 3 + keys.length);
        domain = [0, 300];
        position = 0;
        try {
            const meta = catalog[id];
            const loaded = await manifest(id, task, true);
            if (epoch !== current) return;
            const driverCount = Object.keys(loaded.drivers || {}).length;
            if (!driverCount) throw Error('Incomplete session');
            active = loaded;
            if (loaded.track?.length && !tracks.has(id)) tracks.set(id, {points: loaded.track, corners: loaded.corners || [],
                complete: !loaded.onDemand && loaded.corners?.length > 0});
            configureFilters();
            setLoadProgress(task, 3, keys.length ? 'در حال آماده‌سازی جلسه‌های مرتبط…' : 'جلسه آماده شد.');
            reference = params.get('ref') || '';
            const address = (params.get('laps') || '').split(',').map(value => value.split('-')).filter(pair => pair.length === 2 && /^[A-Z]{3}$/.test(pair[0]) && /^\d+$/.test(pair[1])).slice(0, capacity());
            if (workspace) {
                await Promise.allSettled(keys.map(async key => {
                    try { await manifest(key, task); }
                    finally { setLoadProgress(task, task.completed + 1); }
                }));
                if (epoch !== current) return;
                for (const entry of saved) if (entry.session === id || keys.includes(entry.session))
                    pushLap(entry.driver, entry.lap, entry.session);
                for (const key of workspace.muted || []) muted.add(key);
            } else {
                for (const [driver, lap] of address) pushLap(driver, lap);
                if (autoCompare && !entries.length) chooseFastest(2);
            }
            const zoom = params.get('zoom')?.match(/^(\d{1,3})-(\d{1,3})$/);
            if (zoom) setDomain(Number(zoom[1]), Number(zoom[2]));
            const requested = Number(params.get('at') || domain[0]);
            if (Number.isFinite(requested)) setPosition(clamp(requested, domain[0], domain[1]));
            const source = $('[data-source]');
            source.textContent = meta.source || 'OpenF1';
            source.href = meta.source === 'FastF1' ? 'https://docs.fastf1.dev/' : 'https://openf1.org/';
            renderPickers();
            options(trendDriver, driverOptions(false), entries[0]?.driver);
            analysis.hidden = $('[data-filters]').hidden = $('[data-pace]').hidden = false;
            configurePace();
            if (analysis.open) updateTrend();
            dismissLoad(task);
            if ((workspace || autoCompare) && entries.length) loadLaps();
            else selectionChanged();
        } catch (error) {
            if (epoch !== current) return;
            dismissLoad(task);
            const retry = error.retryAfter || (autoCompare && error.code === 'connection' ? 30 : 0);
            showError(error.code || 'unavailable', 'session', () => selectSession(params, workspace, autoCompare), retry);
        }
    }

    function renderSectors() {
        const fastest = [0, 1, 2].map(index => Math.min(...comparisons.map(lap => lap.sectors[index]).filter(Number.isFinite)));
        $('[data-sectors]').replaceChildren(...comparisons.map((lap, i) => {
            const row = create('tr');
            const label = create('th', entryLabel(plotted[i]));
            label.scope = 'row';
            label.style.color = traceColor(i);
            const tyre = create('td');
            tyre.append(tyreChip(lapInfo(plotted[i])?.compound));
            row.append(label, tyre, create('td', lapTime(lap.samples[300][0])));
            lap.sectors.forEach((time, index) => {
                const cell = create('td', Number.isFinite(time) ? time.toFixed(3) : '—', time === fastest[index] ? 'hlt-best' : '');
                if (!Number.isFinite(time)) cell.title = 'زمان معتبر برای این سکتور موجود نیست';
                row.append(cell);
            });
            const delta = lap.samples[300][0] - comparisons[base].samples[300][0];
            row.append(create('td', layoutAllows(plotted[base].session, plotted[i].session) ? signed(delta) : '—',
                i === base ? 'hlt-best' : ''));
            row.hidden = !isVisible(plotted[i]);
            return row;
        }));
        $('[data-reference]').textContent = 'دور مرجع: ' + entryLabel(plotted[base]);
    }

    const signed = value => (value > 0 ? '+' : '') + value.toFixed(3);
    const layoutAllows = (a, b) => a === b || layoutBySession.get(b) === 'matching';

    function updateLayouts() {
        layoutBySession.clear();
        const referenceSession = plotted[base].session;
        const others = [...new Set(plotted.map(entry => entry.session))].filter(id => id !== referenceSession);
        for (const id of others) layoutBySession.set(id, telemetryAnalysis.layoutDifference(tracks.get(referenceSession), tracks.get(id)));
        const layout = $('[data-layout]');
        layout.hidden = !others.length;
        const distinct = others.filter(id => layoutBySession.get(id) === 'different');
        const unknown = others.filter(id => layoutBySession.get(id) === 'unknown');
        layout.textContent = distinct.length
            ? 'تفاوت احتمالی چیدمان با دور مرجع: ' + distinct.map(sessionLabel).join('، ') + ' · اختلاف زمان این دورها نمایش داده نمی‌شود.'
            : unknown.length ? 'در حال بررسی چیدمان پیست یا نقشهٔ یکی از جلسات در دسترس نیست. اختلاف زمان بین این جلسات نمایش داده نمی‌شود.'
            : 'چیدمان‌ها از نظر شکل مسیر سازگارند. هم‌ترازی بر اساس درصد تخمینی مسافت دور است.';
        layout.dataset.level = distinct.length ? 'warn' : '';
    }

    function renderLegend() {
        $('[data-legend]').replaceChildren(...plotted.map((entry, i) => {
            const button = create('button', entryLabel(entry), 'hlt-legend-button');
            button.type = 'button';
            button.style.setProperty('--trace', traceColor(i));
            button.setAttribute('aria-pressed', String(isVisible(entry)));
            button.addEventListener('click', () => {
                const key = entryKey(entry);
                if (muted.has(key)) muted.delete(key);
                else if (plotted.filter(isVisible).length > 1) muted.add(key);
                else return;
                buildSeries();
                draw();
                $('[data-legend]').children[i].focus();
            });
            return button;
        }));
    }

    function zoomCorner(corner) {
        stopPlayback();
        const margin = Math.max(0, Math.ceil((8 - (corner.to - corner.from)) / 2));
        setDomain(corner.from - margin, corner.to + margin);
        setPosition(corner.index);
        for (const button of $('[data-corner-buttons]').children)
            button.setAttribute('aria-pressed', String(button.dataset.corner === corner.label));
    }

    function cornerButton(corner) {
        const button = create('button', corner.label);
        button.type = 'button';
        button.dataset.corner = corner.label;
        button.setAttribute('aria-pressed', 'false');
        button.setAttribute('aria-label', 'زوم روی پیچ ' + corner.label);
        button.addEventListener('click', () => zoomCorner(corner));
        return button;
    }

    function renderCorners() {
        const refSession = plotted[base].session;
        const ranges = telemetryAnalysis.cornerRanges(tracks.get(refSession)?.corners || []);
        $('[data-corner-buttons]').replaceChildren(...ranges.map(cornerButton));
        const panel = $('[data-corner-panel]');
        panel.hidden = !ranges.length;
        if (!ranges.length) return;
        const visible = plotted.map((entry, index) => ({entry, index})).filter(item => isVisible(item.entry));
        const header = create('tr');
        header.append(create('th', 'پیچ'), ...visible.map(({entry}) => create('th', entryLabel(entry))));
        $('[data-corner-head]').replaceChildren(header);
        const allRanges = new Map([...tracks].map(([id, track]) => [id, telemetryAnalysis.cornerRanges(track.corners)]));
        $('[data-corner-table]').replaceChildren(...ranges.map(corner => {
            const row = create('tr');
            const heading = create('th');
            heading.append(cornerButton(corner));
            row.append(heading);
            const ref = comparisons[base].samples;
            const referenceTime = ref[corner.to][0] - ref[corner.from][0];
            for (const {entry, index} of visible) {
                const range = allRanges.get(entry.session)?.find(item => item.label === corner.label);
                if (!range || !layoutAllows(refSession, entry.session)) { row.append(create('td', '—')); continue; }
                const lap = comparisons[index].samples;
                const gap = lap[range.to][0] - lap[range.from][0] - referenceTime;
                row.append(create('td', signed(gap), gap < -.0005 ? 'hlt-best' : gap > .0005 ? 'hlt-time-loss' : ''));
            }
            return row;
        }));
    }

    function surface(canvas) {
        const box = canvas.getBoundingClientRect();
        const w = box.width, h = box.height;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        if (canvas.width !== Math.round(w * dpr)) canvas.width = Math.round(w * dpr);
        if (canvas.height !== Math.round(h * dpr)) canvas.height = Math.round(h * dpr);
        const context = canvas.getContext('2d');
        context.setTransform(dpr, 0, 0, dpr, 0, 0);
        context.clearRect(0, 0, w, h);
        context.font = '12px system-ui';
        return { context, w, h };
    }

    function drawChart(channel) {
        if (channel.panel.hidden) return;
        const { key, canvas, values, unit } = channel;
        const { context: ctx, w, h } = surface(canvas);
        if (w < 90 || h < 40) return;
        const [lo, hi] = domain;
        const lines = series.get(key);
        const visible = lines.flatMap((line, i) => isVisible(plotted[i]) ? line.slice(lo, hi + 1).filter(Number.isFinite) : []);
        if (!visible.length) {
            values.replaceChildren(create('p', 'مقدار قابل نمایش در این بازه در دسترس نیست.', 'hlt-readout-empty'));
            return;
        }
        const left = 55, right = w - 17, top = 15, bottom = h - 28;
        const start = axisValue(lo), span = axisValue(hi) - start;
        const x = index => left + (right - left) * (axisValue(index) - start) / (span || 1);
        let min = Math.min(...visible), max = Math.max(...visible);
        if (key === 'brake') { min = 0; max = 1; }
        if (key === 'throttle') { min = 0; max = 100; }
        if (key === 'delta') { min = Math.min(0, min); max = Math.max(0, max); }
        if (min === max) { min -= 1; max += 1; }
        const y = value => bottom - (bottom - top) * (value - min) / (max - min);
        const ticks = key === 'brake' ? 1 : 4;
        for (let i = 0; i <= ticks; i++) {
            const v = min + (max - min) * i / ticks;
            const yy = y(v);
            ctx.strokeStyle = '#2d3b50';
            ctx.beginPath(); ctx.moveTo(left, yy); ctx.lineTo(right, yy); ctx.stroke();
            ctx.fillStyle = '#bcc9db'; ctx.textAlign = 'right';
            ctx.fillText(key === 'brake' ? telemetryLocale.translate(i ? 'روشن' : 'خاموش') : v.toFixed(key === 'delta' ? 2 : 0), left - 8, yy + 4);
        }
        for (let i = 0; i <= 4; i++) {
            const tick = start + span * i / 4;
            const xx = left + (right - left) * i / 4;
            ctx.strokeStyle = '#233144';
            ctx.beginPath(); ctx.moveTo(xx, top); ctx.lineTo(xx, bottom); ctx.stroke();
            ctx.fillStyle = '#bcc9db'; ctx.textAlign = i === 4 ? 'right' : i === 0 ? 'left' : 'center';
            ctx.fillText(tickLabel(tick), xx, h - 9);
        }
        lines.forEach((line, i) => {
            if (!isVisible(plotted[i])) return;
            ctx.strokeStyle = traceColor(i); ctx.lineWidth = i === base && key === 'delta' ? 1.6 : 2.2; ctx.setLineDash(patterns[i % patterns.length]);
            ctx.beginPath();
            let previous = null;
            for (let index = lo; index <= hi; index++) {
                const value = line[index];
                if (!Number.isFinite(value)) { previous = null; continue; }
                if (previous === null) ctx.moveTo(x(index), y(value));
                else {
                    if (['brake','gear','wing'].includes(key)) ctx.lineTo(x(index), y(previous));
                    ctx.lineTo(x(index), y(value));
                }
                previous = value;
            }
            ctx.stroke();
        });
        ctx.setLineDash([]);
        if (drag) {
            ctx.fillStyle = '#69dbfb33';
            const a = Math.min(drag.start, drag.end), b = Math.max(drag.start, drag.end);
            ctx.fillRect(x(a), top, x(b) - x(a), bottom - top);
        }
        const marker = x(position);
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(marker, top); ctx.lineTo(marker, bottom); ctx.stroke();
        values.replaceChildren(...lines.flatMap((line, i) => {
            if (!isVisible(plotted[i])) return [];
            const reading = line[position];
            const label = !Number.isFinite(reading) ? '—' : key === 'brake' ? (reading ? 'روشن' : 'خاموش') :
                reading.toFixed(key === 'delta' ? 3 : key === 'speed' ? 1 : 0);
            const entry = plotted[i];
            const item = create('div', '', 'hlt-reading');
            item.style.setProperty('--trace', traceColor(i));
            const name = create('bdi', entryLabel(entry), 'hlt-reading-name');
            const value = create('bdi', label, 'hlt-reading-value');
            const result = create('span', '', 'hlt-reading-result');
            result.append(value);
            if (unit && Number.isFinite(reading)) result.append(create('small', unit, 'hlt-reading-unit'));
            item.append(name, result);
            return [item];
        }));
    }

    function drawMap() {
        const {context: ctx, w, h} = surface(map);
        const refSession = plotted[base].session;
        const track = tracks.get(refSession);
        const points = track?.points;
        mapPoints = [];
        if (points?.length !== 301) {
            $('[data-map-note]').textContent = mapPending ? 'در حال دریافت نقشه…' : 'مختصات پیست برای این جلسه در دسترس نیست.';
            return;
        }
        $('[data-map-note]').textContent = track.corners.length
            ? 'برای زوم، یک پیچ از ردیف زیر نقشه انتخاب کن.'
            : 'رنگ مسیر، سریع‌ترین دور را در هر بخش نشان می‌دهد. شمارهٔ پیچ‌ها برای این نقشه در دسترس نیست.';
        const size = Math.max(1, Math.min(w, h) - 22);
        mapPoints = points.map(([x, y]) => [w / 2 + x * size, h / 2 + y * size]);
        ctx.lineCap = 'round';
        const begin = Math.max(0, domain[0]), end = Math.min(300, domain[1]);
        for (let i = 1; i < mapPoints.length; i++) {
            const before = Math.max(0, i - 3), after = Math.min(300, i + 3);
            const times = comparisons.map((lap, index) => isVisible(plotted[index]) && layoutAllows(refSession, plotted[index].session)
                ? lap.samples[after][0] - lap.samples[before][0] : Infinity);
            const winner = times.indexOf(Math.min(...times));
            ctx.strokeStyle = i < begin || i > end ? '#334258' : traceColor(winner);
            ctx.lineWidth = i < begin || i > end ? 3 : 5;
            ctx.beginPath(); ctx.moveTo(...mapPoints[i - 1]); ctx.lineTo(...mapPoints[i]); ctx.stroke();
        }
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.arc(...mapPoints[position], 5.5, 0, Math.PI * 2); ctx.fill();
    }

    function draw() {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
            indicator.min = domain[0];
            indicator.max = domain[1];
            indicator.value = position;
            indicator.setAttribute('aria-valuetext', tickLabel(axisValue(position)));
            $('[data-position]').textContent = tickLabel(axisValue(position));
            $('[data-domain]').textContent = tickLabel(axisValue(domain[0])) + ' – ' + tickLabel(axisValue(domain[1]));
            if (dashboard.hidden || !active || !comparisons.length) return;
            channels.forEach(drawChart);
            drawMap();
        });
    }

    function axisValue(index) {
        return axis.value === 'seconds' && comparisons.length ? comparisons[base].samples[index][0] : index / 3;
    }

    function tickLabel(value) {
        return axis.value === 'seconds' && comparisons.length ? value.toFixed(1) + ' s' : Math.round(value) + '%';
    }

    function nearestTime(seconds) {
        const samples = comparisons[base].samples;
        let lo = 0, hi = samples.length - 1;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (samples[mid][0] < seconds) lo = mid + 1;
            else hi = mid;
        }
        return lo > 0 && Math.abs(samples[lo - 1][0] - seconds) < Math.abs(samples[lo][0] - seconds) ? lo - 1 : lo;
    }

    function setPosition(next) {
        position = clamp(Math.round(next), domain[0], domain[1]);
        draw();
    }

    function setDomain(first, last) {
        const width = clamp(Math.round(last - first), 8, 300);
        const start = clamp(Math.round(first), 0, 300 - width);
        domain = [start, start + width];
        setPosition(position);
    }

    function zoom(factor, center = position) {
        const width = domain[1] - domain[0];
        const fraction = (center - domain[0]) / width;
        const next = clamp(Math.round(width * factor), 8, 300);
        const start = center - next * fraction;
        setDomain(start, start + next);
    }

    function indexAt(event, canvas) {
        const rect = canvas.getBoundingClientRect();
        const fraction = clamp((event.clientX - rect.left - 55) / (rect.width - 72), 0, 1);
        if (axis.value === 'seconds' && comparisons.length) {
            return nearestTime(axisValue(domain[0]) + (axisValue(domain[1]) - axisValue(domain[0])) * fraction);
        }
        return Math.round(domain[0] + (domain[1] - domain[0]) * fraction);
    }

    function attachChart(canvas) {
        canvas.addEventListener('pointerdown', event => {
            if (event.button !== 0) return;
            const index = indexAt(event, canvas);
            setPosition(index);
            if (event.pointerType === 'touch') return;
            drag = {start: index, end: index, x: event.clientX, canvas};
            canvas.setPointerCapture(event.pointerId);
        });
        canvas.addEventListener('pointermove', event => {
            if (event.pointerType === 'touch') return;
            const index = indexAt(event, canvas);
            if (drag?.canvas === canvas) drag.end = index;
            setPosition(index);
        });
        canvas.addEventListener('pointerup', event => {
            if (drag?.canvas !== canvas) return;
            const selection = drag;
            drag = null;
            if (Math.abs(event.clientX - selection.x) > 12) {
                const start = Math.min(selection.start, selection.end);
                const end = Math.max(selection.start, selection.end);
                setDomain(start, end);
            } else draw();
        });
        canvas.addEventListener('pointercancel', () => { drag = null; draw(); });
        canvas.addEventListener('dblclick', () => setDomain(0, 300));
        canvas.addEventListener('wheel', event => {
            if (!event.ctrlKey && !event.metaKey) return;
            event.preventDefault();
            const center = indexAt(event, canvas);
            setPosition(center);
            zoom(event.deltaY < 0 ? .78 : 1.28, center);
        }, {passive: false});
    }

    function syncPanels() {
        channels.forEach(channel => {
            channel.panel.hidden = !selectedMetrics.has(channel.key) || channel.toggle.hidden;
        });
        draw();
    }

    for (const [key, label, unit] of telemetryChannels) {
        const panel = create('section', '', 'hlt-panel hlt-chart');
        const head = create('div', '', 'hlt-chart-head');
        const heading = create('h3', label + (unit ? ' · ' + unit : ''));
        const values = create('div', '', 'hlt-values');
        const canvas = create('canvas');
        canvas.setAttribute('aria-label', 'نمودار ' + label);
        canvas.dataset.chart = key;
        head.append(heading, create('span', key === 'delta' ? 'تقریبی' : 'بازنمونه‌گیری‌شده',
            key === 'delta' ? 'hlt-estimate' : 'hlt-quality'));
        panel.append(head, values, canvas);
        graphHost.append(panel);
        const toggle = create('label', '', 'hlt-toggle');
        const check = create('input');
        check.type = 'checkbox';
        check.checked = selectedMetrics.has(key);
        toggle.append(check, document.createTextNode(label));
        if (key === 'wing') toggle.hidden = true;
        $('[data-toggles]').append(toggle);
        check.addEventListener('change', () => {
            if (check.checked) selectedMetrics.add(key);
            else selectedMetrics.delete(key);
            syncPanels();
            remember();
        });
        channels.set(key, { key, unit, panel, canvas, toggle, values });
        attachChart(canvas);
    }

    function updateTrend() {
        if (!active || !analysis.open) return;
        const driver = trendDriver.value;
        const laps = [...lapChoices(selectedSession, driver)].sort((a,b) => a.number-b.number);
        $('[data-lap-table]').replaceChildren(...laps.map(lap => {
            const tr = create('tr');
            const tyre = create('td');
            tyre.append(tyreChip(lap.compound));
            tr.append(create('td', String(lap.number)), tyre, create('td', lapTime(lap.time)));
            return tr;
        }));
        const {context: ctx, w, h} = surface(trend);
        if (!laps.length || w < 90) return;
        const min = Math.min(...laps.map(lap => lap.time)), max = Math.max(...laps.map(lap => lap.time));
        const x = lap => 54 + (w - 74) * (lap.number - laps[0].number) / Math.max(1, laps.at(-1).number - laps[0].number);
        const y = lap => 18 + (h - 50) * (max - lap.time) / Math.max(.1, max - min);
        ctx.strokeStyle = '#33445b'; ctx.beginPath(); ctx.moveTo(53, 12); ctx.lineTo(53, h - 24); ctx.lineTo(w - 18, h - 24); ctx.stroke();
        ctx.fillStyle = '#c2cfe1';
        ctx.fillText(lapTime(max), 3, 20); ctx.fillText(lapTime(min), 3, h - 29);
        ctx.strokeStyle = '#62dcfa'; ctx.lineWidth = 2.3;
        ctx.beginPath(); laps.forEach((lap, i) => i ? ctx.lineTo(x(lap), y(lap)) : ctx.moveTo(x(lap), y(lap))); ctx.stroke();
        for (const lap of laps) { ctx.fillStyle = '#62dcfa'; ctx.beginPath(); ctx.arc(x(lap), y(lap), 3, 0, Math.PI * 2); ctx.fill(); }
    }

    function configureFilters() {
        flags = {};
        ++flagEpoch;
        const compounds = [...new Set(Object.values(active.drivers).flat().map(lap => lap.compound).filter(Boolean))];
        options($('[data-compound]'), [['', 'همهٔ لاستیک‌ها'], ...compounds.map(compound => [compound, tyreName(compound)])], '');
        const flag = $('[data-flag]');
        flag.value = '';
        flag.disabled = !active.onDemand && !Object.values(active.drivers).flat().some(lap => lap.flag);
        $('[data-filter-note]').textContent = flag.disabled ? 'اطلاعات پرچم برای این فایل موجود نیست.' : '';
    }

    function applyFilters() {
        entries = entries.filter(entry => lapChoices(entry.session, entry.driver).some(lap => lap.number === entry.lap));
        renderPickers();
        updateTrend();
        renderPace();
        selectionChanged();
    }

    $('[data-compound]').addEventListener('change', applyFilters);
    $('[data-flag]').addEventListener('change', async event => {
        const select = event.target;
        const current = ++flagEpoch;
        const note = $('[data-filter-note]');
        if (select.value && active.onDemand && !Object.keys(flags).length) {
            note.textContent = 'در حال دریافت وضعیت پیست…';
            const task = beginLoad('دریافت وضعیت پیست', 'در حال دریافت پیام‌های کنترل مسابقه…', 1, () => {
                ++flagEpoch;
                select.value = '';
                note.textContent = 'دریافت وضعیت پیست لغو شد.';
            });
            try {
                const data = await fromJson(active.url + '/conditions.json?batch=' + task.token, {signal: task.controller.signal});
                if (flagEpoch !== current) return;
                setLoadProgress(task, 1);
                flags = data;
                if (!Object.values(data).some(value => value !== 'unknown')) {
                    select.value = '';
                    note.textContent = 'وضعیت پرچم برای این جلسه تأیید نشده است.';
                } else {
                    note.textContent = 'وضعیت از پیام‌های Race Control استخراج شده است. دورهایی با وضعیت نامشخص در این فیلتر نمی‌آیند.';
                }
            } catch {
                if (flagEpoch !== current) return;
                select.value = '';
                note.textContent = 'وضعیت پیست دریافت نشد.';
            } finally {
                dismissLoad(task);
            }
        }
        if (flagEpoch === current) applyFilters();
    });

    const pace = $('[data-pace]');
    const paceFirst = $('[data-pace-first]');
    const paceSecond = $('[data-pace-second]');
    const paceAxis = $('[data-pace-axis]');

    function configurePace() {
        const drivers = driverOptions(false);
        options(paceFirst, drivers, entries[0]?.driver);
        options(paceSecond, [['', 'بدون رانندهٔ دوم'], ...drivers],
            drivers.find(([code]) => code !== paceFirst.value)?.[0] || '');
        renderPace();
    }

    function renderPace() {
        if (!active || !pace.open) return;
        const keys = [...new Set([paceFirst.value, paceSecond.value].filter(Boolean))];
        const field = paceAxis.value === 'age' ? 'age' : 'number';
        const groups = keys.flatMap((driver, index) => {
            const grouped = new Map();
            for (const lap of [...lapChoices(selectedSession, driver)].sort((a, b) => a.number - b.number)) {
                const key = (lap.stint ?? '?') + ':' + lap.compound;
                if (!grouped.has(key)) grouped.set(key, []);
                grouped.get(key).push(lap);
            }
            return [...grouped.values()].map(laps => ({driver, index, laps}));
        });
        $('[data-pace-table]').replaceChildren(...groups.map(({driver, laps}) => {
            const row = create('tr');
            const mean = laps.reduce((sum, lap) => sum + lap.time, 0) / laps.length;
            const rate = telemetryAnalysis.slope(laps);
            const first = laps[0];
            row.append(...[driver, first.stint ?? '—', tyreName(first.compound),
                String(first.number) + '–' + laps.at(-1).number + ' (' + laps.length + ')',
                lapTime(mean), rate === null ? '—' : signed(rate)].map(value => create('td', String(value))));
            return row;
        }));
        const available = groups.flatMap(group => group.laps.filter(lap => Number.isFinite(lap[field])));
        const {context: ctx, w, h} = surface($('[data-pace-chart]'));
        $('[data-pace-note]').textContent = available.length
            ? 'شیب هر استینت از دورهای موجود برآورد می‌شود و اثر سوخت، ترافیک و شرایط مسابقه را هم دربر دارد.'
            : 'برای نمایش این محور دادهٔ کافی وجود ندارد.';
        if (!available.length || w < 100) return;
        const xMin = Math.min(...available.map(lap => lap[field])), xMax = Math.max(...available.map(lap => lap[field]));
        const yMin = Math.min(...available.map(lap => lap.time)), yMax = Math.max(...available.map(lap => lap.time));
        const x = value => 60 + (w - 87) * (value - xMin) / Math.max(1, xMax - xMin);
        const y = value => 16 + (h - 48) * (yMax - value) / Math.max(.1, yMax - yMin);
        ctx.fillStyle = '#c4d1e4';
        ctx.textAlign = 'left';
        for (let i = 0; i <= 4; i++) {
            const time = yMin + (yMax - yMin) * i / 4, lap = xMin + (xMax - xMin) * i / 4;
            ctx.strokeStyle = '#34465f'; ctx.beginPath(); ctx.moveTo(60, y(time)); ctx.lineTo(w - 20, y(time)); ctx.stroke();
            ctx.fillText(lapTime(time), 3, y(time) + 3);
            ctx.fillText(String(Math.round(lap)), x(lap), h - 7);
        }
        for (const {index, laps} of groups) {
            const plotted = laps.filter(lap => Number.isFinite(lap[field]));
            const color = traceColor(index);
            ctx.beginPath(); ctx.strokeStyle = color; ctx.lineWidth = 2;
            plotted.forEach((lap, i) => {
                const point = [x(lap[field]), y(lap.time)];
                if (i && plotted[i - 1].number + 1 === lap.number) ctx.lineTo(...point);
                else ctx.moveTo(...point);
            });
            ctx.stroke(); ctx.fillStyle = color;
            for (const lap of plotted) { ctx.beginPath(); ctx.arc(x(lap[field]), y(lap.time), 3.3, 0, Math.PI * 2); ctx.fill(); }
        }
        keys.forEach((driver, i) => { ctx.fillStyle = traceColor(i); ctx.fillText(driver, w - 80 - i * 55, 16); });
    }

    pace.addEventListener('toggle', renderPace);
    [paceFirst, paceSecond, paceAxis].forEach(select => select.addEventListener('change', renderPace));

    function exportFile(blob, extension) {
        if (!blob) {
            status.textContent = 'ساخت فایل خروجی انجام نشد.';
            return;
        }
        const link = create('a');
        const url = URL.createObjectURL(blob);
        link.href = url;
        link.download = 'Telemetry-' + (active.year || catalog[selectedSession].year) + '-' + selectedSession + '.' + extension;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
    }

    function exportCsv() {
        const rows = [['driver', 'lap', 'compound', 'reference_driver', 'reference_lap', 'progress_percent',
            'elapsed_s', 'delta_s', 'speed_kph', 'throttle_percent', 'brake', 'gear', 'rpm', 'rear_wing_code',
            'lap_time_s', 'sector_1_s', 'sector_2_s', 'sector_3_s', 'session_id', 'reference_session_id']];
        const referenceLap = plotted[base];
        comparisons.forEach((lap, i) => {
            const entry = plotted[i];
            const compound = Object.hasOwn(tyreNames, lapInfo(entry).compound) ? lapInfo(entry).compound : '';
            lap.samples.forEach(([elapsed, speed, throttle, brake, gear, rpm, wing], index) => {
                rows.push([entry.driver, entry.lap, compound, referenceLap.driver, referenceLap.lap,
                    (index / 3).toFixed(3), elapsed, series.get('delta')[i][index]?.toFixed(3),
                    speed, throttle, brake, gear, rpm, wing, lap.samples[300][0], ...lap.sectors, entry.session, referenceLap.session]);
            });
        });
        exportFile(new Blob(['\ufeff', rows.map(row => row.join(',')).join('\r\n')], {type: 'text/csv;charset=utf-8'}), 'csv');
    }

    function exportImage() {
        const images = [...channels.values()].filter(channel => !channel.panel.hidden)
            .map(channel => [channel.panel.querySelector('h3').textContent, channel.canvas]);
        if (mapPoints.length) images.push(['نقشهٔ پیست', map]);
        const canvas = create('canvas');
        const width = 1240;
        const visible = plotted.map((entry, slot) => ({entry, slot})).filter(({entry}) => isVisible(entry));
        const exportLabel = entry => {
            const meta = catalog[entry.session] || manifests.get(entry.session);
            return lapKey(entry) + ' · ' + meta.year + ' R' + meta.round + ' ' + meta.session;
        };
        const legendRows = Math.ceil(visible.length / 4);
        canvas.width = width;
        canvas.height = 131 + legendRows * 42 + images.length * 309;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#0a101a';
        ctx.fillRect(0, 0, width, canvas.height);
        ctx.fillStyle = '#f4f7fc';
        ctx.font = 'bold 28px system-ui';
        ctx.fillText('Telemetry Studio', 32, 47);
        ctx.font = '18px system-ui';
        ctx.fillText(active.year + ' · ' + active.event + ' · ' + active.session, 32, 79, width - 64);
        ctx.fillText('Reference: ' + exportLabel(plotted[base]) + '   |   ' +
            tickLabel(axisValue(domain[0])) + ' – ' + tickLabel(axisValue(domain[1])), 32, 108);
        visible.forEach(({entry, slot}, index) => {
            const x = 32 + index % 4 * 298;
            const y = 144 + Math.floor(index / 4) * 42;
            ctx.fillStyle = traceColor(slot);
            ctx.fillText(exportLabel(entry) + '   ' + lapTime(comparisons[slot].samples[300][0]), x, y, 282);
        });
        images.forEach(([label, chart], index) => {
            const y = 131 + legendRows * 42 + index * 309;
            ctx.fillStyle = '#101925';
            ctx.fillRect(24, y, width - 48, 293);
            ctx.fillStyle = '#f4f7fc';
            ctx.textAlign = 'right';
            ctx.fillText(telemetryLocale.translate(label), width - 45, y + 26);
            const chartWidth = chart === map ? Math.min(width - 64, 242 * chart.width / chart.height) : width - 64;
            ctx.drawImage(chart, (width - chartWidth) / 2, y + 38, chartWidth, 242);
        });
        canvas.toBlob(blob => exportFile(blob, 'png'), 'image/png');
    }

    const play = $('[data-play]');
    function stopPlayback() {
        playing = false;
        cancelAnimationFrame(playback);
        play.setAttribute('aria-pressed', 'false');
        play.textContent = 'پخش نشانگر';
    }
    play.addEventListener('click', () => {
        if (playing) { stopPlayback(); return; }
        playing = true;
        if (position >= domain[1]) setPosition(domain[0]);
        play.setAttribute('aria-pressed','true');
        play.textContent = 'توقف نشانگر';
        const start = performance.now(), initial = position;
        const startTime = comparisons[base].samples[initial][0];
        const run = now => {
            const elapsed = now - start;
            setPosition(nearestTime(startTime + elapsed * Number($('[data-rate]').value) / 1000));
            if (position >= domain[1]) stopPlayback();
            else playback = requestAnimationFrame(run);
        };
        playback = requestAnimationFrame(run);
    });

    root.querySelectorAll('[data-zoom]').forEach(button => button.addEventListener('click', () => zoom(button.dataset.zoom === 'in' ? .67 : 1.5)));
    const zoomFromKeyboard = factor => { if (!dashboard.hidden && !root.querySelector('dialog[open]')) zoom(factor); };
    document.addEventListener('telemetry-zoom-in', () => zoomFromKeyboard(.67));
    document.addEventListener('telemetry-zoom-out', () => zoomFromKeyboard(1.5));
    root.querySelectorAll('[data-pan]').forEach(button => button.addEventListener('click', () => {
        if (!comparisons.length) return;
        stopPlayback();
        const seconds = Number(button.dataset.pan) * 3;
        const samples = comparisons[base].samples;
        const centered = Math.round((domain[0] + domain[1]) / 2);
        const offset = nearestTime(samples[centered][0] + seconds) - centered;
        const nextPosition = nearestTime(samples[position][0] + seconds);
        setDomain(domain[0] + offset, domain[1] + offset);
        setPosition(nextPosition);
    }));
    $('[data-reset]').addEventListener('click', () => setDomain(0, 300));
    indicator.addEventListener('input', () => { stopPlayback(); setPosition(Number(indicator.value)); });
    axis.addEventListener('change', () => { draw(); remember(); });
    map.addEventListener('pointerdown', event => {
        if (!mapPoints.length) return;
        const rect = map.getBoundingClientRect();
        let nearest = domain[0], best = Infinity;
        for (let i = domain[0]; i <= domain[1]; i++) {
            const [x, y] = mapPoints[i];
            const distance = (event.clientX - rect.left - x) ** 2 + (event.clientY - rect.top - y) ** 2;
            if (distance < best) { nearest = i; best = distance; }
        }
        setPosition(nearest);
    });
    add.addEventListener('click', () => openChooser({id: selectedSession}));
    retry.addEventListener('click', runRetry);
    $('[data-open-token]').addEventListener('click', () => {
        $('[data-token-note]').textContent = '';
        $('[data-token-dialog]').showModal();
    });
    async function connectOpenF1(token) {
        const note = $('[data-token-note]');
        const button = $('[data-token-save]');
        button.disabled = true;
        try {
            await post('openf1-token', {token});
            $('[data-token]').value = '';
            $('[data-token-dialog]').close();
            runRetry();
        } catch {
            note.textContent = 'توکن پذیرفته نشد. قالب توکن را بررسی کن.';
        } finally { button.disabled = false; }
    }
    $('[data-token-save]').addEventListener('click', () => {
        const token = $('[data-token]').value.trim();
        if (token) connectOpenF1(token);
        else $('[data-token-note]').textContent = 'توکن دسترسی را وارد کن.';
    });
    $('[data-token-clear]').addEventListener('click', () => connectOpenF1(''));
    $('[data-cancel]').addEventListener('click', () => cancelLoad(true));
    loading.addEventListener('cancel', event => {
        event.preventDefault();
        cancelLoad(true);
    });
    fetchButton.addEventListener('click', loadLaps);
    analysis.addEventListener('toggle', updateTrend);
    trendDriver.addEventListener('change', updateTrend);
    const names = {Qualifying:'تعیین خط', Race:'مسابقه', Sprint:'اسپرینت', 'Sprint Qualifying':'تعیین خط اسپرینت',
        'Sprint Shootout':'تعیین خط اسپرینت', 'Practice 1':'تمرین اول', 'Practice 2':'تمرین دوم', 'Practice 3':'تمرین سوم'};
    function sessionLabel(id) {
        const item = catalog[id] || manifests.get(id);
        return item ? [item.year, item.event, names[item.session] || item.session].join(' · ') : id;
    }
    function sameCircuit(a, b) {
        const first = catalog[a], second = catalog[b];
        if (!first || !second) return false;
        if (first.circuitKey && second.circuitKey) return String(first.circuitKey) === String(second.circuitKey);
        return telemetryAnalysis.matches(first.event, second.event) && telemetryAnalysis.matches(second.event, first.event);
    }

    const chooser = $('[data-chooser]');
    const chooserList = $('[data-chooser-list]');
    const chooserNote = $('[data-chooser-note]');
    const driverSearch = $('[data-search-driver]');
    const tyreFilter = $('[data-chooser-tyre]');
    const crossSession = $('[data-cross-session]');
    let choice = null;
    let crossEpoch = 0;

    function driverName(id, code) {
        const name = manifests.get(id)?.roster?.[code];
        return typeof name === 'string' && name.trim() ? name : code;
    }

    function portrait(code, photo) {
        const avatar = create('span', code, 'hlt-portrait');
        avatar.setAttribute('aria-hidden', 'true');
        if (typeof photo !== 'string') return avatar;
        let url;
        try { url = new URL(photo); } catch { return avatar; }
        if (url.protocol !== 'https:' || url.username || url.password || url.port ||
            !['media.formula1.com', 'www.formula1.com'].includes(url.hostname)) return avatar;
        const image = create('img');
        image.alt = '';
        image.referrerPolicy = 'no-referrer';
        image.decoding = 'async';
        image.hidden = true;
        const originalPath = url.pathname.match(/\/content\/dam\/fom-website\/drivers\/.+/);
        let alternate = url.hostname === 'media.formula1.com' && originalPath ? url.href : '';
        image.addEventListener('load', () => { image.hidden = false; });
        image.addEventListener('error', () => {
            if (!alternate) { image.remove(); return; }
            image.src = alternate;
            alternate = '';
        });
        avatar.append(image);
        image.src = alternate ? 'https://www.formula1.com' + originalPath[0] : url.href;
        return avatar;
    }

    function showChooserNote(message) {
        chooserNote.textContent = message;
        chooserNote.hidden = !message;
    }

    function renderDriverChoices() {
        const {id} = choice;
        const details = manifests.get(id)?.driverDetails;
        const selected = new Set(entries.filter(entry => entry.session === id).map(lapKey));
        const cards = [];
        for (const [code] of driverOptions(false, id).sort(([a], [b]) => a.localeCompare(b))) {
            if (!lapChoices(id, code).some(lap => !selected.has(lapKey({driver: code, lap: lap.number})))) continue;
            const name = driverName(id, code);
            const {photo, team, number} = details?.[code] || {};
            const button = create('button', '', 'hlt-driver-card');
            button.type = 'button';
            button.dataset.driverChoice = code;
            button.dataset.search = [name, code, number ? '#' + number : '', team].join(' ');
            const text = create('span', '', 'hlt-driver-copy');
            const info = create('small', [code, number ? '#' + number : '', team].filter(Boolean).join(' · '));
            info.dir = 'ltr';
            text.append(create('strong', name), info);
            button.append(portrait(code, photo), text);
            button.addEventListener('click', () => showLapChoices(code));
            cards.push(button);
        }
        chooserList.replaceChildren(...cards);
        filterDriverChoices();
    }

    function filterDriverChoices() {
        let visible = 0;
        for (const button of chooserList.children) {
            button.hidden = !telemetryAnalysis.matches(driverSearch.value, button.dataset.search);
            if (!button.hidden) visible++;
        }
        chooserList.scrollTop = 0;
        showChooserNote(visible ? '' : driverSearch.value.trim() ? 'راننده‌ای با این مشخصات پیدا نشد.' : 'دور دیگری برای انتخاب در این جلسه موجود نیست.');
    }

    function showDriverChoices() {
        choice.driver = '';
        $('[data-chooser-title]').textContent = 'انتخاب راننده';
        $('[data-chooser-session]').textContent = sessionLabel(choice.id);
        $('[data-chooser-driver-tools]').hidden = false;
        $('[data-chooser-lap-tools]').hidden = true;
        chooserList.dataset.view = 'drivers';
        renderDriverChoices();
        driverSearch.focus();
    }

    function renderLapChoices() {
        const {id, driver} = choice;
        const tyre = tyreFilter.value;
        const laps = lapChoices(id, driver).filter(lap => !tyre || (lap.compound || 'unknown') === tyre)
            .sort((a, b) => a.number - b.number);
        const selected = new Set(entries.filter(item => item.session === id && item.driver === driver)
            .map(item => item.lap));
        chooserList.replaceChildren(...laps.map(lap => {
            const button = create('button', '', 'hlt-lap-card');
            button.type = 'button';
            button.dataset.lapChoice = lap.number;
            button.disabled = selected.has(lap.number);
            const time = create('span', lapTime(lap.time), 'hlt-lap-choice-time');
            time.dir = 'ltr';
            const marker = create('small', button.disabled ? 'در مقایسه' : '');
            button.append(create('strong', 'دور ' + lap.number.toLocaleString('fa-IR')), tyreChip(lap.compound), time, marker);
            button.addEventListener('click', () => confirmLap(lap.number));
            return button;
        }));
        chooserList.scrollTop = 0;
        showChooserNote(laps.length ? '' : 'دوری با این فیلتر پیدا نشد.');
    }

    function showLapChoices(driver) {
        choice.driver = driver;
        $('[data-chooser-title]').textContent = 'انتخاب دور';
        $('[data-chooser-session]').textContent = driverName(choice.id, driver) + ' · ' + sessionLabel(choice.id);
        $('[data-chooser-driver-tools]').hidden = true;
        $('[data-chooser-lap-tools]').hidden = false;
        chooserList.dataset.view = 'laps';
        const tyres = [...new Set(lapChoices(choice.id, driver).map(lap => lap.compound || 'unknown'))];
        options(tyreFilter, [['', 'همهٔ لاستیک‌ها'], ...tyres.map(tyre => [tyre, tyreName(tyre)])]);
        tyreFilter.disabled = tyres.length < 2;
        renderLapChoices();
        (chooserList.querySelector('button:enabled') || $('[data-chooser-back]')).focus();
    }

    function confirmLap(number) {
        const {id, driver} = choice;
        const count = entries.length;
        pushLap(driver, number, id);
        if (count === entries.length) {
            showChooserNote('این دور قبلاً انتخاب شده یا ظرفیت مقایسه پر است.');
            return;
        }
        const comparison = manifests.get(id);
        if (comparison.track?.length && !tracks.has(id))
            tracks.set(id, {points: comparison.track, corners: comparison.corners || []});
        chooser.close();
        renderPickers();
        selectionChanged();
    }

    function openChooser(state) {
        ++crossEpoch;
        choice = state;
        driverSearch.value = '';
        showChooserNote('');
        $('[data-chooser-cross]').hidden = !state.cross;
        $('[data-chooser-driver-tools]').hidden = $('[data-chooser-lap-tools]').hidden = true;
        $('[data-chooser-title]').textContent = state.cross ? 'افزودن دور از جلسه‌ای دیگر' : 'انتخاب راننده';
        $('[data-chooser-session]').textContent = '';
        chooserList.replaceChildren();
        chooser.showModal();
        if (state.id) showDriverChoices();
        else crossSession.focus();
    }

    driverSearch.addEventListener('input', filterDriverChoices);
    driverSearch.addEventListener('keydown', event => {
        if (event.key === 'Enter') chooserList.querySelector('button:enabled:not([hidden])')?.click();
    });
    tyreFilter.addEventListener('change', renderLapChoices);
    $('[data-chooser-back]').addEventListener('click', showDriverChoices);

    async function showCrossSession() {
        const request = ++crossEpoch;
        const id = crossSession.value;
        choice.id = '';
        choice.driver = '';
        driverSearch.value = '';
        chooserList.replaceChildren();
        $('[data-chooser-driver-tools]').hidden = $('[data-chooser-lap-tools]').hidden = true;
        $('[data-chooser-title]').textContent = 'افزودن دور از جلسه‌ای دیگر';
        $('[data-chooser-session]').textContent = '';
        showChooserNote(id ? 'در حال دریافت فهرست رانندگان و دورها…' : '');
        if (!id) return;
        const task = beginLoad('آماده‌سازی جلسهٔ دیگر', sessionLoadNotes[0], 3, () => {
            ++crossEpoch;
            crossSession.value = '';
            showChooserNote('دریافت جلسه لغو شد.');
        });
        try {
            await manifest(id, task, true);
            if (!chooser.open || !choice.cross || request !== crossEpoch) return;
            setLoadProgress(task, 3);
            dismissLoad(task);
            choice.id = id;
            showDriverChoices();
        } catch {
            if (!chooser.open || !choice.cross || request !== crossEpoch) return;
            showChooserNote('فهرست دورهای این جلسه دریافت نشد.');
            const retry = create('button', 'تلاش دوباره');
            retry.type = 'button';
            retry.addEventListener('click', showCrossSession);
            chooserList.append(retry);
        } finally {
            dismissLoad(task);
        }
    }

    $('[data-cross-open]').addEventListener('click', () => {
        const related = Object.keys(catalog).filter(id => id !== selectedSession && !catalog[id].legacy && sameCircuit(selectedSession, id))
            .sort((a, b) => catalog[b].year - catalog[a].year || (catalog[b].started || 0) - (catalog[a].started || 0));
        options(crossSession, [['', 'انتخاب جلسه'], ...related.map(id => [id, sessionLabel(id)])], '');
        openChooser({cross: true});
        if (!related.length) showChooserNote('جلسهٔ دیگری از همین پیست در فهرست نیست.');
    });
    crossSession.addEventListener('change', showCrossSession);

    const libraryDialog = $('[data-library-dialog]');
    const libraryName = $('[data-save-name]');
    const libraryNote = $('[data-library-note]');
    const savedSidebar = $('[data-saved-sidebar]');
    const savedNote = $('[data-saved-note]');
    const savedMenu = $('[data-saved-menu]');
    const deleteDialog = $('[data-delete-dialog]');
    let menuItem = null;
    let deleting = null;

    async function refreshLibrary() {
        try {
            const saved = await fromJson('comparisons');
            closeSavedMenu();
            savedSidebar.replaceChildren();
            if (!Object.keys(saved).length) {
                savedSidebar.append(create('p', 'هنوز مقایسه‌ای ذخیره نشده است.'));
                return;
            }
            for (const [id, item] of Object.entries(saved).reverse()) {
                const shortcut = create('button', item.name, 'hlt-saved-shortcut');
                shortcut.type = 'button';
                shortcut.dataset.languageVerbatim = '';
                shortcut.title = item.name + ' · کلیک راست برای حذف';
                shortcut.setAttribute('aria-haspopup', 'menu');
                shortcut.addEventListener('click', () => reopen(item.state));
                const target = {id, name: item.name, shortcut};
                shortcut.addEventListener('contextmenu', event => {
                    event.preventDefault();
                    openSavedMenu(target, event.clientX, event.clientY);
                });
                shortcut.addEventListener('keydown', event => {
                    if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
                    event.preventDefault();
                    const box = shortcut.getBoundingClientRect();
                    openSavedMenu(target, box.right, box.bottom);
                });
                savedSidebar.append(shortcut);
            }
        } catch {
            savedNote.textContent = 'مقایسه‌های ذخیره‌شده در دسترس نیستند.';
        }
    }

    function openSavedMenu(target, x, y) {
        menuItem = target;
        savedMenu.hidden = false;
        savedMenu.style.left = clamp(x - savedMenu.offsetWidth, 6, innerWidth - savedMenu.offsetWidth - 6) + 'px';
        savedMenu.style.top = clamp(y, 6, innerHeight - savedMenu.offsetHeight - 6) + 'px';
        $('[data-saved-delete]').focus({preventScroll: true});
    }

    function closeSavedMenu(restoreFocus = false) {
        const trigger = menuItem?.shortcut;
        menuItem = null;
        savedMenu.hidden = true;
        if (restoreFocus) trigger?.focus({preventScroll: true});
    }

    document.addEventListener('pointerdown', event => {
        if (!savedMenu.contains(event.target)) closeSavedMenu();
    });
    document.addEventListener('contextmenu', event => {
        if (!event.target.closest('.hlt-saved-shortcut')) closeSavedMenu();
    });
    document.addEventListener('keydown', event => {
        if (savedMenu.hidden || !['Escape', 'Tab'].includes(event.key)) return;
        if (event.key === 'Escape') event.preventDefault();
        closeSavedMenu(true);
    });
    window.addEventListener('resize', () => closeSavedMenu(true));
    document.addEventListener('scroll', () => closeSavedMenu(true), true);
    $('[data-saved-delete]').addEventListener('click', () => {
        deleting = menuItem;
        if (!deleting) return;
        closeSavedMenu(true);
        $('[data-delete-message]').textContent = 'مقایسهٔ «' + deleting.name + '» حذف شود؟';
        deleteDialog.showModal();
    });
    $('[data-delete-cancel]').addEventListener('click', () => deleteDialog.close());
    deleteDialog.addEventListener('cancel', event => {
        if ($('[data-delete-confirm]').disabled) event.preventDefault();
    });
    $('[data-delete-confirm]').addEventListener('click', async event => {
        const button = event.currentTarget;
        const cancel = $('[data-delete-cancel]');
        if (!deleting) return;
        button.disabled = cancel.disabled = true;
        try {
            await post('remove-comparison', {id: deleting.id});
            deleteDialog.close();
            savedNote.textContent = 'مقایسه حذف شد.';
            await refreshLibrary();
            (savedSidebar.querySelector('button') || $('[data-save-open]')).focus();
        } catch {
            $('[data-delete-message]').textContent = 'حذف انجام نشد. دوباره تلاش کن.';
        } finally {
            button.disabled = cancel.disabled = false;
        }
    });

    async function reopen(state) {
        const id = state.session;
        if (!catalog[id]) {
            savedNote.textContent = 'جلسهٔ اصلی این مقایسه در فهرست ۲۰۲۶ به بعد موجود نیست.';
            return;
        }
        savedNote.textContent = '';
        searchSession.value = '';
        season.value = String(catalog[id].year);
        setSessionType(kind(catalog[id].session));
        selectedSession = id;
        fillSessions();
        selectedMetrics.clear();
        for (const key of state.metrics || []) if (channels.has(key)) selectedMetrics.add(key);
        channels.forEach(channel => { channel.toggle.querySelector('input').checked = selectedMetrics.has(channel.key); });
        axis.value = state.axis === 'seconds' ? 'seconds' : 'percent';
        const zoom = Array.isArray(state.domain) ? state.domain.join('-') : '';
        await selectSession(new URLSearchParams({ref: state.reference || '', zoom, at: state.position || 0}), state);
    }

    $('[data-save-open]').addEventListener('click', () => {
        libraryNote.textContent = '';
        libraryDialog.showModal();
        libraryName.focus();
    });
    $('[data-save]').addEventListener('click', async event => {
        const button = event.target;
        const name = libraryName.value.trim();
        if (!name || !entries.length) { libraryNote.textContent = 'یک نام برای مقایسه وارد کن.'; libraryName.focus(); return; }
        button.disabled = true;
        try {
            await post('save-comparison', {name, state: {session: selectedSession, entries,
                reference, metrics: [...selectedMetrics], domain, position, axis: axis.value, muted: [...muted]}});
            libraryName.value = '';
            await refreshLibrary();
            libraryDialog.close();
            savedNote.textContent = 'مقایسه ذخیره شد.';
            savedSidebar.querySelector('button')?.focus();
        } catch {
            libraryNote.textContent = 'ذخیرهٔ مقایسه انجام نشد.';
        } finally {
            button.disabled = false;
        }
    });
    refreshLibrary();

    const kind = name => name.startsWith('Practice') ? 'practice' : name.startsWith('Sprint') ? 'sprint' : name.toLowerCase();
    function setSessionType(value) {
        sessionType = kindButtons.some(button => button.dataset.kind === value) ? value : '';
        for (const button of kindButtons)
            button.setAttribute('aria-pressed', String(button.dataset.kind === sessionType));
    }
    function seasonOptions(preferred) {
        const years = [...new Set(Object.values(catalog).filter(item => !item.legacy).map(item => item.year))]
            .sort((a, b) => b - a);
        const items = years.map(year => [year, year]);
        if (years.length > 1) items.unshift(['', 'همهٔ فصل‌ها']);
        options(season, items, preferred ?? years[0]);
        season.disabled = !years.length;
    }
    const requestedSession = query.get('session');
    const initialSession = catalog[requestedSession] && !catalog[requestedSession].legacy ? catalog[requestedSession] : null;
    seasonOptions(initialSession?.year ?? query.get('season'));
    setSessionType(initialSession ? kind(initialSession.session) : query.get('type') || '');
    axis.value = query.get('axis') === 'seconds' ? 'seconds' : 'percent';
    baseline.addEventListener('change', () => {
        stopPlayback();
        reference = baseline.value;
        buildSeries();
        draw();
    });
    $('[data-rate]').addEventListener('change', () => {
        if (playing) {
            stopPlayback();
            play.click();
        }
    });
    $('[data-export=csv]').addEventListener('click', exportCsv);
    $('[data-export=png]').addEventListener('click', exportImage);
    function chooseFastest(count) {
        const primary = Object.keys(active.drivers).flatMap(driver => lapChoices(selectedSession, driver).slice(0, 1)
            .map(lap => ({session: selectedSession, driver, lap: lap.number, time: lap.time})));
        entries = [...primary.sort((a, b) => a.time - b.time).slice(0, count),
            ...entries.filter(entry => entry.session !== selectedSession)].slice(0, 48);
    }
    top.addEventListener('change', () => {
        const count = top.value === 'all' && active ? Object.keys(active.drivers).length : Number(top.value);
        top.value = '';
        if (!count || !active) return;
        chooseFastest(count);
        renderPickers();
        if (analysis.open) updateTrend();
        selectionChanged();
    });

    const searchSession = $('[data-search-session]');
    function fillSessions() {
        const sessions = Object.entries(catalog).sort((a,b) => b[1].year - a[1].year || b[1].round - a[1].round ||
            (b[1].started || 0) - (a[1].started || 0));
        const all = sessions.filter(([, meta]) => !meta.legacy && (!sessionType || kind(meta.session) === sessionType) &&
            (!season.value || String(meta.year) === season.value) &&
            telemetryAnalysis.matches(searchSession.value, meta.year, meta.event, meta.session, names[meta.session], meta.circuit, meta.location));
        session.dataset.firstMatch = all[0]?.[0] || '';
        options(session, [['', all.length ? 'انتخاب جلسه' : 'جلسه‌ای پیدا نشد'],
            ...all.map(([id]) => [id, sessionLabel(id)])], selectedSession);
        session.options[0].disabled = true;
        session.disabled = !all.length;
        $('[data-availability]').textContent = all.length ? all.length.toLocaleString('fa-IR') + ' جلسه' : 'جلسه‌ای پیدا نشد';
    }
    if (initialSession) selectedSession = requestedSession;
    fillSessions();
    session.addEventListener('change', () => {
        if (!session.value || session.value === selectedSession) return;
        selectedSession = session.value;
        selectSession();
    });
    searchSession.addEventListener('input', fillSessions);
    searchSession.addEventListener('keydown', event => {
        if (event.key !== 'Enter' || !session.dataset.firstMatch) return;
        session.value = session.dataset.firstMatch;
        session.dispatchEvent(new Event('change'));
        session.focus();
    });
    kindButtons.forEach(button => button.addEventListener('click', () => {
        if (sessionType === button.dataset.kind) return;
        setSessionType(button.dataset.kind);
        fillSessions();
    }));
    season.addEventListener('change', fillSessions);
    let startupPending = !initialSession;
    function openLatest() {
        if (!startupPending || selectedSession || root.hidden || !session.dataset.firstMatch) return;
        if (root.dataset.syncPhase !== 'idle') return;
        startupPending = false;
        selectedSession = catalog[requestedSession] && !catalog[requestedSession].legacy
            ? requestedSession : session.dataset.firstMatch;
        const meta = catalog[selectedSession];
        seasonOptions(meta.year);
        if (selectedSession === requestedSession) setSessionType(kind(meta.session));
        fillSessions();
        selectSession(query, null, true);
    }
    root.addEventListener('catalog-update', event => {
        for (const key of Object.keys(catalog)) {
            if (!Object.hasOwn(event.detail.catalog, key)) delete catalog[key];
        }
        Object.assign(catalog, event.detail.catalog);
        root.dataset.syncPhase = event.detail.sync.phase;
        seasonOptions(season.disabled ? query.get('season') : season.value);
        fillSessions();
        openLatest();
    });
    new MutationObserver(openLatest).observe(root, {attributes: true, attributeFilter: ['hidden']});
    const resize = new ResizeObserver(() => { draw(); if (analysis.open) updateTrend(); if (pace.open) renderPace(); });
    resize.observe(root);
    document.addEventListener('telemetry-language-change', draw);
    if (initialSession) selectSession(query, null, true);
});

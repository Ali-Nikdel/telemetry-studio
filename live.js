'use strict';

(() => {
    const element = id => document.getElementById(id);
    const tab = element('live-tab');
    const panel = element('live-view');
    const archive = document.querySelector('.hlt');
    const query = new URLSearchParams(location.search);
    const detached = query.get('view') === 'live';
    const singlePanel = detached ? query.get('panel') : null;
    const delay = element('live-delay');
    const pinned = new Set();
    const compared = new Set();
    let pinRevision = 0;
    let saveQueue = Promise.resolve();
    function applyPins(values) {
        pinRevision++;
        pinned.clear();
        values.forEach(number => pinned.add(number));
        render();
    }
    function savePins() {
        pinRevision++;
        const pins = [...pinned];
        bus.postMessage({pins});
        saveQueue = saveQueue.then(async () => {
            const response = await fetch('live-pins', {method: 'POST', body: JSON.stringify({pins})});
            if (!response.ok) throw Error();
        }).catch(() => notice(tr('ذخیرهٔ سنجاق‌ها انجام نشد', 'Could not save pins')));
    }
    let sound, previous, noticeTimer;
    function notice(text) {
        const box = element('live-notice');
        box.hidden = false;
        box.textContent = text;
        clearTimeout(noticeTimer);
        noticeTimer = setTimeout(() => { box.hidden = true; }, 6000);
    }
    document.addEventListener('layout-result', event => notice(event.detail));
    function tone(frequency, count) {
        for (let i = 0; i < count; i++) {
            const start = sound.currentTime + i * 0.22;
            const oscillator = sound.createOscillator();
            const volume = sound.createGain();
            oscillator.frequency.value = frequency;
            volume.gain.setValueAtTime(0, start);
            volume.gain.linearRampToValueAtTime(0.12, start + 0.01);
            volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.17);
            oscillator.connect(volume).connect(sound.destination);
            oscillator.start(start);
            oscillator.stop(start + 0.18);
        }
    }
    function monitor(data, at) {
        if (!sound || !data.key || !at || playback.cursor !== null) return;
        let best = Infinity, code;
        for (const row of data.rows || []) {
            const m = /^(?:(\d+):)?(\d{1,2}\.\d+)$/.exec(row.best || '');
            if (!m) continue;
            const seconds = Number(m[1] || 0) * 60 + Number(m[2]);
            if (seconds < best) { best = seconds; code = row.code || row.number; }
        }
        const flag = String(data.track || '');
        const old = previous;
        previous = {flag, best, key: data.key, at};
        if (!old || old.key !== data.key || at <= old.at || at - old.at > 5) return;
        if (old.flag !== flag && ['4', '5', '6'].includes(flag)) {
            tone(flag === '5' ? 400 : 650, flag === '5' ? 3 : 2);
            notice(tr(...trackStates[flag]));
        } else if (best < old.best && Number.isFinite(old.best)) {
            tone(1050, 1);
            notice(tr('سریع‌ترین دور', 'Fastest lap') + ' · ' + code);
        }
    }
    const bus = new BroadcastChannel('telemetry-live');
    let playback = {delay: 0, cursor: null};
    let geometry = {};
    let geometryKey;
    let panelSignature = '';
    const states = {
        idle: ['قطع', 'Disconnected'], connecting: ['در حال اتصال به F1', 'Connecting to F1'],
        waiting: ['در انتظار شروع جلسه', 'Waiting for session'], live: ['زنده', 'Live'],
        buffering: ['در حال آماده‌سازی تأخیر پخش', 'Buffering broadcast delay'],
        finished: ['جلسه پایان یافت', 'Session ended'], stale: ['دادهٔ تازه نرسیده', 'Timing data is stale'],
        retry: ['اتصال قطع شد · تلاش دوباره', 'Connection interrupted · retrying'],
        auth: ['منبع دسترسی بیشتری می‌خواهد', 'Feed requires authorization'],
        refused: ['منبع اتصال را رد کرد', 'Feed refused the connection'],
        limited: ['محدودیت درخواست · تلاش دوباره', 'Rate limited · retrying'],
        error: ['ارتباط با بخش زنده برقرار نشد', 'Live timing is unavailable'],
    };
    const trackStates = {
        1: ['پرچم سبز', 'Green flag'], 2: ['پرچم زرد', 'Yellow flag'],
        4: ['ماشین ایمنی', 'Safety car'], 5: ['پرچم قرمز', 'Red flag'],
        6: ['ماشین ایمنی مجازی', 'Virtual safety car'],
        7: ['پایان ماشین ایمنی مجازی', 'Virtual safety car ending'],
    };
    const compounds = {
        SOFT: ['سافت', 'Soft'], MEDIUM: ['مدیوم', 'Medium'], HARD: ['هارد', 'Hard'],
        INTERMEDIATE: ['اینترمدیت', 'Intermediate'], WET: ['بارانی', 'Wet'],
    };
    const columns = [
        ['سنجاق', 'Pin'], ['رتبه', 'Pos'], ['راننده', 'Driver'], ['اختلاف با صدر', 'Gap'],
        ['با نفر جلو', 'Interval'], ['آخرین دور', 'Last lap'], ['بهترین دور', 'Best lap'],
        ['سکتور ۱', 'S1'], ['سکتور ۲', 'S2'], ['سکتور ۳', 'S3'],
        ['لاستیک / عمر', 'Tyre / age'], ['وضعیت', 'Status'],
    ];
    let active = false;
    let requesting = false;
    let busy = false;
    let current = {status: 'idle'};
    let renderedRows = '';
    let renderedMessages = '';

    const tr = (fa, en) => document.documentElement.lang === 'en' ? en : fa;
    const display = value => value === undefined || value === null || value === '' ? '—' : value;
    const maxDelay = Number(delay.max);
    const available = () => Math.min(maxDelay, current.available || 0);
    const lag = () => playback.cursor === null ? playback.delay :
        Math.max(0, Math.min(available(), Math.round(Date.now() / 1000 - playback.cursor)));

    function syncPlayback(next, broadcast = true) {
        previous = undefined;
        playback = next;
        if (broadcast) bus.postMessage({playback});
        renderPlayback();
        poll();
    }

    function seek(seconds) {
        const offset = Math.max(0, Math.min(available(), Math.round(seconds)));
        syncPlayback({delay: offset, cursor: playback.cursor === null ? null : Date.now() / 1000 - offset});
    }

    function renderPlayback() {
        const offset = lag();
        const paused = playback.cursor !== null;
        if (document.activeElement !== delay) delay.value = offset;
        const slider = element('live-seek');
        slider.max = available();
        if (document.activeElement !== slider) slider.value = Math.max(0, available() - offset);
        slider.disabled = !available();
        element('live-back').disabled = offset >= available();
        element('live-forward').disabled = offset === 0;
        element('live-play').disabled = !current.at;
        element('live-play').textContent = paused ? tr('ادامه', 'Play') : tr('مکث', 'Pause');
        element('live-play').setAttribute('aria-pressed', String(paused));
        element('live-now').disabled = !offset && !paused;
        const expired = paused && Date.now() / 1000 - playback.cursor > maxDelay;
        const digits = seconds => String(seconds).padStart(2, '0');
        const clock = current.at ? new Intl.DateTimeFormat('en-GB',
            {hour: '2-digit', minute: '2-digit', second: '2-digit'}).format(new Date(current.at * 1000)) : '—';
        element('live-timer').textContent = clock + '  ·  ' + (expired
            ? tr('ادامه از ابتدای بافر', 'Resume from buffer start')
            : '−' + digits(Math.floor(offset / 60)) + ':' + digits(offset % 60));
    }

    function show(open) {
        active = open;
        panel.hidden = !open;
        archive.hidden = open;
        element('sync').hidden = open;
        element('app-status').hidden = open;
        tab.setAttribute('aria-pressed', String(open));
        localize();
        if (open) {
            if (current.status === 'idle' || current.status === 'error') command('start');
            else poll();
        }
    }

    function localize() {
        tab.textContent = active ? tr('مقایسهٔ دورها', 'Compare laps') : tr('تایمینگ زنده', 'Live Timing');
        const labels = {
            'layout-save': ['ذخیرهٔ چیدمان', 'Save layout'],
            'layout-restore': ['بازیابی چیدمان', 'Restore layout'],
            'live-alerts': sound ? ['هشدار صوتی روشن', 'Sound on'] : ['هشدار صوتی خاموش', 'Sound off'],
            'live-title': ['تایمینگ زنده', 'Live Timing'], 'live-detach': ['پنجرهٔ جدا', 'Open separate window'],
            'live-start': ['اتصال', 'Connect'], 'live-stop': ['قطع اتصال', 'Disconnect'],
            'live-delay-label': ['تأخیر (ثانیه)', 'Delay (seconds)'], 'live-now': ['بازگشت به زنده', 'Go live'],
            'live-control-title': ['پیام‌های کنترل مسابقه', 'Race control'],
            'live-board-title': ['جدول زمان‌ها', 'Timing board'],
            'live-sector-note': ['↶ آخرین زمان ثبت‌شده برای همان سکتور', '↶ Previously recorded time for that sector'],
            'live-map-title': ['نقشهٔ پیست', 'Track map'], 'live-compare-title': ['مقایسهٔ راننده‌ها', 'Driver comparison'],
            'live-weather-title': ['شرایط پیست', 'Track conditions'],
            'live-back': ['۵ ثانیه عقب', 'Back 5 s'], 'live-forward': ['۵ ثانیه جلو', 'Forward 5 s'],
            'live-official': ['مشاهدهٔ تایمینگ رسمی F1 در مرورگر', 'Open official F1 timing in browser'],
        };
        for (const [id, label] of Object.entries(labels)) element(id).textContent = tr(...label);
        element('live-seek').setAttribute('aria-label', tr('زمان نمایش در بافر زنده', 'Position in live buffer'));
        for (const link of document.querySelectorAll('.live-panel-link')) {
            link.textContent = tr('پنجرهٔ جدا', 'Pop out');
            link.hidden = detached;
        }
        const header = document.querySelector('#live-table thead');
        const row = header.insertRow();
        for (const label of columns) {
            const cell = document.createElement('th');
            cell.scope = 'col';
            cell.textContent = tr(...label);
            row.append(cell);
        }
        header.replaceChildren(row);
        renderedRows = renderedMessages = '';
        panelSignature = '';
        render();
    }

    async function updateMap(data) {
        if (singlePanel && singlePanel !== 'map') return;
        const key = data.circuit && data.year ? data.circuit + ':' + data.year : '';
        if (geometryKey !== key) {
            geometryKey = key;
            geometry = {};
            if (key) {
                try {
                    const response = await fetch('live-circuit?' +
                        new URLSearchParams({circuit: data.circuit, year: data.year}));
                    const result = response.ok ? await response.json() : {};
                    if (geometryKey === key) geometry = result;
                } catch {
                    if (geometryKey === key) geometry = {};
                }
                if (geometryKey !== key) return;
                data = current.data || {};
            }
        }
        const canvas = element('live-map');
        const {x = [], y = []} = geometry;
        const valid = x.length >= 2 && x.length === y.length && x.every(Number.isFinite) && y.every(Number.isFinite);
        canvas.hidden = !valid;
        if (!valid) {
            element('live-map-status').textContent = tr('شکل پیست هنوز در دسترس نیست.', 'Circuit outline is unavailable.');
            return;
        }
        const drawing = canvas.getContext('2d');
        const xs = Math.min(...x), ys = Math.min(...y), xe = Math.max(...x), ye = Math.max(...y);
        const scale = Math.min((canvas.width - 80) / Math.max(xe - xs, 1),
            (canvas.height - 70) / Math.max(ye - ys, 1));
        const point = (px, py) => [canvas.width / 2 + (px - (xs + xe) / 2) * scale,
            canvas.height / 2 - (py - (ys + ye) / 2) * scale];
        drawing.clearRect(0, 0, canvas.width, canvas.height);
        drawing.beginPath();
        x.forEach((value, index) => {
            const [px, py] = point(value, y[index]);
            if (index) drawing.lineTo(px, py);
            else drawing.moveTo(px, py);
        });
        drawing.lineJoin = drawing.lineCap = 'round';
        drawing.lineWidth = 12;
        drawing.strokeStyle = '#283b54';
        drawing.stroke();
        drawing.lineWidth = 3;
        drawing.strokeStyle = '#9eb6cd';
        drawing.stroke();
        const drivers = new Map((data.rows || []).map(row => [row.number, row]));
        let visible = 0;
        for (const [number, coords] of Object.entries(data.positions || {})) {
            const [px, py] = point(coords.x, coords.y);
            if (px < 0 || py < 0 || px > canvas.width || py > canvas.height) continue;
            visible++;
            const driver = drivers.get(number);
            drawing.beginPath();
            drawing.arc(px, py, compared.has(number) ? 10 : 6, 0, Math.PI * 2);
            drawing.fillStyle = /^[A-Fa-f0-9]{6}$/.test(driver?.color || '') ? '#' + driver.color : '#79dce9';
            drawing.fill();
            drawing.font = (compared.has(number) ? 'bold 19px' : '15px') + ' sans-serif';
            drawing.fillStyle = '#fff';
            drawing.fillText(driver?.code || number, px + 9, py - 7);
        }
        element('live-map-status').textContent = visible ? tr('مختصات دریافتی از فید', 'Positions from the live feed')
            : tr('شکل پیست · موقعیت زندهٔ خودروها در دسترس نیست', 'Circuit outline · live car positions unavailable');
    }

    function renderPanels(data) {
        updateMap(data);
        const rows = data.rows || [];
        const signature = JSON.stringify([rows, [...compared], data.weather]);
        if (signature === panelSignature) return;
        panelSignature = signature;
        const picker = element('live-drivers');
        const focus = picker.contains(document.activeElement) ? document.activeElement.dataset.compare : null;
        picker.replaceChildren(...rows.map(driver => {
            const button = document.createElement('button');
            button.type = 'button';
            button.dataset.compare = driver.number;
            button.textContent = driver.code || driver.number;
            button.title = driver.name || button.textContent;
            button.setAttribute('aria-pressed', String(compared.has(driver.number)));
            button.disabled = compared.size >= 4 && !compared.has(driver.number);
            return button;
        }));
        if (focus && /^\d+$/.test(focus)) picker.querySelector('[data-compare="' + focus + '"]')?.focus();
        const cards = element('live-comparison');
        cards.replaceChildren();
        const metrics = [
            ['آخرین دور', 'Last lap', row => row.last?.Deleted ? null : row.last?.Value],
            ['بهترین دور', 'Best lap', row => row.best], ['اختلاف با صدر', 'Gap', row => row.gap],
            ...[0, 1, 2].map(index => ['سکتور ' + (index + 1), 'S' + (index + 1), row => {
                const sector = row.sectors?.[index];
                return sector?.Previous ? sector.Value + ' ↶' : sector?.Value;
            }]),
            ['سرعت تله‌متری', 'Telemetry speed', row => row.telemetry?.speed == null ? null : row.telemetry.speed + ' km/h'],
            ['سرعت‌سنج پیست', 'Speed trap', row => row.speeds?.ST == null ? null : row.speeds.ST + ' km/h'],
            ['دنده', 'Gear', row => row.telemetry?.gear],
            ['گاز', 'Throttle', row => row.telemetry?.throttle == null ? null : row.telemetry.throttle + '%'],
            ['ترمز', 'Brake', row => row.telemetry?.brake == null ? null :
                (row.telemetry.brake ? tr('فعال', 'On') : tr('غیرفعال', 'Off'))],
        ];
        const selected = rows.filter(row => compared.has(row.number));
        if (!selected.length) cards.textContent = tr('برای مقایسه تا چهار راننده انتخاب کن.', 'Select up to four drivers to compare.');
        for (const driver of selected) {
            const card = document.createElement('div');
            card.className = 'live-driver-card';
            const title = document.createElement('strong');
            title.textContent = driver.code || driver.number;
            const values = document.createElement('dl');
            for (const [fa, en, value] of metrics) appendMetric(values, tr(fa, en), value(driver));
            card.append(title, values);
            cards.append(card);
        }
        const weather = element('live-weather');
        weather.replaceChildren();
        const {AirTemp, TrackTemp, Humidity, WindSpeed, Rainfall} = data.weather || {};
        appendMetric(weather, tr('هوا', 'Air'), AirTemp == null ? null : AirTemp + ' °C');
        appendMetric(weather, tr('پیست', 'Track'), TrackTemp == null ? null : TrackTemp + ' °C');
        appendMetric(weather, tr('رطوبت', 'Humidity'), Humidity == null ? null : Humidity + '%');
        appendMetric(weather, tr('سرعت باد', 'Wind'), WindSpeed == null ? null : WindSpeed + ' m/s');
        appendMetric(weather, tr('بارش', 'Rain'), Rainfall == null ? null : String(Rainfall) === '1' ? tr('بله', 'Yes') : tr('خیر', 'No'));
    }

    function appendMetric(list, label, value) {
        const name = document.createElement('dt');
        const amount = document.createElement('dd');
        name.textContent = label;
        amount.textContent = display(value);
        amount.dir = 'auto';
        list.append(name, amount);
    }

    function cell(row, value, numeric = false) {
        const target = row.insertCell();
        target.textContent = display(value);
        if (numeric) target.dir = 'ltr';
        return target;
    }

    function renderRows(rows) {
        const signature = JSON.stringify([rows, [...pinned]]);
        if (signature === renderedRows) return;
        renderedRows = signature;
        const body = document.querySelector('#live-table tbody');
        const focused = body.contains(document.activeElement) ? document.activeElement.dataset.driver : null;
        const next = document.createDocumentFragment();
        const position = driver => Number(driver.position) || Infinity;
        const ordered = [...rows].sort((a, b) => Number(pinned.has(b.number)) - Number(pinned.has(a.number))
            || position(a) - position(b) || Number(a.number) - Number(b.number));
        for (const driver of ordered) {
            const row = document.createElement('tr');
            const pin = document.createElement('button');
            pin.type = 'button';
            pin.dataset.driver = driver.number;
            pin.setAttribute('aria-pressed', String(pinned.has(driver.number)));
            pin.setAttribute('aria-label', tr('سنجاق راننده', 'Pin driver') + ' ' + (driver.code || driver.number));
            pin.textContent = pinned.has(driver.number) ? '★' : '☆';
            cell(row, '').replaceChildren(pin);
            cell(row, driver.position, true);
            const name = cell(row, [driver.code, driver.name].filter(Boolean).join(' · ') || '#' + driver.number, true);
            name.className = 'live-driver';
            if (/^[A-Fa-f0-9]{6}$/.test(driver.color || '')) name.style.borderInlineStartColor = '#' + driver.color;
            cell(row, driver.gap, true);
            cell(row, driver.interval, true);
            const lap = cell(row, driver.last?.Value, true);
            if (driver.last?.Deleted) lap.classList.add('live-deleted');
            cell(row, driver.best, true);
            for (let index = 0; index < 3; index++) {
                const sector = driver.sectors?.[index];
                const target = cell(row, sector?.Value, true);
                if (sector?.Previous) {
                    const marker = document.createElement('sup');
                    marker.textContent = '↶';
                    marker.setAttribute('aria-hidden', 'true');
                    target.title = tr('آخرین زمان ثبت‌شده برای همین سکتور', 'Previously recorded time for this sector');
                    target.append(marker);
                    target.classList.add('live-previous-sector');
                } else if (sector?.OverallFastest) target.classList.add('live-best-session');
                else if (sector?.PersonalFastest) target.classList.add('live-best-personal');
            }
            const tyre = Object.hasOwn(compounds, driver.compound) ? compounds[driver.compound] : null;
            cell(row, tyre ? [tr(...tyre), driver.tyreAge].filter(value => value != null).join(' / ') : null);
            const notes = [];
            if (driver.retired) notes.push(tr('خروج', 'Retired'));
            if (driver.stopped) notes.push(tr('متوقف', 'Stopped'));
            if (driver.pit) notes.push(tr('پیت', 'In pits'));
            if (driver.out) notes.push(tr('خروج از پیت', 'Pit out'));
            if (driver.knockedOut) notes.push(tr('حذف‌شده', 'Knocked out'));
            cell(row, notes.join(' · '));
            next.append(row);
        }
        body.replaceChildren(next);
        if (focused && /^\d+$/.test(focused)) body.querySelector('[data-driver="' + focused + '"]')?.focus();
    }

    function clockValue(data, at) {
        if (data.laps?.CurrentLap != null) {
            return tr('دور ', 'Lap ') + data.laps.CurrentLap + ' / ' + display(data.laps.TotalLaps);
        }
        const clock = data.clock;
        const parts = clock?.Remaining?.split(':').map(Number);
        if (parts?.length !== 3 || !parts.every(Number.isFinite)) return '';
        const source = Date.parse(clock.Utc);
        const elapsed = clock.Extrapolating && Number.isFinite(source) && at ? Math.max(0, at - source / 1000) : 0;
        const total = Math.max(0, Math.ceil(parts[0] * 3600 + parts[1] * 60 + parts[2] - elapsed));
        return [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60]
            .map(value => String(value).padStart(2, '0')).join(':');
    }

    function render() {
        const {data = {}, status, last, at} = current;
        const sessions = {
            Race: ['مسابقه', 'Race'], Qualifying: ['تعیین‌خط', 'Qualifying'], Sprint: ['اسپرینت', 'Sprint'],
            'Sprint Qualifying': ['تعیین‌خط اسپرینت', 'Sprint Qualifying'],
            'Practice 1': ['تمرین اول', 'Practice 1'], 'Practice 2': ['تمرین دوم', 'Practice 2'],
            'Practice 3': ['تمرین سوم', 'Practice 3'],
        };
        const session = Object.hasOwn(sessions, data.session) ? sessions[data.session] : null;
        const phase = /Qualifying/i.test(data.session || '') && [1, 2, 3].includes(data.stage)
            ? (/Sprint/i.test(data.session) ? 'SQ' : 'Q') + data.stage : '';
        element('live-session').textContent = [data.event, session ? tr(...session) : data.session, phase]
            .filter(Boolean).join(' · ');
        element('live-board-session').textContent = element('live-session').textContent;
        element('live-fullscreen').textContent = document.fullscreenElement
            ? tr('خروج از تمام‌صفحه', 'Exit full screen') : tr('تمام‌صفحه', 'Full screen');
        element('live-state').textContent = tr(...(states[status] || states.error));
        element('live-state').dataset.state = status;
        element('live-track').textContent = Object.hasOwn(trackStates, data.track) ? tr(...trackStates[data.track]) : '';
        element('live-track').dataset.flag = data.track || '';
        element('live-clock').textContent = clockValue(data, at);
        element('live-last').textContent = last ? tr('آخرین دریافت ', 'Last received ')
            + new Intl.DateTimeFormat(tr('fa-IR', 'en-GB'), {hour: '2-digit', minute: '2-digit', second: '2-digit'})
                .format(new Date(last * 1000)) : '';
        const age = current.age;
        const quality = !Number.isFinite(age) || !['live', 'buffering', 'stale'].includes(status)
            ? '' : age < 5 ? 'good' : age < 15 ? 'slow' : 'poor';
        element('live-quality').dataset.quality = quality;
        element('live-quality').textContent = quality ? tr(...{
            good: ['دریافت منظم', 'Fresh'], slow: ['دریافت کند', 'Delayed'], poor: ['دادهٔ قدیمی', 'Stale'],
        }[quality]) + ' · ' + Math.floor(age) + 's' : '';
        element('live-latency').textContent = tr('تأخیر منبع ', 'Feed lag ') +
            (quality && Number.isFinite(current.latency) && current.latency >= 0
                ? current.latency.toFixed(2) + 's' : '—');
        element('live-start').disabled = busy || !['idle', 'auth', 'refused', 'error'].includes(status);
        element('live-stop').disabled = busy || status === 'idle';
        renderPlayback();
        renderPanels(data);
        const rows = data.rows || [];
        renderRows(rows);
        element('live-sector-note').hidden = !rows.some(row => row.sectors?.some(sector => sector.Previous));
        element('live-empty').hidden = rows.length > 0;
        element('live-empty').textContent = status === 'idle'
            ? tr('برای دریافت جدول جلسهٔ جاری، اتصال را بزن.', 'Connect to load the current timing table.')
            : tr('در این نما هنوز زمان راننده‌ها موجود نیست.', 'Driver timing is not available in this view yet.');
        const messages = data.messages || [];
        const signature = JSON.stringify(messages);
        if (signature === renderedMessages) return;
        renderedMessages = signature;
        element('live-messages').replaceChildren(...(messages.length ? messages : [
            {Message: tr('هنوز پیامی دریافت نشده.', 'No race control messages yet.')},
        ]).map(item => {
            const entry = document.createElement('li');
            entry.dir = 'auto';
            const time = item.Utc?.match(/T(\d{2}:\d{2}:\d{2})/)?.[1];
            entry.textContent = [time && time + ' UTC', item.Message].filter(Boolean).join(' · ');
            return entry;
        }));
    }

    async function poll() {
        if (!active || requesting || busy) return;
        requesting = true;
        const params = new URLSearchParams({delay: playback.delay});
        if (playback.cursor !== null) params.set('at', playback.cursor);
        try {
            const response = await fetch('live-state?' + params);
            if (!response.ok) throw new Error('Live state unavailable');
            current = await response.json();
            if (current.status === 'live') monitor(current.data, current.at);
        } catch {
            current = {...current, status: 'error'};
        } finally {
            requesting = false;
        }
        render();
    }

    async function command(action) {
        if (busy) return;
        busy = true;
        render();
        try {
            const response = await fetch('live-' + action, {method: 'POST'});
            if (!response.ok) throw new Error('Live command failed');
            if (action === 'stop') {
                current = {status: 'idle'};
                syncPlayback({delay: 0, cursor: null});
            }
        } catch {
            current = {...current, status: 'error'};
        } finally {
            busy = false;
        }
        render();
        poll();
    }

    tab.addEventListener('click', () => show(!active));
    element('live-fullscreen').addEventListener('click', async () => {
        const button = element('live-fullscreen');
        try {
            if (document.fullscreenElement) await document.exitFullscreen();
            else await element('live-board').requestFullscreen();
        } catch {
            button.title = tr('تمام‌صفحه در این پنجره در دسترس نیست', 'Full screen is unavailable in this window');
        }
    });
    document.addEventListener('fullscreenchange', render);
    element('live-start').addEventListener('click', () => command('start'));
    element('live-stop').addEventListener('click', () => command('stop'));
    delay.addEventListener('change', () => {
        const offset = Math.max(0, Math.min(maxDelay, Math.round(Number(delay.value) || 0)));
        syncPlayback({delay: offset, cursor: null});
    });
    element('live-now').addEventListener('click', () => syncPlayback({delay: 0, cursor: null}));
    element('live-back').addEventListener('click', () => seek(lag() + 5));
    element('live-forward').addEventListener('click', () => seek(lag() - 5));
    element('live-play').addEventListener('click', () => {
        if (playback.cursor === null && current.at) syncPlayback({delay: lag(), cursor: current.at});
        else syncPlayback({delay: lag(), cursor: null});
    });
    element('live-seek').addEventListener('input', event => seek(available() - Number(event.target.value)));
    element('live-drivers').addEventListener('click', event => {
        const number = event.target.closest('button[data-compare]')?.dataset.compare;
        if (!number) return;
        if (compared.has(number)) compared.delete(number);
        else if (compared.size < 4) compared.add(number);
        bus.postMessage({drivers: [...compared]});
        render();
    });
    bus.addEventListener('message', ({data}) => {
        if (data.request && active) bus.postMessage({playback, drivers: [...compared]});
        if (data.pins) applyPins(data.pins);
        if (data.playback) syncPlayback(data.playback, false);
        if (data.drivers) {
            compared.clear();
            for (const driver of data.drivers) compared.add(driver);
            render();
        }
    });
    element('live-table').addEventListener('click', event => {
        const driver = event.target.closest('button[data-driver]')?.dataset.driver;
        if (!driver) return;
        if (pinned.has(driver)) pinned.delete(driver);
        else pinned.add(driver);
        savePins();
        render();
    });
    element('live-alerts').onclick = async () => {
        previous = undefined;
        if (sound) {
            sound.close();
            sound = null;
        } else {
            sound = new AudioContext();
            await sound.resume();
            tone(800, 1);
        }
        element('live-alerts').setAttribute('aria-pressed', String(Boolean(sound)));
        localize();
    };
    fetch('live-pins').then(response => response.json()).then(values => {
        if (!pinRevision && Array.isArray(values)) applyPins(values);
    }).catch(() => {});
    document.addEventListener('telemetry-language-change', localize);
    if (detached) {
        element('layout-save').hidden = element('layout-restore').hidden = true;
        element('updates').hidden = element('live-alerts').hidden = true;
        tab.hidden = element('live-detach').hidden = true;
        if (singlePanel) {
            panel.classList.add('live-single-panel');
            for (const widget of panel.querySelectorAll('[data-live-panel]')) widget.hidden = widget.dataset.livePanel !== singlePanel;
        }
        show(true);
        bus.postMessage({request: true});
    } else {
        localize();
    }
    setInterval(poll, 1000);
})();

'use strict';

const root = document.querySelector('.hlt');
const statusLine = document.querySelector('#app-status');
const sync = document.querySelector('#sync');
let catalogSignature = '';
let pollTimer;
let polling = false;

async function request(route, options) {
    const response = await fetch(route, options);
    if (!response.ok) throw new Error('Telemetry request failed');
    return response.json();
}

async function start() {
    const initial = await request('catalog').catch(() => null);
    root.dataset.catalog = JSON.stringify(initial?.catalog || {});
    const script = document.createElement('script');
    script.src = 'telemetry.js';
    script.onload = () => {
        if (initial) updateCatalog(initial);
        poll();
    };
    script.onerror = () => {
        statusLine.textContent = 'فهرست جلسات باز نشد. برنامه را دوباره باز کنید.';
    };
    document.head.append(script);
}

function updateCatalog(data) {
    const signature = JSON.stringify([data.catalog, data.sync.phase]);
    if (signature !== catalogSignature) {
        catalogSignature = signature;
        root.dispatchEvent(new CustomEvent('catalog-update', {detail: data}));
    }
    const {phase, detail} = data.sync;
    const labels = {
        catalog: `دریافت فهرست فصل ${detail}`,
        retry: 'در انتظار به‌روزرسانی فهرست',
        restricted: 'دسترسی عمومی OpenF1 موقتاً محدود است',
        unauthorized: 'اتصال OpenF1 تأیید نشد',
        idle: 'فهرست جلسات به‌روز است',
    };
    statusLine.textContent = labels[phase] || labels.idle;
    statusLine.dataset.phase = phase || 'idle';
}

async function poll() {
    if (polling) return;
    polling = true;
    clearTimeout(pollTimer);
    let interval = 1500;
    try {
        const data = await request('catalog');
        updateCatalog(data);
        interval = data.sync.phase === 'catalog' ? 500 : 5000;
    } catch {
        statusLine.textContent = 'وضعیت همگام‌سازی در دسترس نیست.';
    } finally {
        polling = false;
        pollTimer = setTimeout(poll, interval);
    }
}

document.getElementById('updates').onclick = () => { location.href = 'updates'; };
sync.addEventListener('click', async () => {
    sync.disabled = true;
    try {
        await request('refresh', {method: 'POST'});
        await poll();
    } catch {
        statusLine.textContent = 'درخواست همگام‌سازی ثبت نشد.';
    } finally {
        sync.disabled = false;
    }
});
document.addEventListener('contextmenu', event => {
    if (!event.target.closest('input:not([type=range]):not([type=checkbox]), textarea')) event.preventDefault();
});
telemetryLocale.initialize().then(() => {
    if (new URLSearchParams(location.search).get('view') !== 'live') start();
});

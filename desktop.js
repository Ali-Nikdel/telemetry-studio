'use strict';

const root = document.querySelector('.hlt');
const statusLine = document.querySelector('#app-status');
const sync = document.querySelector('#sync');
let catalogSignature = '';

async function request(route, options) {
    const response = await fetch(route, options);
    if (!response.ok) throw new Error('Telemetry request failed');
    return response.json();
}

async function start() {
    try {
        const data = await request('catalog');
        root.dataset.catalog = JSON.stringify(data.catalog);
        const script = document.createElement('script');
        script.src = 'telemetry.js';
        document.head.append(script);
        updateCatalog(data);
        setInterval(poll, 8000);
    } catch {
        statusLine.textContent = 'فهرست جلسات باز نشد. برنامه را دوباره باز کنید.';
    }
}

function updateCatalog(data) {
    const signature = JSON.stringify(data.catalog);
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
    try {
        updateCatalog(await request('catalog'));
    } catch {
        statusLine.textContent = 'وضعیت همگام‌سازی در دسترس نیست.';
    }
}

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
telemetryLocale.initialize().then(start);

'use strict';

const telemetryLocale = (() => {
    const dialog = document.querySelector('#language-dialog');
    const open = document.querySelector('#language-open');
    const status = document.querySelector('#language-status');
    const buttons = [...dialog.querySelectorAll('[data-language]')];
    const attributes = ['aria-label', 'placeholder', 'title'];
    const originals = new WeakMap();
    const persianDigits = '۰۱۲۳۴۵۶۷۸۹';
    let language = 'fa';
    let selected = false;
    let saving = false;

    const patterns = [
        [/^دریافت فهرست فصل (.+)$/u, 'Refreshing $1 sessions'],
        [/^تلاش خودکار بعدی در ([\d,]+) ثانیه$/u, 'Retrying in $1 seconds'],
        [/^دور ([\d,]+)$/u, 'Lap $1'],
        [/^حذف دور (.+)$/u, 'Remove lap $1'],
        [/^1 دور انتخاب شده$/u, '1 lap selected'],
        [/^([\d,]+) دور انتخاب شده$/u, '$1 laps selected'],
        [/^1 راننده$/u, '1 driver'],
        [/^([\d,]+) راننده$/u, '$1 drivers'],
        [/^1 جلسه$/u, '1 session'],
        [/^([\d,]+) جلسه$/u, '$1 sessions'],
        [/^([\d,]+) از ([\d,]+) دور بررسی شد$/u, '$1 of $2 laps processed'],
        [/^1 دور آماده · ([\d,]+) راننده در جلسه$/u, '1 lap ready · $1 drivers in session'],
        [/^([\d,]+) دور آماده · ([\d,]+) راننده در جلسه$/u, '$1 laps ready · $2 drivers in session'],
        [/^دورهای دریافت‌شده نمایش داده شدند\. دریافت این دورها ممکن نشد: (.+)$/u, 'Some laps could not be loaded: $1'],
        [/^دور مرجع: (.+)$/u, 'Reference lap: $1'],
        [/^تفاوت احتمالی چیدمان با دور مرجع: (.+) · اختلاف زمان این دورها نمایش داده نمی‌شود\.$/u,
            'Possible layout change compared with the reference lap: $1 · Time deltas are hidden for these laps.'],
        [/^زوم روی پیچ (.+)$/u, 'Zoom to corner $1'],
        [/^مقایسهٔ «(.+)» حذف شود؟$/u, 'Delete the comparison “$1”?'],
        [/^(.+) — دور منطبق ندارد$/u, '$1 — No matching laps'],
    ];

    function translate(value) {
        if (language !== 'en') return value;
        const text = value.trim();
        if (!text) return value;
        let english = telemetryEnglish.get(text);
        if (english === undefined) {
            const normalized = text.replace(/[۰-۹]/gu, digit => String(persianDigits.indexOf(digit)))
                .replaceAll('٪', '%').replaceAll('٬', ',').replace(/\u200e|\u200f/gu, '');
            const rule = patterns.find(([pattern]) => pattern.test(normalized));
            if (rule) english = normalized.replace(...rule);
            else if (text.startsWith('نمودار ') && telemetryEnglish.has(text.slice(7))) {
                english = telemetryEnglish.get(text.slice(7)) + ' chart';
            } else if (normalized.includes(' · ')) {
                english = normalized.split(' · ').map(chunk => telemetryEnglish.get(chunk) || chunk).join(' · ');
            } else if (/^[0-9.,%+\s−-]+$/u.test(normalized)) english = normalized;
        }
        if (english === undefined) return value;
        const start = value.indexOf(text);
        return value.slice(0, start) + english + value.slice(start + text.length);
    }

    function localize(node, key, current, set) {
        if (!current) return;
        let values = originals.get(node);
        const prior = values?.[key];
        const original = prior?.rendered === current ? prior.original : current;
        if (!prior && !/[آ-ی۰-۹٪]/u.test(original)) return;
        const rendered = translate(original);
        if (!values) originals.set(node, values = {});
        values[key] = {original, rendered};
        if (rendered !== current) set(rendered);
    }

    function textNode(node) {
        const parent = node.parentElement;
        if (!parent || parent.closest('[data-language-fixed], [data-language-verbatim], script, style')) return;
        localize(node, 'text', node.data, value => { node.data = value; });
    }

    function attribute(node, name) {
        if (node.closest('[data-language-fixed]')) return;
        localize(node, name, node.getAttribute(name), value => node.setAttribute(name, value));
    }

    function scan(node) {
        if (node.nodeType === Node.TEXT_NODE) { textNode(node); return; }
        if (node.nodeType !== Node.ELEMENT_NODE || node.closest('[data-language-fixed], script, style')) return;
        for (const name of attributes) attribute(node, name);
        for (const child of node.childNodes) scan(child);
    }

    function apply(choice) {
        language = choice;
        document.documentElement.lang = choice;
        document.documentElement.dir = choice === 'fa' ? 'rtl' : 'ltr';
        for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.language === choice));
        scan(document.body);
        document.dispatchEvent(new Event('telemetry-language-change'));
    }

    function show() {
        status.hidden = true;
        if (!dialog.open) dialog.showModal();
        (selected ? buttons.find(button => button.dataset.language === language) : buttons[0])?.focus();
    }

    async function choose(choice) {
        if (saving) return;
        saving = true;
        buttons.forEach(button => { button.disabled = true; });
        try {
            const response = await fetch('language', {method: 'POST', headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({language: choice})});
            if (!response.ok) throw new Error('Save failed');
            selected = true;
            apply(choice);
            dialog.close();
        } catch {
            status.textContent = 'ذخیرهٔ زبان انجام نشد / Could not save language';
            status.hidden = false;
        } finally {
            saving = false;
            buttons.forEach(button => { button.disabled = false; });
            if (dialog.open) buttons.find(button => button.dataset.language === choice)?.focus();
        }
    }

    async function initialize() {
        const observer = new MutationObserver(records => {
            for (const record of records) {
                if (record.type === 'attributes') attribute(record.target, record.attributeName);
                else if (record.type === 'characterData') textNode(record.target);
                else for (const node of record.addedNodes) scan(node);
            }
        });
        observer.observe(document.body, {subtree: true, childList: true, characterData: true, attributeFilter: attributes});
        try {
            const response = await fetch('language');
            const data = await response.json();
            if (['fa', 'en'].includes(data.language)) {
                selected = true;
                apply(data.language);
                return;
            }
        } catch {}
        show();
        await new Promise(resolve => dialog.addEventListener('close', resolve, {once: true}));
    }

    open.addEventListener('click', show);
    buttons.forEach(button => button.addEventListener('click', () => choose(button.dataset.language)));
    dialog.addEventListener('cancel', event => { if (!selected || saving) event.preventDefault(); });

    return {initialize, translate};
})();

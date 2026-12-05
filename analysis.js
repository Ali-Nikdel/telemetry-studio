'use strict';

const telemetryAnalysis = (() => {
    const aliases = {
        'abu dhabi': 'ابوظبی یاس مارینا', yas: 'یاس ابوظبی', bahrain: 'بحرین صخیر',
        monaco: 'موناکو مونت کارلو', silverstone: 'سیلورستون بریتانیا انگلیس',
        monza: 'مونزا ایتالیا', suzuka: 'سوزوکا ژاپن', singapore: 'سنگاپور مارینا بی',
        spa: 'اسپا بلژیک', qatar: 'قطر لوسیل', miami: 'میامی', austin: 'آستین آمریکا',
        brazil: 'برزیل اینترلاگوس', sao: 'برزیل سائوپائولو', vegas: 'لاس وگاس',
        baku: 'باکو آذربایجان', melbourne: 'ملبورن استرالیا', madrid: 'مادرید اسپانیا',
        barcelona: 'بارسلونا اسپانیا', montreal: 'مونترال کانادا', hungaroring: 'مجارستان بوداپست',
        jeddah: 'جده عربستان', zandvoort: 'زاندفورت هلند', mexico: 'مکزیک',
        austria: 'اتریش ردبول', shanghai: 'شانگهای چین', imola: 'ایمولا',
        ver: 'ورشتپن ورستپن مکس', nor: 'نوریس لندو', pia: 'پیاستری اسکار', lec: 'لکلرک شارل',
        ham: 'همیلتون لوئیس', rus: 'راسل جورج', alo: 'آلونسو فرناندو', sai: 'ساینز کارلوس',
        alb: 'آلبون الکس', ant: 'آنتونلی کیمی', had: 'حجار ایساك ایزاک', per: 'پرز چکو سرجیو',
        str: 'استرول لنس', gas: 'گسلی پیر', oco: 'اوکون استبان', hul: 'هالکنبرگ نیک',
        law: 'لاوسون لیام', bea: 'برمن الیور', bor: 'بورتولتو گابریل', col: 'کولاپینتو فرانکو',
        bot: 'بوتاس والتری', tsu: 'سونودا تسونودا یوکی',
    };

    function fold(value) {
        return String(value ?? '').normalize('NFKD').replace(/\p{Mark}/gu, '').toLowerCase()
            .replace(/[\u200c\u200d]/g, ' ').replace(/ي/g, 'ی').replace(/ك/g, 'ک')
            .replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit))).trim();
    }

    function matches(query, ...fields) {
        const words = fold(query).split(/\s+/).filter(Boolean);
        if (!words.length) return true;
        const source = fold(fields.join(' '));
        const expanded = source + ' ' + Object.entries(aliases)
            .filter(([key]) => new RegExp('(?:^|[^a-z])' + key + '(?:$|[^a-z])').test(source))
            .map(([, value]) => value).join(' ');
        return words.every(word => expanded.includes(word));
    }

    function cornerRanges(corners) {
        const sorted = [...corners].sort((a, b) => a.index - b.index);
        return sorted.map((corner, i) => ({
            ...corner,
            from: i ? Math.floor((sorted[i - 1].index + corner.index) / 2) : Math.max(0, corner.index - 9),
            to: i < sorted.length - 1 ? Math.floor((corner.index + sorted[i + 1].index) / 2) : Math.min(300, corner.index + 9),
        }));
    }

    function layoutDifference(first, second) {
        if (first?.points?.length !== 301 || second?.points?.length !== 301) return 'unknown';
        if (first.complete && second.complete &&
            first.corners.map(x => x.label).join() !== second.corners.map(x => x.label).join()) return 'different';
        const center = points => {
            const [cx, cy] = points.reduce(([x, y], [px, py]) => [x + px, y + py], [0, 0]).map(n => n / points.length);
            return points.map(([x, y]) => [x - cx, y - cy]);
        };
        const a = center(first.points.slice(0, 300)), b = center(second.points.slice(0, 300));
        const power = b.reduce((sum, [x, y]) => sum + x * x + y * y, 0);
        if (!power) return 'unknown';
        for (let offset = -6; offset <= 6; offset++) {
            const shifted = i => b[(i + offset + b.length) % b.length];
            let dot = 0, cross = 0;
            a.forEach(([x, y], i) => {
                const [u, v] = shifted(i);
                dot += x * u + y * v;
                cross += x * v - y * u;
            });
            const errors = a.map(([x, y], i) => {
                const [u, v] = shifted(i);
                return Math.hypot(x - (dot * u + cross * v) / power, y - (dot * v - cross * u) / power);
            });
            if (Math.sqrt(errors.reduce((sum, error) => sum + error * error, 0) / errors.length) <= .027 &&
                Math.max(...errors) <= .085) return 'matching';
        }
        return 'different';
    }

    function slope(laps) {
        if (laps.length < 3 || !laps.every(lap => Number.isFinite(lap.age))) return null;
        const n = laps.length;
        const meanX = laps.reduce((sum, lap) => sum + lap.age, 0) / n;
        const meanY = laps.reduce((sum, lap) => sum + lap.time, 0) / n;
        const spread = laps.reduce((sum, lap) => sum + (lap.age - meanX) ** 2, 0);
        return spread ? laps.reduce((sum, lap) => sum + (lap.age - meanX) * (lap.time - meanY), 0) / spread : null;
    }

    return {matches, cornerRanges, layoutDifference, slope};
})();

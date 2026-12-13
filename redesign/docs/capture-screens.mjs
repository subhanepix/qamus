#!/usr/bin/env node
// Captures every Qamus Mac UI screen & state across Light and Dark themes at 1100x700 and 1600x1000.
// Usage:
//   node redesign/docs/capture-screens.mjs --phase before
//   node redesign/docs/capture-screens.mjs --phase after [--only desk,text-reader] [--perf]
// Faster loops: [--out DIR] [--themes light,dark,sepia] [--vps 1600x1000,1100x700] [--scale 1] [--jpg] [--rich]
// --mac draws what the Swift shell adds (traffic lights, toolbar buttons, safe area), so layouts can be judged as installed.
// --check runs every route, shortcut and button through check-behaviour.mjs on the same sample data, instead of taking shots.
// --rich seeds a realistic library (9 texts, 34 cards, 6 folders, 3 weeks of history) and adds the extra states.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');

const args = process.argv.slice(2);
const argVal = (flag, def = '') => {
  const i = args.indexOf(flag);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
};
const phase = argVal('--phase', 'before');
const onlySet = argVal('--only') ? new Set(argVal('--only').split(',').map(s => s.trim()).filter(Boolean)) : null;
const includeStyleguide = args.includes('--styleguide');
const runPerf = args.includes('--perf');
const runZoomTest = args.includes('--zoom-test');
const zoomSteps = [];
const outBase = argVal('--out') ? path.resolve(argVal('--out')) : path.join(__dirname, 'screenshots', phase);
const rich = args.includes('--rich');
const jpg = args.includes('--jpg');
const mac = args.includes('--mac');
const shotScale = Number(argVal('--scale', '2')) || 2;
const themeList = argVal('--themes', 'light,dark').split(',').map(x => x.trim()).filter(Boolean);
const vpList = argVal('--vps', '1600x1000,1100x700').split(',').map(x => x.trim()).filter(Boolean);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.ico': 'image/x-icon',
};

// Crisp vector SVG book page & cover rendered cleanly by Chromium without external image dependencies
const MOCK_BOOK_PAGE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1280" viewBox="0 0 900 1280">
  <rect width="900" height="1280" fill="#fbf9f3"/>
  <rect x="64" y="64" width="772" height="1152" fill="none" stroke="#c9bfa9" stroke-width="2"/>
  <text x="450" y="116" text-anchor="middle" font-family="Geeza Pro, Amiri, serif" font-size="24" fill="#3a3329">تفسير الجلالين الميسر — سورة فاطر</text>
  <line x1="90" y1="138" x2="810" y2="138" stroke="#d9d1bf" stroke-width="1.5"/>
  <text x="800" y="210" text-anchor="start" direction="rtl" font-family="Geeza Pro, Amiri, serif" font-size="30" fill="#181510">﴿إِن يَشَأْ يُذْهِبْكُمْ وَيَأْتِ بِخَلْقٍ جَدِيدٍ ١٦﴾</text>
  <text x="800" y="275" text-anchor="start" direction="rtl" font-family="Geeza Pro, Amiri, serif" font-size="26" fill="#221e18">يَا أَيُّهَا النَّاسُ أَنتُمُ الْفُقَرَاءُ إِلَى اللَّهِ بِكُلِّ حَالٍ،</text>
  <text x="800" y="335" text-anchor="start" direction="rtl" font-family="Geeza Pro, Amiri, serif" font-size="26" fill="#221e18">وَاللَّهُ هُوَ الْغَنِيُّ عَنْ خَلْقِهِ، الْحَمِيدُ الْمَحْمُودُ فِي صُنْعِهِ بِهِمْ.</text>
  <text x="800" y="395" text-anchor="start" direction="rtl" font-family="Geeza Pro, Amiri, serif" font-size="26" fill="#221e18">وَلَا يُنَبِّئُكَ بِأَحْوَالِ الدَّارَيْنِ مِثْلُ خَبِيرٍ عَالِمٍ.</text>
  <line x1="220" y1="930" x2="810" y2="930" stroke="#d9d1bf" stroke-width="1.2"/>
  <text x="800" y="980" text-anchor="start" direction="rtl" font-family="Geeza Pro, Amiri, serif" font-size="21" fill="#4a4236">(١) الغني: المستغني بذاته وصفاته وأفعاله عن جميع المخلوقات.</text>
  <text x="800" y="1025" text-anchor="start" direction="rtl" font-family="Geeza Pro, Amiri, serif" font-size="21" fill="#4a4236">(٢) الخلق الجديد: المحدث المغاير بالطاعة والاستسلام لأمر الله.</text>
</svg>`;

const MOCK_COVER_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="380" height="520" viewBox="0 0 380 520">
  <rect width="380" height="520" fill="#1b3a5c"/>
  <rect x="20" y="20" width="340" height="480" fill="none" stroke="#d4af37" stroke-opacity="0.45" stroke-width="2"/>
  <rect x="30" y="30" width="320" height="460" fill="none" stroke="#d4af37" stroke-opacity="0.22" stroke-width="1"/>
  <text x="190" y="220" text-anchor="middle" font-family="Geeza Pro, Amiri, serif" font-size="34" fill="#f7f2e7">تفسير الجلالين</text>
  <text x="190" y="268" text-anchor="middle" font-family="Geeza Pro, Amiri, serif" font-size="22" fill="#e2c97e">الميسر</text>
  <text x="190" y="420" text-anchor="middle" font-family="sans-serif" font-size="13" fill="#c6d3e3">CLASSICAL EXEGESIS · 635 PAGES</text>
</svg>`;

const MOCK_BOOKS = [
  {
    id: 'b_jalalayn',
    title: 'تفسير الجلالين الميسر',
    filename: 'Tafsir_al_Jalalayn.pdf',
    pageCount: 635,
    lastPage: 436,
    addedAt: Date.now() - 86400000 * 3,
    lastOpenedAt: Date.now() - 3600000,
    hasCover: true,
    verifiedPages: [435, 436],
  },
  {
    id: 'b_quduri',
    title: 'مختصر القدوري في الفقه الحنفي',
    filename: 'Mukhtasar_al_Quduri.pdf',
    pageCount: 312,
    lastPage: 87,
    addedAt: Date.now() - 86400000 * 7,
    lastOpenedAt: Date.now() - 86400000 * 2,
    hasCover: false,
    verifiedPages: [87],
  },
];

const MOCK_OVERLAY_436 = {
  bookId: 'b_jalalayn',
  page: 436,
  verified: true,
  engine: 'Hybrid Visual · gemma4:26b',
  fullText: 'إِن يَشَأْ يُذْهِبْكُمْ وَيَأْتِ بِخَلْقٍ جَدِيدٍ ١٦\nوَلَا يُنَبِّئُكَ بِأَحْوَالِ الدَّارَيْنِ مِثْلُ خَبِيرٍ',
  tokens: [
    { i: 0, w: 'إِن', sentence: 'إِن يَشَأْ يُذْهِبْكُمْ وَيَأْتِ بِخَلْقٍ جَدِيدٍ ١٦', surrounding: 'يَا أَيُّهَا النَّاسُ أَنتُمُ الْفُقَرَاءُ إِلَى اللَّهِ، إِن يَشَأْ يُذْهِبْكُمْ وَيَأْتِ بِخَلْقٍ جَدِيدٍ', x: 0.8365, y: 0.1371, width: 0.0364, height: 0.0410 },
    { i: 1, w: 'يَشَأْ', sentence: 'إِن يَشَأْ يُذْهِبْكُمْ وَيَأْتِ بِخَلْقٍ جَدِيدٍ ١٦', surrounding: 'يَا أَيُّهَا النَّاسُ أَنتُمُ الْفُقَرَاءُ إِلَى اللَّهِ، إِن يَشَأْ يُذْهِبْكُمْ وَيَأْتِ بِخَلْقٍ جَدِيدٍ', x: 0.7820, y: 0.1371, width: 0.0531, height: 0.0410 },
    { i: 2, w: 'يُذْهِبْكُمْ', sentence: 'إِن يَشَأْ يُذْهِبْكُمْ وَيَأْتِ بِخَلْقٍ جَدِيدٍ ١٦', surrounding: 'يَا أَيُّهَا النَّاسُ أَنتُمُ الْفُقَرَاءُ إِلَى اللَّهِ، إِن يَشَأْ يُذْهِبْكُمْ وَيَأْتِ بِخَلْقٍ جَدِيدٍ', x: 0.6924, y: 0.1371, width: 0.0881, height: 0.0410 },
    { i: 3, w: 'وَيَأْتِ', sentence: 'إِن يَشَأْ يُذْهِبْكُمْ وَيَأْتِ بِخَلْقٍ جَدِيدٍ ١٦', surrounding: 'يَا أَيُّهَا النَّاسُ أَنتُمُ الْفُقَرَاءُ إِلَى اللَّهِ، إِن يَشَأْ يُذْهِبْكُمْ وَيَأْتِ بِخَلْقٍ جَدِيدٍ', x: 0.6279, y: 0.1371, width: 0.0630, height: 0.0410 },
    { i: 4, w: 'بِخَلْقٍ', sentence: 'إِن يَشَأْ يُذْهِبْكُمْ وَيَأْتِ بِخَلْقٍ جَدِيدٍ ١٦', surrounding: 'يَا أَيُّهَا النَّاسُ أَنتُمُ الْفُقَرَاءُ إِلَى اللَّهِ، إِن يَشَأْ يُذْهِبْكُمْ وَيَأْتِ بِخَلْقٍ جَدِيدٍ', x: 0.5611, y: 0.1371, width: 0.0653, height: 0.0410 },
    { i: 5, w: 'جَدِيدٍ', sentence: 'إِن يَشَأْ يُذْهِبْكُمْ وَيَأْتِ بِخَلْقٍ جَدِيدٍ ١٦', surrounding: 'يَا أَيُّهَا النَّاسُ أَنتُمُ الْفُقَرَاءُ إِلَى اللَّهِ، إِن يَشَأْ يُذْهِبْكُمْ وَيَأْتِ بِخَلْقٍ جَدِيدٍ', x: 0.4932, y: 0.1371, width: 0.0665, height: 0.0410 },
    { i: 6, w: 'وَلَا', sentence: 'وَلَا يُنَبِّئُكَ بِأَحْوَالِ الدَّارَيْنِ مِثْلُ خَبِيرٍ.', surrounding: 'وَلَا يُنَبِّئُكَ بِأَحْوَالِ الدَّارَيْنِ مِثْلُ خَبِيرٍ عَالِمٍ.', x: 0.8612, y: 0.2852, width: 0.0321, height: 0.0355 },
    { i: 7, w: 'يُنَبِّئُكَ', sentence: 'وَلَا يُنَبِّئُكَ بِأَحْوَالِ الدَّارَيْنِ مِثْلُ خَبِيرٍ.', surrounding: 'وَلَا يُنَبِّئُكَ بِأَحْوَالِ الدَّارَيْنِ مِثْلُ خَبِيرٍ عَالِمٍ.', x: 0.8025, y: 0.2852, width: 0.0586, height: 0.0355 },
  ],
  schemaVersion: 3,
};

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlObj = new URL(req.url, 'http://127.0.0.1');
      const pathname = decodeURIComponent(urlObj.pathname);

      if (pathname === '/api/books') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(noData ? [] : MOCK_BOOKS));
        return;
      }
      if (pathname.endsWith('/cover')) {
        res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8' });
        res.end(MOCK_COVER_SVG);
        return;
      }
      if (/\/api\/books\/[^/]+\/page\/\d+\/image$/.test(pathname)) {
        res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8' });
        res.end(MOCK_BOOK_PAGE_SVG);
        return;
      }
      if (/\/api\/books\/[^/]+\/page\/\d+\/overlay$/.test(pathname)) {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(MOCK_OVERLAY_436));
        return;
      }
      if (/\/api\/books\/[^/]+\/outline$/.test(pathname)) {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify([
          { title: 'سورة فاطر', page: 435, depth: 0 },
          { title: 'تفسير الآيات ١٤–١٨', page: 436, depth: 1 },
        ]));
        return;
      }
      if (pathname === '/api/learn') {
        if (req.method === 'POST') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end('{"ok":true}');
        } else {
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(noData ? null : SAMPLE_LEARN_DATA));
        }
        return;
      }
      if (pathname === '/api/history') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"ok":true}');
        return;
      }
      if (pathname === '/api/context') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ work: 'Tafsīr al-Jalālayn', genre: 'tafsīr', topic: 'Sūrat Fāṭir 35:15–16', terms: [] }));
        return;
      }
      if (pathname === '/api/decode-bridge') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end('{}');
        return;
      }
      if (pathname === '/api/root-essence') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ root: 'ذهب', core: 'Passing away, departing, going from one state or place to another.', thread: 'Every derivative turns on motion away or disappearance.' }));
        return;
      }

      let rel = pathname;
      if (rel.endsWith('/')) rel += 'index.html';
      const file = path.join(REPO_ROOT, rel);
      if (!file.startsWith(REPO_ROOT + path.sep) || /[\\/](node_modules|\.git)([\\/]|$)/.test(rel)) {
        res.writeHead(404).end();
        return;
      }
      fs.stat(file, (err, st) => {
        if (err || !st.isFile()) { res.writeHead(404).end('not found'); return; }
        res.writeHead(200, {
          'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
          'Content-Length': st.size,
          'Cache-Control': 'no-cache',
        });
        fs.createReadStream(file).pipe(res);
      });
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

const SAMPLE_DESK_DATA = {
  texts: [
    {
      id: 'txt_tafsir',
      title: 'تفسير سورة فاطر — الجلالين',
      note: 'Tafsīr · Classical Exegesis',
      source: 'book',
      created: Date.now() - 86400000 * 2,
      opened: Date.now() - 120000,
      looked: ['يذهبكم', 'ينبئك', 'الفقراء', 'الغني'],
      body: '﴿يَا أَيُّهَا النَّاسُ أَنتُمُ الْفُقَرَاءُ إِلَى اللَّهِ وَاللَّهُ هُوَ الْغَنِيُّ الْحَمِيدُ﴾ بِكُلِّ حَالٍ، وَالْمُسْتَغْنِي بِذَاتِهِ وَصِفَاتِهِ وَأَفْعَالِهِ.\n\n﴿إِن يَشَأْ يُذْهِبْكُمْ وَيَأْتِ بِخَلْقٍ جَدِيدٍ﴾ أَيْ يُهْلِكْكُمْ وَيُوجِدْ خَلْقًا مُغَايِرًا لَكُمْ بِالطَّاعَةِ وَالِاسْتِسْلَامِ.\n\n---\n(١) الغَنِيُّ: الْمُسْتَغْنِي عَنْ جَمِيعِ مَخْلُوقَاتِهِ.',
    },
    {
      id: 'txt_quduri',
      title: 'كتاب الطهارة — مختصر القدوري',
      note: 'Fiqh · Ḥanafī Jurisprudence',
      source: 'paste',
      created: Date.now() - 86400000 * 5,
      opened: Date.now() - 3600000 * 6,
      looked: ['الوضوء', 'الغدير'],
      body: 'فَإِنَّهُ لَا يَدْرِي أَيْنَ بَاتَتْ يَدُهُ. وَأَمَّا الْمَاءُ الْجَارِي إِذَا وَقَعَتْ فِيهِ نَجَاسَةٌ جَازَ الْوُضُوءُ مِنْهُ إِذَا لَمْ يُرَ لَهَا أَثَرٌ لِأَنَّهَا لَا تَسْتَقِرُّ مَعَ جَرَيَانِ الْمَاءِ.',
    },
    {
      id: 'txt_adab',
      title: 'في المكتبة',
      note: 'Modern Standard Arabic',
      source: 'sample',
      created: Date.now() - 86400000 * 9,
      opened: Date.now() - 86400000,
      looked: ['المكتبة', 'مفتاح'],
      body: 'كَانَ الطَّالِبُ يَقْرَأُ كِتَابًا قَدِيمًا فِي الْمَكْتَبَةِ، فَلَمَّا وَجَدَ كَلِمَةً لَا يَعْرِفُهَا فَتَحَ الْقَامُوسَ وَبَحَثَ عَنْ جَذْرِهَا.',
    },
  ],
  settings: { theme: 'light', arFont: 'amiri', size: 'm' },
};

// --rich: volumes a real student has after a few weeks. Short public-domain style classical sentences, nothing personal.
const RICH_TEXTS = [
  ['txt_niyya', 'حديث النية — الأربعون النووية', 'Ḥadīth · al-Arbaʿūn', 'paste', 1, 'إِنَّمَا الْأَعْمَالُ بِالنِّيَّاتِ، وَإِنَّمَا لِكُلِّ امْرِئٍ مَا نَوَى، فَمَنْ كَانَتْ هِجْرَتُهُ إِلَى اللَّهِ وَرَسُولِهِ فَهِجْرَتُهُ إِلَى اللَّهِ وَرَسُولِهِ.', ['هجرته', 'نوى']],
  ['txt_ajurrum', 'باب الكلام — الآجرومية', 'Naḥw · al-Ājurrūmiyya', 'scan', 2, 'الْكَلَامُ هُوَ اللَّفْظُ الْمُرَكَّبُ الْمُفِيدُ بِالْوَضْعِ، وَأَقْسَامُهُ ثَلَاثَةٌ: اسْمٌ، وَفِعْلٌ، وَحَرْفٌ جَاءَ لِمَعْنًى.', ['المركب', 'الوضع', 'المفيد']],
  ['txt_salah', 'فرائض الصلاة', '', 'scan', 4, 'فَرَائِضُ الصَّلَاةِ سِتَّةٌ: التَّحْرِيمَةُ، وَالْقِيَامُ، وَالْقِرَاءَةُ، وَالرُّكُوعُ، وَالسُّجُودُ، وَالْقَعْدَةُ الْأَخِيرَةُ مِقْدَارَ التَّشَهُّدِ.', ['التحريمة', 'القعدة']],
  ['txt_hikma', 'من كلام الحكماء', 'Adab', 'paste', 8, 'مَنْ طَلَبَ الْعِلْمَ وَلَمْ يَصْبِرْ عَلَى ذُلِّ التَّعَلُّمِ سَاعَةً بَقِيَ فِي ذُلِّ الْجَهْلِ أَبَدًا.', ['ذل']],
  ['txt_iman', 'كتاب الإيمان', 'Ḥadīth', 'scan', 12, 'الْإِيمَانُ أَنْ تُؤْمِنَ بِاللَّهِ وَمَلَائِكَتِهِ وَكُتُبِهِ وَرُسُلِهِ وَالْيَوْمِ الْآخِرِ، وَتُؤْمِنَ بِالْقَدَرِ خَيْرِهِ وَشَرِّهِ.', ['القدر']],
  ['txt_buyu', 'كتاب البيوع', 'Fiqh', 'scan', 16, 'الْبَيْعُ يَنْعَقِدُ بِالْإِيجَابِ وَالْقَبُولِ إِذَا كَانَا بِلَفْظِ الْمَاضِي، وَإِذَا أَوْجَبَ أَحَدُ الْمُتَعَاقِدَيْنِ الْبَيْعَ فَالْآخَرُ بِالْخِيَارِ.', ['ينعقد', 'الإيجاب', 'الخيار', 'المتعاقدين']],
];
const RICH_CARDS = [
  ['هِجْرَة', 'هِجْرَة', 'ه ج ر', 'emigration, migration', 'f_hadith', 2, 5], ['نَوَى', 'نَوَى', 'ن و ي', 'to intend, purpose, resolve', 'f_hadith', 3, 9],
  ['امْرِئٍ', 'اِمْرُؤ', 'م ر أ', 'man, person', 'f_hadith', 0, -1], ['الْمُرَكَّب', 'مُرَكَّب', 'ر ك ب', 'composed, compound, complex', 'f_nahw', 2, 3],
  ['الْمُفِيد', 'مُفِيد', 'ف ي د', 'useful, beneficial; conveying a complete meaning', 'f_nahw', 4, 20], ['الْوَضْع', 'وَضْع', 'و ض ع', 'laying down; convention, coinage', 'f_nahw', 1, -1],
  ['اللَّفْظ', 'لَفْظ', 'ل ف ظ', 'utterance, articulation; word', 'f_nahw', 5, 31], ['حَرْف', 'حَرْف', 'ح ر ف', 'edge; letter; particle', 'f_nahw', 3, 11],
  ['فَرَائِض', 'فَرِيضَة', 'ف ر ض', 'religious duty, obligation', 'f_fiqh', 3, 7], ['الْقِيَام', 'قِيَام', 'ق و م', 'standing; performance', 'f_fiqh', 2, 2],
  ['الْقِرَاءَة', 'قِرَاءَة', 'ق ر أ', 'recitation, reading', 'f_fiqh', 4, 15], ['الرُّكُوع', 'رُكُوع', 'ر ك ع', 'bowing (in prayer)', 'f_fiqh', 2, -1],
  ['مِقْدَار', 'مِقْدَار', 'ق د ر', 'measure, extent, amount', 'f_fiqh', 1, -1], ['طَلَبَ', 'طَلَبَ', 'ط ل ب', 'to seek, look for, request', 'f_adab', 5, 40],
  ['يَصْبِر', 'صَبَرَ', 'ص ب ر', 'to be patient, endure', 'f_adab', 3, 12], ['ذُلّ', 'ذُلّ', 'ذ ل ل', 'lowliness, humiliation', 'f_adab', 0, -1],
  ['الْجَهْل', 'جَهْل', 'ج ه ل', 'ignorance', 'f_adab', 3, 6], ['أَبَدًا', 'أَبَدًا', 'أ ب د', 'always, forever; never (with neg.)', 'f_adab', 2, 4],
  ['مَلَائِكَة', 'مَلَك', 'م ل ك', 'angel', 'f_hadith', 4, 22], ['الْقَدَر', 'قَدَر', 'ق د ر', 'divine decree, predestination', 'f_hadith', 2, -1],
  ['يَنْعَقِد', 'اِنْعَقَدَ', 'ع ق د', 'to be contracted, concluded', 'f_buyu', 1, -1], ['الْإِيجَاب', 'إِيجَاب', 'و ج ب', 'offer (in a contract); obligation', 'f_buyu', 1, -1],
  ['الْقَبُول', 'قَبُول', 'ق ب ل', 'acceptance', 'f_buyu', 2, 3], ['الْخِيَار', 'خِيَار', 'خ ي ر', 'choice, option (to rescind a sale)', 'f_buyu', 1, -1],
  ['كَتَبَ', 'كَتَبَ', 'ك ت ب', 'to write, record', 'f_inbox', 5, 45], ['عِلْم', 'عِلْم', 'ع ل م', 'knowledge, science', 'f_inbox', 5, 38],
  ['نَزَلَ', 'نَزَلَ', 'ن ز ل', 'to descend, come down', 'f_inbox', 3, 10], ['غَفَرَ', 'غَفَرَ', 'غ ف ر', 'to forgive, pardon', 'f_inbox', 4, 18],
  ['حَكَمَ', 'حَكَمَ', 'ح ك م', 'to judge, rule', 'f_inbox', 3, 8], ['خَرَجَ', 'خَرَجَ', 'خ ر ج', 'to go out, leave', 'f_inbox', 4, 25],
];

const SAMPLE_LEARN_DATA = {
  v: 2,
  words: {
    'يذهبكم': { w: 'يُذْهِبْكُمْ', lookups: 3, hits: ['text:txt_tafsir|1', 'text:txt_tafsir|2', 'text:txt_quduri|1'], recalled: 0, forgot: 1, sticky: true, lastSeen: Date.now() - 300000 },
    'ينبئك': { w: 'يُنَبِّئُكَ', lookups: 2, hits: ['text:txt_tafsir|1', 'text:txt_tafsir|2'], recalled: 0, forgot: 0, sticky: false, lastSeen: Date.now() - 600000 },
  },
  roots: {},
  sessions: [
    { ts: Date.now() - 86400000, pct: 92, basis: 'uniq', pageKey: 'text:txt_quduri' },
    { ts: Date.now() - 3600000, pct: 97, basis: 'uniq', pageKey: 'text:txt_tafsir' },
  ],
  encounters: [
    {
      id: 'enc_1',
      word: 'يُذْهِبْكُمْ',
      headword: 'أَذْهَبَ',
      rootLetters: 'ذ ه ب',
      root: 'ذهب',
      rootType: 'sound',
      meaning: 'removes you / makes you pass away',
      sentence: 'إِن يَشَأْ يُذْهِبْكُمْ وَيَأْتِ بِخَلْقٍ جَدِيدٍ',
      pageKey: 'text:txt_tafsir',
      ts: Date.now() - 7200000,
      feats: { form: 'IV', pos: 'verb', tense: 'imperfect', voice: 'active' },
      buckets: ['form', 'meaning'],
    },
    {
      id: 'enc_2',
      word: 'يُنَبِّئُكَ',
      headword: 'نَبَّأَ',
      rootLetters: 'ن ب أ',
      root: 'نبأ',
      rootType: 'hamzated',
      meaning: 'informs you',
      sentence: 'وَلَا يُنَبِّئُكَ مِثْلُ خَبِيرٍ',
      pageKey: 'text:txt_tafsir',
      ts: Date.now() - 5000000,
      feats: { form: 'II', pos: 'verb', tense: 'imperfect', voice: 'active' },
      buckets: ['form', 'meaning'],
    },
  ],
  skills: {
    'ذهب:form': { due: Date.now() - 1000, interval: 1, reps: 1, ease: 2.5 },
    'نبأ:meaning': { due: Date.now() - 1000, interval: 1, reps: 1, ease: 2.5 },
  },
  flaggedLog: [],
  // Words worked out in Study mode: one right, one skipped, one missed at the root and one at the form.
  decodeLog: [
    { id: 'd1', at: Date.now() - 9e6, word: 'يُتَوَسَّلُ', headword: 'توسل', root: 'وسل', rootLetters: 'و س ل', rootType: 'assimilated', form: 'V', rootOk: true, formOk: true, conjOk: null, bypassed: false, gloss: 'to ingratiate o.s., curry favor, seek to gain access', sentence: '' },
    { id: 'd2', at: Date.now() - 8e6, word: 'يُؤَدِّي', headword: 'أدى', root: 'أدي', rootLetters: 'أ د ي', rootType: 'defective', form: 'II', rootOk: true, formOk: true, conjOk: null, bypassed: true, gloss: 'to convey, take, bring, lead, steer, channel…', sentence: '' },
    { id: 'd3', at: Date.now() - 7e6, word: 'يَتَّجِرُ', headword: 'اتجر', root: 'تجر', rootLetters: 'ت ج ر', rootType: 'sound', form: 'VIII', rootOk: true, formOk: false, conjOk: null, bypassed: false, gloss: 'he/it + trade', sentence: '' },
    { id: 'd4', at: Date.now() - 6e6, word: 'تَزُولَا', headword: 'زال', root: 'زول', rootLetters: 'ز و ل', rootType: 'hollow', form: 'I', rootOk: false, formOk: null, conjOk: null, bypassed: false, gloss: 'to move away or depart from their positions', sentence: '' },
  ],
  coverageLog: [11, 12, 12, 14, 15, 17, 18].map((pct, i) => ({ d: `2026-12-0${i + 1}`, t: Date.now() - (8 - i) * 864e5, pct, src: 'text:txt_tafsir' })),
  lastRead: { pageKey: 'text:txt_tafsir', at: Date.now() - 3600000 },
  settings: { scaffold: 'off' },
  savedAt: Date.now(),
};

const SAMPLE_ANALYSIS = {
  vocalized: 'يُذْهِبْكُمْ',
  partOfSpeech: 'Verb · Form IV · Jussive Active',
  arabicTag: 'فعل مضارع مجزوم (أَفْعَلَ)',
  root: 'ذ ه ب',
  meaningHere: 'He does away with you / removes you',
  contextNote: 'Usually "to go" in Form I; Form IV (أذهب) makes it transitive: "to remove, sweep away".',
  actingOnIt: [
    { particle: 'إِنْ', role: 'Conditional (شرطية)', effect: 'Places the verb in the jussive (مجزوم) as the apodosis/protasis.' },
  ],
  syntaxRole: 'فعل مضارع مجزوم جواب الشرط',
  arguments: [
    { relation: 'Direct Object (مفعول به)', arabic: 'ـكُمْ', note: '2nd m. pl. attached pronoun' },
  ],
  clauseTranslation: 'If He wills, He can do away with you and bring forth a new creation.',
  ambiguityNote: null,
  morphVerified: true,
  diacritizedLine: 'إِنْ يَشَأْ يُذْهِبْكُمْ وَيَأْتِ بِخَلْقٍ جَدِيدٍ',
  camelConfidence: 0.94,
  camelAgreement: 'agreed',
  camelAlternative: null,
};

let noData = false;
async function seedAppState(page, theme, empty = false) {
  await page.evaluate(async ({ theme, empty, deskSeed, learnSeed, richTexts, richCards }) => {
    if (!empty && richTexts) {
      const t0 = Date.now();
      deskSeed.texts.push(...richTexts.map(([id, title, note, source, days, body, looked]) => ({ id, title, note, source, body, looked, created: t0 - days * 86400000, opened: t0 - days * 80000000 })));
    }
    const desk = empty
      ? { texts: [], settings: { theme, arFont: 'amiri', size: 'm' } }
      : { ...deskSeed, settings: { theme, arFont: 'amiri', size: 'm' } };
    localStorage.setItem('qamus.desk.v1', JSON.stringify(desk));
    localStorage.setItem('qamus.learn.v2', JSON.stringify(empty ? { v: 2, words: {}, roots: {}, sessions: [], encounters: [], skills: {}, flaggedLog: [], settings: { scaffold: 'smart' } } : learnSeed));
    localStorage.removeItem('qamus.syncUser');

    if (window.QamusStore) {
      await window.QamusStore.init();
      const now = Date.now();
      window.QamusStore.mutate(d => {
        d.folders = [
          { id: 'f_inbox', name: 'Inbox', parent: null, createdAt: now - 86400000, updatedAt: now, deleted: false },
          ...(empty ? [] : [
            { id: 'f_fiqh', name: 'Fiqh & Uṣūl', parent: null, createdAt: now - 86400000 * 4, updatedAt: now, deleted: false },
            { id: 'f_tafsir', name: 'Tafsīr al-Jalālayn', parent: null, createdAt: now - 86400000 * 2, updatedAt: now, deleted: false },
            ...(richCards ? [
              { id: 'f_buyu', name: 'Kitāb al-Buyūʿ', parent: 'f_fiqh', createdAt: now - 86400000 * 3, updatedAt: now, deleted: false },
              { id: 'f_hadith', name: 'الأربعون النووية', parent: null, createdAt: now - 86400000 * 9, updatedAt: now, deleted: false },
              { id: 'f_nahw', name: 'Naḥw terms', parent: null, createdAt: now - 86400000 * 12, updatedAt: now, deleted: false },
              { id: 'f_adab', name: 'Adab', parent: null, createdAt: now - 86400000 * 15, updatedAt: now, deleted: false },
            ] : []),
          ]),
        ];
        d.cards = empty ? [] : [
          {
            id: 'c_1', word: 'يُذْهِبْكُمْ', key: 'أَذْهَبَ', root: 'ذ ه ب',
            gloss: 'to take away, remove, eliminate', folder: 'f_tafsir', source: 'hw',
            context: 'إِن يَشَأْ يُذْهِبْكُمْ وَيَأْتِ بِخَلْقٍ جَدِيدٍ',
            createdAt: now - 86400000 * 2, updatedAt: now, deleted: false,
          },
          {
            id: 'c_2', word: 'يُنَبِّئُكَ', key: 'نَبَّأَ', root: 'ن ب أ',
            gloss: 'to inform, notify, apprise', folder: 'f_tafsir', source: 'hw',
            context: 'وَلَا يُنَبِّئُكَ مِثْلُ خَبِيرٍ',
            createdAt: now - 86400000, updatedAt: now, deleted: false,
          },
          {
            id: 'c_3', word: 'يَسْتَقِرُّ', key: 'اِسْتَقَرَّ', root: 'ق ر ر',
            gloss: 'to settle, become established, abide', folder: 'f_fiqh', source: 'hw',
            context: 'لِأَنَّهَا لَا تَسْتَقِرُّ مَعَ جَرَيَانِ الْمَاءِ',
            createdAt: now - 86400000 * 3, updatedAt: now, deleted: false,
          },
          {
            id: 'c_4', word: 'الْغَنِيُّ', key: 'غَنِيَ', root: 'غ ن ي',
            gloss: 'rich, wealthy; self-sufficient, independent', folder: 'f_tafsir', source: 'hw',
            createdAt: now - 86400000 * 4, updatedAt: now, deleted: false,
          },
        ];
        d.reviews = empty ? {} : {
          c_1: { reps: 1, interval: 1, ease: 2.5, due: now - 3600000, lapses: 0, updatedAt: now },
          c_2: { reps: 2, interval: 4, ease: 2.5, due: now - 1800000, lapses: 0, updatedAt: now },
          c_3: { reps: 3, interval: 9, ease: 2.6, due: now + 86400000 * 4, lapses: 0, updatedAt: now },
        };
        if (!empty && richCards) {
          richCards.forEach(([word, key, root, gloss, folder, reps, dueIn], i) => {
            const id = 'r_' + i;
            d.cards.push({ id, word, key, root, gloss, folder, source: 'hw', createdAt: now - 86400000 * (2 + (i % 18)), updatedAt: now, deleted: false });
            if (reps) d.reviews[id] = { reps, interval: Math.max(1, Math.abs(dueIn)), ease: 2.5, due: now + dueIn * 86400000, lapses: i % 7 === 0 ? 1 : 0, updatedAt: now };
          });
        }
        d.history = empty ? [] : [
          ...(richCards || []).map(([word], i) => ({ q: word, t: now - 3600000 * (3 + i * 11), deleted: false })),
          { q: 'يُذْهِبْكُمْ', t: now - 600000, deleted: false },
          { q: 'يُنَبِّئُكَ', t: now - 1200000, deleted: false },
          { q: 'يَسْتَقِرُّ', t: now - 86400000, deleted: false },
          { q: 'الْفُقَرَاءُ', t: now - 86400000 * 2, deleted: false },
        ];
      });
      await new Promise(r => setTimeout(r, 260));
    }
  }, { theme, empty, deskSeed: SAMPLE_DESK_DATA, learnSeed: SAMPLE_LEARN_DATA, richTexts: rich ? RICH_TEXTS : null, richCards: rich ? RICH_CARDS : null });
}

async function waitStable(page) {
  await page.evaluate(() => document.fonts?.ready);
  await page.waitForTimeout(180);
}

async function run() {
  const { server, port } = await startServer();
  // --serve keeps the sample app running for webkit-shots.swift, which fetches the seed script from disk.
  if (args.includes('--serve')) {
    const seeds = {};
    for (const theme of themeList) await seedAppState({ evaluate: (fn, arg) => { seeds[theme] = `await (${fn})(${JSON.stringify(arg)});`; } }, theme, false);
    fs.mkdirSync(outBase, { recursive: true });
    for (const theme of themeList) fs.writeFileSync(path.join(outBase, `seed-${theme}.js`), seeds[theme]);
    console.log(`http://127.0.0.1:${port}/redesign/`);
    return;
  }
  const baseURL = `http://127.0.0.1:${port}/redesign/`;
  const browser = await chromium.launch({ headless: true });
  const errors = [];
  const perfMetrics = [];

  try {
    const viewports = vpList.map(v => { const [width, height] = v.split('x').map(Number); return { label: v, width, height }; });
    const themes = themeList;

    for (const theme of themes) {
      for (const vp of viewports) {
        const context = await browser.newContext({
          viewport: { width: vp.width, height: vp.height },
          deviceScaleFactor: shotScale,
          colorScheme: theme === 'dark' ? 'dark' : 'light',
        });
        // Block any external network calls (offline parity + never touch sync)
        await context.route('https://qamus-sync.subhansajid360.workers.dev/**', r => r.abort());
        await context.addInitScript(() => {
          window.webkit = {
            messageHandlers: {
              qamusNative: { postMessage() {} },
            },
          };
        });

        if (mac) {
          await context.addInitScript(() => {
            const mark = () => { document.documentElement.classList.add('mac-native'); document.documentElement.style.setProperty('--mac-safe-top', '48px'); };
            if (document.documentElement) mark(); else new MutationObserver((_, o) => { if (document.documentElement) { mark(); o.disconnect(); } }).observe(document, { childList: true });
            addEventListener('DOMContentLoaded', () => {
              const el = document.createElement('div');
              el.setAttribute('aria-hidden', 'true');
              el.innerHTML = `<style>html.mac-native{background:var(--bg-side)} .fk{position:fixed;z-index:99;pointer-events:none;display:flex;align-items:center}
                .fk b{width:12px;height:12px;border-radius:50%;margin-right:8px}.fk span{width:44px;height:24px;border-radius:6px;display:grid;place-items:center;color:var(--ink-2)}</style>
                <div class="fk" style="left:20px;top:20px"><b style="background:#ff5f57"></b><b style="background:#febc2e"></b><b style="background:#28c840"></b></div>
                <div class="fk" style="right:6px;top:14px">${['M5 3.500h10v13H6.500A1.500 1.500 0 0 1 5 15zM5 15a1.500 1.500 0 0 1 1.500-1.500H15M7.500 3.500v10', 'M3 6.500V4.500A1.500 1.500 0 0 1 4.500 3h2M13.500 3h2A1.500 1.500 0 0 1 17 4.500v2M17 13.500v2a1.500 1.500 0 0 1-1.500 1.500h-2M6.500 17h-2A1.500 1.500 0 0 1 3 15.500v-2M7.500 6.500h3l2 2v5h-5z', 'M3 5.500h14M3 10h14M3 14.500h14M12.500 4v3M7.500 8.500v3M10.500 13v3', 'M3 4h14v12H3zM12.500 4v12'].map(d => `<span><svg viewBox="0 0 20 20"><path d="${d}"/></svg></span>`).join('')}</div>`;
              document.body.append(el);
            });
          });
        }

        const page = await context.newPage();
        page.on('pageerror', err => errors.push(`[${theme} ${vp.label}] pageerror: ${err.message}`));
        page.on('response', res => {
          if (res.status() >= 400 && !res.url().includes('qamus-sync')) {
            errors.push(`[${theme} ${vp.label}] HTTP ${res.status()}: ${res.url()}`);
          }
        });
        page.on('console', msg => {
          if (msg.type() === 'error') errors.push(`[${theme} ${vp.label}] console.error: ${msg.text()}`);
        });

        await page.goto(baseURL, { waitUntil: 'domcontentloaded' });
        await seedAppState(page, theme, false);
        await page.reload({ waitUntil: 'networkidle' });
        await page.waitForFunction(() => !!document.querySelector('#desk') && !document.querySelector('#engine-status')?.textContent?.includes('Loading'));

        if (args.includes('--check')) {
          const { checkBehaviour } = await import('./check-behaviour.mjs');
          const results = await checkBehaviour(page, () => seedAppState(page, theme, false));
          const failed = results.filter(r => !r.ok);
          console.log(results.map(r => `${r.ok ? 'ok  ' : 'FAIL'} ${r.name}${r.ok ? '' : `: ${r.detail}`}`).join('\n'));
          console.log(`${results.length - failed.length} of ${results.length} checks pass (${theme}, ${vp.label})`);
          failed.forEach(f => errors.push(`check failed: ${f.name}`));
          await context.close();
          continue;
        }

        const dir = path.join(outBase, theme, vp.label);
        fs.mkdirSync(dir, { recursive: true });

        const snap = async (name, fn) => {
          if (onlySet && !onlySet.has(name)) return;
          await fn();
          await waitStable(page);
          await page.screenshot(jpg ? { path: path.join(dir, `${name}.jpg`), type: 'jpeg', quality: 82 } : { path: path.join(dir, `${name}.png`) });
        };

        await snap('desk', async () => {
          await page.evaluate(() => { location.hash = '#/desk'; });
        });

        await snap('text-reader', async () => {
          await page.evaluate(() => { location.hash = '#/text/txt_tafsir'; });
          await page.waitForSelector('.passage .w');
        });

        await snap('inspector-grammar', async () => {
          await page.evaluate(() => { location.hash = '#/text/txt_tafsir'; });
          await page.waitForSelector('.passage .w');
          await page.evaluate(() => {
            const target = [...document.querySelectorAll('.passage .w')].find(el => el.textContent.includes('يُذْهِبْكُمْ')) || document.querySelectorAll('.passage .w')[5];
            window.__clickStart = performance.now();
            target?.click();
            window.__targetWord = target?.textContent || '';
          });
          await page.waitForSelector('#insp .answer');
          await page.evaluate((analysis) => {
            window.__lastWordClickMs = performance.now() - window.__clickStart;
            window.qamus?.showAnalysis(analysis, window.__targetWord);
          }, SAMPLE_ANALYSIS);
          if (runPerf && vp.label === '1600x1000') {
            const clickMs = await page.evaluate(() => window.__lastWordClickMs || 0);
            perfMetrics.push({ theme, screen: 'inspector-grammar', wordClickMs: Number(clickMs.toFixed(2)) });
          }
        });

        await snap('book-reader', async () => {
          await page.evaluate(() => {
            location.hash = '#/book/b_jalalayn/436';
          });
          await page.waitForSelector('.pdf-word');
          await page.waitForTimeout(240);
          if (runZoomTest && theme === 'dark' && vp.label === '1600x1000') {
            const readMetrics = () => page.evaluate(() => {
              const sh = document.querySelector('.pdf-sheet');
              const st = document.querySelector('.pdf-stage');
              return {
                lbl: document.getElementById('pdf-zoom-lbl')?.textContent?.trim(),
                sheetW: Math.round(sh.getBoundingClientRect().width),
                stageScrollW: st.scrollWidth,
                stageClientW: st.clientWidth,
              };
            });
            zoomSteps.push(await readMetrics());
            for (let i = 0; i < 10; i++) {
              const curLbl = zoomSteps[zoomSteps.length - 1]?.lbl;
              if (curLbl === '240%') break;
              await page.locator('[data-act="pdf-zoom-in"]').click();
              await page.waitForTimeout(50);
              const m = await readMetrics();
              zoomSteps.push(m);
              if (m.lbl === '190%') {
                await page.screenshot({ path: path.join(os.tmpdir(), 'qamus-pdf-zoom-190.png') });
              }
            }
            await page.locator('[data-act="pdf-zoom-reset"]').click();
            await page.waitForTimeout(60);
            zoomSteps.push({ reset: await readMetrics() });
          }
        });

        await snap('book-reader-lookup', async () => {
          await page.evaluate(() => {
            location.hash = '#/book/b_jalalayn/436';
          });
          await page.waitForSelector('.pdf-word');
          await page.evaluate((analysis) => {
            const w = document.querySelectorAll('.pdf-word')[2];
            if (w) {
              w.click();
              setTimeout(() => window.qamus?.showAnalysis(analysis, 'يُذْهِبْكُمْ'), 160);
            }
          }, SAMPLE_ANALYSIS);
          await page.waitForTimeout(320);
        });

        await snap('entry', async () => {
          await page.evaluate(() => { location.hash = '#/entry/' + encodeURIComponent('كتاب'); });
          await page.waitForSelector('.entry-view, details.src');
        });

        await snap('texts', async () => {
          await page.evaluate(() => { location.hash = '#/texts'; });
        });

        await snap('books', async () => {
          await page.evaluate(() => { location.hash = '#/books'; });
        });

        await snap('new-text', async () => {
          await page.evaluate(() => { location.hash = '#/new'; });
        });

        await snap('vocab', async () => {
          await page.evaluate(() => { location.hash = '#/vocab'; });
        });

        await snap('vocab-folder', async () => {
          await page.evaluate(() => { location.hash = '#/vocab/f_tafsir'; });
        });

        await snap('browse', async () => {
          await page.evaluate(() => { location.hash = '#/browse/f_tafsir'; });
        });

        await snap('review', async () => {
          await page.evaluate(() => { location.hash = '#/review'; });
        });

        await snap('learn', async () => {
          await page.evaluate(() => { location.hash = '#/learn'; });
        });

        await snap('history', async () => {
          await page.evaluate(() => { location.hash = '#/history'; });
        });

        await snap('palette', async () => {
          await page.evaluate(() => {
            location.hash = '#/desk';
            setTimeout(() => document.querySelector('#open-palette')?.click(), 60);
          });
          await page.waitForTimeout(180);
          await page.fill('#palette-q', 'كتب');
        });

        await snap('settings', async () => {
          await page.evaluate(() => {
            const p = document.querySelector('#palette');
            if (p) p.hidden = true;
            document.querySelector('#open-settings')?.click();
          });
        });

        await snap('states-loading', async () => {
          await page.evaluate(() => {
            const s = document.querySelector('#settings');
            if (s) s.hidden = true;
            location.hash = '#/text/txt_tafsir';
          });
          await page.waitForSelector('.passage .w');
          await page.evaluate(() => {
            const target = [...document.querySelectorAll('.passage .w')].find(el => el.textContent.includes('يُذْهِبْكُمْ')) || document.querySelector('.passage .w');
            target?.click();
            window.__loadingWord = target?.textContent || '';
          });
          await page.waitForSelector('#insp .answer');
          await page.evaluate(() => {
            window.qamus?.showAnalysis('pending', window.__loadingWord);
          });
        });

        await snap('states-error', async () => {
          if (!await page.$('.passage .w.on')) { // run on its own: open the text and a word first
            await page.evaluate(() => { location.hash = '#/text/txt_tafsir'; });
            await page.waitForSelector('.passage .w');
            await page.evaluate(() => { const t = [...document.querySelectorAll('.passage .w')].find(el => el.textContent.includes('يُذْهِبْكُمْ')); t.click(); window.__loadingWord = t.textContent; });
            await page.waitForSelector('#insp .answer');
          }
          await page.evaluate(() => {
            window.qamus?.showAnalysis({ error: 'Local Ollama server (http://127.0.0.1:11434) is not running. Start Ollama or switch to Apple On-Device Intelligence.' }, window.__loadingWord || '');
          });
        });

        if (includeStyleguide && (!onlySet || onlySet.has('styleguide'))) {
          await snap('styleguide', async () => {
            await page.evaluate(() => { location.hash = '#/styleguide'; });
          });
        }

        if (rich) {
          const clickWord = part => page.evaluate(p => {
            const t = [...document.querySelectorAll('.passage .w')].find(el => el.textContent.includes(p)) || document.querySelectorAll('.passage .w')[5];
            t?.click();
          }, part);
          await snap('review-answer', async () => {
            await page.evaluate(() => { location.hash = '#/review'; });
            await page.waitForSelector('.card');
            await page.keyboard.press('Space');
          });
          await snap('vocab-select', async () => {
            await page.evaluate(() => { location.hash = '#/vocab/f_nahw'; });
            await page.waitForSelector('[data-act="select-cards"]');
            await page.click('[data-act="select-cards"]');
            await page.click('.v-row');
          });
          await snap('entry-root', async () => {
            await page.evaluate(() => { location.hash = '#/entry/' + encodeURIComponent('ك ت ب'); });
            await page.waitForSelector('.entry-view details.src');
          });
          await snap('entry-english', async () => {
            await page.evaluate(() => { location.hash = '#/entry/patience'; });
            await page.waitForTimeout(500);
          });
          await snap('palette-home', async () => {
            await page.evaluate(() => { location.hash = '#/desk'; });
            await page.keyboard.press('Meta+k');
          });
          await page.keyboard.press('Escape');
          await snap('learn-session', async () => {
            await page.evaluate(() => { location.hash = '#/learn'; });
            await page.waitForSelector('[data-act="learn-start"]', { timeout: 6000 }).catch(() => errors.push(`[${theme} ${vp.label}] learn-session: no start button`));
            await page.click('[data-act="learn-start"]').catch(() => {});
          });
          await snap('learn-session-2', async () => {
            for (let i = 0; i < 8; i++) {
              const acted = await page.evaluate(() => {
                const b = document.querySelector('[data-act="decode-done"], [data-act="contrast-done"]');
                if (b && !document.querySelector('.choice:not([disabled])')) { b.click(); return 'next'; }
                return document.querySelector('.choice:not([disabled])') ? 'quiz' : '';
              });
              await page.waitForTimeout(90);
              if (acted !== 'next') break;
            }
          });
          await page.evaluate(() => document.querySelector('[data-act="learn-exit"]')?.click());
          await snap('study-mode', async () => {
            await page.evaluate(() => { location.hash = '#/text/txt_tafsir'; });
            await page.waitForSelector('.passage .w');
            await page.keyboard.press('Meta+Shift+s');
            await clickWord('يُهْلِكْكُمْ');
            await page.waitForSelector('.gate');
          });
          await snap('study-mode-2', async () => {
            await page.evaluate(() => document.querySelector('[data-act="study-toggle-choices"]')?.click());
            await page.waitForTimeout(120);
          });
          if (!onlySet || onlySet.has('study-mode') || onlySet.has('study-mode-2')) await page.keyboard.press('Meta+Shift+s');
          await snap('focus-mode', async () => {
            await page.evaluate(() => { location.hash = '#/text/txt_quduri'; });
            await page.waitForSelector('.passage .w');
            await page.keyboard.press('Meta+\\');
          });
          if (!onlySet || onlySet.has('focus-mode')) await page.keyboard.press('Meta+\\');
          // Seed from a page that isn't the app, or the running app writes its old texts back on the way out.
          const emptyAt = async hash => {
            noData = true;
            if (await page.evaluate(() => !!window.QamusStore)) await seedAppState(page, theme, true); // empties saved words and history
            await page.goto(new URL('tokens.css', baseURL).href);
            await seedAppState(page, theme, true);
            await page.goto(baseURL + hash, { waitUntil: 'networkidle' });
          };
          await snap('desk-empty', () => emptyAt('#/desk'));
          await snap('learn-empty', () => emptyAt('#/learn'));
          await snap('texts-empty', () => emptyAt('#/texts'));
          await snap('vocab-empty', () => emptyAt('#/vocab'));
          await snap('review-empty', () => emptyAt('#/review'));
          await snap('history-empty', () => emptyAt('#/history'));
          await snap('books-empty', () => emptyAt('#/books'));
        }

        await snap('states-empty', async () => {
          noData = true;
          await seedAppState(page, theme, true);
          await page.evaluate(() => {
            location.hash = '#/texts';
          });
          await page.reload({ waitUntil: 'networkidle' });
          await page.evaluate(() => { location.hash = '#/vocab/f_inbox'; });
        });

        noData = false;
        await context.close();
      }
    }
  } finally {
    await browser.close();
    server.close();
  }

  console.log(`Screenshots written to ${outBase}`);
  if (perfMetrics.length) console.log('PERF:', JSON.stringify(perfMetrics));
  if (zoomSteps.length) console.log('ZOOM_TEST:', JSON.stringify(zoomSteps));
  if (errors.length) {
    console.error('CONSOLE_ERRORS:', errors);
    process.exitCode = 1;
  } else {
    console.log('CONSOLE_ERRORS: NONE');
  }
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});

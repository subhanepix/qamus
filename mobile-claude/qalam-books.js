// Qalam Curriculum Book Registry & Live Loader (Turath v3, OpenITI, Wikisource + IndexedDB Cache)
// Zero hardcoded Turath harakat keys: locates metadata, volumes, and TOC structurally.

export const DISCIPLINE_PROFILES = {
  fiqh_hanafi: {
    id: 'fiqh_hanafi',
    label: 'Fiqh (Ḥanafī)',
    promptHint:
      'Discipline: Classical Ḥanafī jurisprudence (fiqh). Technical worship/contract terms keep their legal meaning (قضاء = making up a missed act, أفسد = invalidates vs بطل = voids, طهارة = ritual purity, حدث = ritual impurity, فرض vs واجب vs سنة, إقامة = call to commence prayer). Conditional legal rulings (إن / إذا ... جاز / لم يجز / صح / فسد) mark Protasis (شرط) and Apodosis (جواب الشرط).',
  },
  tafsir: {
    id: 'tafsir',
    label: 'Tafsīr & Qurʾān',
    promptHint:
      'Discipline: Classical Qurʾānic exegesis (tafsīr). Distinguish Qurʾānic wording (often in ﴿…﴾) from the exegete’s gloss. In terse tafsīr like Jalālayn, an inserted gloss after a Qurʾānic word often serves as lexical paraphrase (تفسير / بدل / خبر) rather than part of the Qurʾānic syntax itself—state both clearly.',
  },
  hadith: {
    id: 'hadith',
    label: 'Ḥadīth & ʿUlūm',
    promptHint:
      'Discipline: Ḥadīth collections and muṣṭalaḥ al-ḥadīth. Distinguish isnād transmission verbs/prepositions (حدّثنا / أخبرنا / عن / قال) from the matn. Technical hadith terms keep their grading/chain sense (مرفوع = attributed to the Prophet ﷺ, موقوف = halted at a Companion, مرسل = Companion omitted, معلل, شاذ, منقطع).',
  },
  nahw: {
    id: 'nahw',
    label: 'Naḥw & Ṣarf',
    promptHint:
      'Discipline: Classical Arabic grammar (naḥw / ṣarf). Treat words like مبتدأ، خبر، فاعل، نائب فاعل، حال، تمييز، عامل، رفع، نصب، خفض، جزم، متعلّق، تقدير as technical grammatical metalanguage, and distinguish quoted grammatical examples (e.g. ضَرَبَ زَيْدٌ عَمْرًا) from the surrounding rule.',
  },
  aqidah: {
    id: 'aqidah',
    label: 'ʿAqīdah & Kalām',
    promptHint:
      'Discipline: Classical Sunni theology (ʿaqīdah & kalām). Preserve technical theological meanings (صفة، ذات، قِدَم، حدوث، جوهر، عَرَض، كسب، تكليف، تأويل، تفويض، تشبيه، تعطيل).',
  },
  usul: {
    id: 'usul',
    label: 'Uṣūl al-Fiqh',
    promptHint:
      'Discipline: Ḥanafī uṣūl al-fiqh (legal hermeneutics). Preserve technical classification terms (خاص، عام، مشترك، مؤوّل، ظاهر، نص، مفسّر، محكم، عبارة النص، إشارة النص، دلالة النص، اقتضاء النص، قياس، استحسان، إجماع).',
  },
  tajwid: {
    id: 'tajwid',
    label: 'Tajwīd',
    promptHint:
      'Discipline: Tajwīd & Qirāʾāt didactic verse (rajaz / baḥr kāmil). Technical articulation terms keep their phonetics sense (إدغام، إخفاء، إظهار، إقلاب، غنة، مدّ، قلقلة، تفخيم، ترقيق، مخرج، صفة). Account for poetic meter/word-order freedom (تقديم وتأخير، ضرورة شعرية).',
  },
  adab: {
    id: 'adab',
    label: 'Adab & Poetry',
    promptHint:
      'Discipline: Classical Arabic literature, maqāmāt, and pre-Islamic/classical poetry. Watch for archaic Bedouin lexical senses, rhymed prose (سجع), figurative tropes (استعارة / كناية / مجاز), poetic inversion (تقديم وتأخير), and omitted/implied words (تقدير).',
  },
  mantiq: {
    id: 'mantiq',
    label: 'Manṭiq',
    promptHint:
      'Discipline: Classical Islamic logic (manṭiq). Preserve Aristotelian/Avicennan logic terminology (تصوّر = conception, تصديق = assent/judgment, حدّ = definition, رسم = description, جنس، نوع، فصل، خاصّة، عَرَض عام، قضيّة، قياس، دلالة مطابقة / تضمّن / التزام).',
  },
};

export const QALAM_BOOKS = [
  // ---- Fiqh ----
  {
    id: 'quduri',
    titleAr: 'مختصر القدوري',
    titleEn: 'Mukhtaṣar al-Qudūrī',
    author: 'Abū al-Ḥusayn al-Qudūrī (d. 428 AH)',
    discipline: 'fiqh_hanafi',
    source: 'turath',
    turathId: 124336,
    featured: true,
    sharhIds: ['hidayah', 'sharh-wiqayah'],
  },
  {
    id: 'sharh-wiqayah',
    titleAr: 'شرح الوقاية',
    titleEn: 'Sharḥ al-Wiqāyah',
    author: 'Ṣadr al-Sharīʿah al-Maḥbūbī (ed. Abū al-Ḥājj)',
    discipline: 'fiqh_hanafi',
    source: 'turath',
    turathId: 1125,
    featured: true,
    sharhIds: ['quduri'],
  },
  {
    id: 'hidayah',
    titleAr: 'الهداية في شرح بداية المبتدي',
    titleEn: 'al-Hidāyah',
    author: 'Burhān al-Dīn al-Marghīnānī (d. 593 AH)',
    discipline: 'fiqh_hanafi',
    source: 'turath',
    turathId: 11820,
    featured: false,
    sharhIds: ['quduri'],
  },

  // ---- Tafsīr & Qurʾān ----
  {
    id: 'jalalayn',
    titleAr: 'تفسير الجلالين',
    titleEn: 'Tafsīr al-Jalālayn',
    author: 'al-Maḥallī & al-Suyūṭī',
    discipline: 'tafsir',
    source: 'turath',
    turathId: 12876,
    featured: true,
    sharhIds: ['baydawi', 'ibn-kathir'],
  },
  {
    id: 'ibn-kathir',
    titleAr: 'تفسير ابن كثير',
    titleEn: 'Tafsīr Ibn Kathīr',
    author: 'Ismāʿīl ibn Kathīr (d. 774 AH)',
    discipline: 'tafsir',
    source: 'turath',
    turathId: 23604,
    featured: false,
    sharhIds: ['jalalayn'],
  },
  {
    id: 'baydawi',
    titleAr: 'تفسير البيضاوي',
    titleEn: 'Anwār al-Tanzīl (al-Bayḍāwī)',
    author: 'Nāṣir al-Dīn al-Bayḍāwī (d. 685 AH)',
    discipline: 'tafsir',
    source: 'turath',
    turathId: 23588,
    featured: false,
    sharhIds: ['kashshaf', 'jalalayn'],
  },
  {
    id: 'qurtubi',
    titleAr: 'تفسير القرطبي',
    titleEn: 'al-Jāmiʿ li-Aḥkām al-Qurʾān (al-Qurṭubī)',
    author: 'Abū ʿAbd Allāh al-Qurṭubī (d. 671 AH)',
    discipline: 'tafsir',
    source: 'turath',
    turathId: 20855,
    featured: false,
  },
  {
    id: 'kashshaf',
    titleAr: 'الكشاف عن حقائق غوامض التنزيل',
    titleEn: 'al-Kashshāf (al-Zamakhsharī)',
    author: 'Jār Allāh al-Zamakhsharī (d. 538 AH)',
    discipline: 'tafsir',
    source: 'turath',
    turathId: 23627,
    featured: false,
    sharhIds: ['baydawi'],
  },
  {
    id: 'razi',
    titleAr: 'مفاتيح الغيب (التفسير الكبير)',
    titleEn: 'Tafsīr al-Rāzī (Mafātīḥ al-Ghayb)',
    author: 'Fakhr al-Dīn al-Rāzī (d. 606 AH)',
    discipline: 'tafsir',
    source: 'turath',
    turathId: 23635,
    featured: false,
  },
  {
    id: 'tahrir',
    titleAr: 'التحرير والتنوير',
    titleEn: 'al-Taḥrīr wa-al-Tanwīr',
    author: 'Muḥammad al-Ṭāhir ibn ʿĀshūr (d. 1393 AH)',
    discipline: 'tafsir',
    source: 'turath',
    turathId: 9776,
    featured: false,
  },
  {
    id: 'itqan',
    titleAr: 'الإتقان في علوم القرآن',
    titleEn: 'al-Itqān fī ʿUlūm al-Qurʾān',
    author: 'Jalāl al-Dīn al-Suyūṭī (d. 911 AH)',
    discipline: 'tafsir',
    source: 'turath',
    turathId: 11728,
    featured: false,
  },

  // ---- Ḥadīth & ʿUlūm ----
  {
    id: 'mishkat',
    titleAr: 'مشكاة المصابيح',
    titleEn: 'Mishkāt al-Maṣābīḥ',
    author: 'Waliyy al-Dīn al-Khaṭīb al-Tibrīzī (d. 741 AH)',
    discipline: 'hadith',
    source: 'turath',
    turathId: 8360,
    featured: true,
    sharhIds: ['murqat'],
  },
  {
    id: 'murqat',
    titleAr: 'مرقاة المفاتيح شرح مشكاة المصابيح',
    titleEn: 'Murqāt al-Mafātīḥ',
    author: 'Mullā ʿAlī al-Qārī (d. 1014 AH)',
    discipline: 'hadith',
    source: 'turath',
    turathId: 8176,
    featured: false,
    sharhIds: ['mishkat'],
  },
  {
    id: 'riyad',
    titleAr: 'رياض الصالحين',
    titleEn: 'Riyāḍ al-Ṣāliḥīn',
    author: 'Muḥyī al-Dīn al-Nawawī (d. 676 AH)',
    discipline: 'hadith',
    source: 'turath',
    turathId: 2348,
    featured: false,
  },
  {
    id: 'nukhbah',
    titleAr: 'نخبة الفكر في مصطلح أهل الأثر',
    titleEn: 'Nukhbat al-Fikr',
    author: 'Ibn Ḥajar al-ʿAsqalānī (d. 852 AH)',
    discipline: 'hadith',
    source: 'turath',
    turathId: 616,
    featured: true,
  },
  {
    id: 'bukhari',
    titleAr: 'صحيح البخاري',
    titleEn: 'Ṣaḥīḥ al-Bukhārī',
    author: 'Muḥammad ibn Ismāʿīl al-Bukhārī (d. 256 AH)',
    discipline: 'hadith',
    source: 'turath',
    turathId: 735,
    featured: false,
  },
  {
    id: 'muslim',
    titleAr: 'صحيح مسلم',
    titleEn: 'Ṣaḥīḥ Muslim',
    author: 'Muslim ibn al-Ḥajjāj (d. 261 AH)',
    discipline: 'hadith',
    source: 'turath',
    turathId: 1727,
    featured: false,
  },
  {
    id: 'tirmidhi',
    titleAr: 'سنن الترمذي',
    titleEn: 'Sunan al-Tirmidhī',
    author: 'Abū ʿĪsā al-Tirmidhī (d. 279 AH)',
    discipline: 'hadith',
    source: 'turath',
    turathId: 1435,
    featured: false,
  },
  {
    id: 'ibn-majah',
    titleAr: 'سنن ابن ماجه',
    titleEn: 'Sunan Ibn Mājah',
    author: 'Ibn Mājah al-Qazwīnī (d. 273 AH)',
    discipline: 'hadith',
    source: 'turath',
    turathId: 1194,
    featured: false,
  },
  {
    id: 'maani-athar',
    titleAr: 'شرح معاني الآثار',
    titleEn: 'Sharḥ Maʿānī al-Āthār',
    author: 'Abū Jaʿfar al-Ṭaḥāwī (d. 321 AH)',
    discipline: 'hadith',
    source: 'turath',
    turathId: 21108,
    featured: false,
  },

  // ---- Grammar (Naḥw) ----
  {
    id: 'ajurrumiyyah',
    titleAr: 'متن الآجرومية',
    titleEn: 'al-Ājurrūmiyyah',
    author: 'Ibn Ājurrūm (d. 723 AH)',
    discipline: 'nahw',
    source: 'turath',
    turathId: 11371,
    featured: true,
  },
  {
    id: 'qatr-sharh',
    titleAr: 'شرح قطر الندى وبل الصدى',
    titleEn: 'Sharḥ Qaṭr al-Nadā',
    author: 'Ibn Hishām al-Anṣārī (d. 761 AH)',
    discipline: 'nahw',
    source: 'turath',
    turathId: 6970,
    featured: true,
    sharhIds: ['qatr-matn'],
  },
  {
    id: 'qatr-matn',
    titleAr: 'متن قطر الندى وبل الصدى',
    titleEn: 'Qaṭr al-Nadā (Matn)',
    author: 'Ibn Hishām al-Anṣārī (d. 761 AH)',
    discipline: 'nahw',
    source: 'turath',
    turathId: 11376,
    featured: false,
    sharhIds: ['qatr-sharh'],
  },

  // ---- Tajwīd ----
  {
    id: 'tuhfah',
    titleAr: 'تحفة الأطفال والغلمان',
    titleEn: 'Tuḥfat al-Aṭfāl',
    author: 'Sulaymān al-Jamzūrī',
    discipline: 'tajwid',
    source: 'turath',
    turathId: 9632,
    featured: false,
  },
  {
    id: 'jazariyyah',
    titleAr: 'المقدمة الجزرية',
    titleEn: 'al-Muqaddimah al-Jazariyyah',
    author: 'Ibn al-Jazarī (d. 833 AH)',
    discipline: 'tajwid',
    source: 'turath',
    turathId: 581,
    featured: false,
  },

  // ---- ʿAqīdah ----
  {
    id: 'tahawiyyah-matn',
    titleAr: 'العقيدة الطحاوية (المتن)',
    titleEn: 'al-ʿAqīdah al-Ṭaḥāwiyyah (Matn)',
    author: 'Abū Jaʿfar al-Ṭaḥāwī (d. 321 AH)',
    discipline: 'aqidah',
    source: 'turath',
    turathId: 9568,
    featured: true,
    sharhIds: ['sharh-tahawiyyah'],
  },
  {
    id: 'sharh-tahawiyyah',
    titleAr: 'شرح العقيدة الطحاوية',
    titleEn: 'Sharḥ al-ʿAqīdah al-Ṭaḥāwiyyah',
    author: 'Ibn Abī al-ʿIzz al-Ḥanafī (d. 792 AH)',
    discipline: 'aqidah',
    source: 'turath',
    turathId: 8352,
    featured: false,
    sharhIds: ['tahawiyyah-matn'],
  },
  {
    id: 'iqtisad',
    titleAr: 'الاقتصاد في الاعتقاد',
    titleEn: 'al-Iqtiṣād fī al-Iʿtiqād',
    author: 'Abū Ḥāmid al-Ghazālī (d. 505 AH)',
    discipline: 'aqidah',
    source: 'turath',
    turathId: 9217,
    featured: false,
  },
  {
    id: 'itimad',
    titleAr: 'الاعتماد في الاعتقاد',
    titleEn: 'al-Iʿtimād fī al-Iʿtiqād',
    author: 'Abū al-Barakāt al-Nasafī (d. 710 AH)',
    discipline: 'aqidah',
    source: 'external',
    externalUrl: 'https://ketabonline.com/ar/books/102964',
    featured: false,
  },

  // ---- Uṣūl & Manṭiq ----
  {
    id: 'manar-anwar',
    titleAr: 'منار الأنوار في أصول الفقه',
    titleEn: 'Manār al-Anwār (Matn)',
    author: 'Abū al-Barakāt al-Nasafī (d. 710 AH)',
    discipline: 'usul',
    source: 'openiti',
    url: 'https://raw.githubusercontent.com/OpenITI/0725AH/master/data/0710IbnAhmadHafizDinNasafi/0710IbnAhmadHafizDinNasafi.ManarAnwar/0710IbnAhmadHafizDinNasafi.ManarAnwar.ShamAY0037542-ara1',
    featured: true,
  },
  {
    id: 'miyar-ilm',
    titleAr: 'معيار العلم في فن المنطق',
    titleEn: 'Miʿyār al-ʿIlm',
    author: 'Abū Ḥāmid al-Ghazālī (d. 505 AH)',
    discipline: 'mantiq',
    source: 'turath',
    turathId: 26575,
    featured: false,
  },

  // ---- Adab, Poetry & Tarbiyah ----
  {
    id: 'ayyuha-walad',
    titleAr: 'أيها الولد',
    titleEn: 'Ayyuha al-Walad',
    author: 'Abū Ḥāmid al-Ghazālī (d. 505 AH)',
    discipline: 'adab',
    source: 'wikisource',
    wikiTitle: 'أيها_الولد',
    featured: false,
  },
  {
    id: 'kalilah',
    titleAr: 'كليلة ودمنة',
    titleEn: 'Kalīlah wa-Dimnah',
    author: 'Ibn al-Muqaffaʿ (d. 142 AH)',
    discipline: 'adab',
    source: 'turath',
    turathId: 26537,
    featured: false,
  },
  {
    id: 'muallaqat',
    titleAr: 'شرح المعلقات السبع',
    titleEn: 'Sharḥ al-Muʿallaqāt al-Sabʿ',
    author: 'al-Ḥusayn ibn Aḥmad al-Zawzanī (d. 486 AH)',
    discipline: 'adab',
    source: 'turath',
    turathId: 11253,
    featured: false,
  },
  {
    id: 'maqamat',
    titleAr: 'مقامات الحريري',
    titleEn: 'Maqāmāt al-Ḥarīrī',
    author: 'al-Qāsim al-Ḥarīrī (d. 516 AH)',
    discipline: 'adab',
    source: 'turath',
    turathId: 26585,
    featured: false,
    sharhIds: ['sharh-sharishi'],
  },
  {
    id: 'sharh-sharishi',
    titleAr: 'شرح مقامات الحريري (الشريشي)',
    titleEn: 'Sharḥ al-Maqāmāt (al-Sharīshī)',
    author: 'Abū al-ʿAbbās al-Sharīshī (d. 619 AH)',
    discipline: 'adab',
    source: 'turath',
    turathId: 760,
    featured: false,
    sharhIds: ['maqamat'],
  },
  {
    id: 'hamasah',
    titleAr: 'شرح ديوان الحماسة',
    titleEn: 'Sharḥ Dīwān al-Ḥamāsah',
    author: 'al-Marzūqī (d. 421 AH)',
    discipline: 'adab',
    source: 'turath',
    turathId: 26536,
    featured: false,
  },
];

export const PDF_ONLY_QALAM_TITLES = [
  'Nūr al-Anwār / Ifāḍat al-Anwār',
  'Sharḥ al-ʿAqāʾid al-Nasafiyyah & al-Nibrās',
  'Iẓhār al-Asrār & ʿAwāmil al-Birkawī',
  'al-Sullam al-Murawnaq & Īḍāḥ al-Mubham',
  'al-Balāghah al-Wāḍiḥah & Taysīr al-Balāghah',
  'Taʿlīm al-Mutaʿallim',
  'Sharḥ al-Burdah (al-Bājūrī)',
  'al-Riḥlah al-ʿAyyāshiyyah',
  'ʿIlm al-Ṣīghah & Muntahā al-Nuqāyah',
];

export function getQalamBookMeta(id) {
  return QALAM_BOOKS.find(b => b.id === id) || null;
}

export function getDisciplineProfile(disciplineId) {
  return DISCIPLINE_PROFILES[disciplineId] || DISCIPLINE_PROFILES.fiqh_hanafi;
}

// ---------- Structural Parsers (Turath v3, OpenITI, Wikisource) ----------
export function normalizeTurathPageText(rawText) {
  let s = String(rawText || '').replace(/\r\n/g, '\n');
  s = s.replace(/<span[^>]*data-type=["']title["'][^>]*>([\s\S]*?)<\/span>/gi, (_, inner) => {
    const clean = inner.replace(/<[^>]+>/g, '').trim();
    return clean ? `\n### ${clean}\n` : '';
  });
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<\/p>/gi, '\n');
  s = s.replace(/<[^>]+>/g, '');
  // Normalize Turath footnote markers (^١) -> (١) and split body/footnotes on underscore/dash dividers.
  const divRe = /\n\s*[_─—-]{4,}\s*\n/;
  const divMatch = s.match(divRe);
  if (divMatch && typeof divMatch.index === 'number') {
    const body = s.slice(0, divMatch.index).replace(/\(\^([٠-٩0-9]+)\)/g, '($1)').trim();
    const fn = s
      .slice(divMatch.index + divMatch[0].length)
      .split('\n')
      .map(l => l.trim().replace(/^\(\^([٠-٩0-9]+)\)/, '($1)').replace(/\(\^([٠-٩0-9]+)\)/g, '($1)'))
      .filter(Boolean)
      .join('\n');
    return fn ? `${body}\n\n---\n\n${fn}` : body;
  }
  return s.replace(/\(\^([٠-٩0-9]+)\)/g, '($1)').trim();
}

function findStructuralMetadata(rawJson) {
  let info = '';
  let volumes = [];
  let toc = [];

  function walk(val, depth = 0) {
    if (!val || typeof val !== 'object' || depth > 3) return;
    if (Array.isArray(val)) {
      if (val.length && typeof val[0] === 'string' && !volumes.length) {
        volumes = val;
      } else if (val.length && typeof val[0] === 'object' && val[0] && 'title' in val[0] && 'page' in val[0] && !toc.length) {
        toc = val.map(x => ({
          title: String(x.title || '').trim(),
          level: Number(x.level || 1),
          page: Number(x.page || 1),
        })).filter(x => x.title);
      }
      return;
    }
    for (const [k, v] of Object.entries(val)) {
      if (k === 'pages') continue;
      if (typeof v === 'string' && v.includes('الكتاب:') && !info) {
        info = v;
      } else if (typeof v === 'object' && v) {
        walk(v, depth + 1);
      }
    }
  }
  walk(rawJson);
  return { info, volumes, toc };
}

export const PARSER_VERSION = 3;

export function normalizeTurathBook(rawJson, meta) {
  const { info, volumes, toc } = findStructuralMetadata(rawJson);
  const rawPages = Array.isArray(rawJson?.pages) ? rawJson.pages : [];
  const pages = rawPages.map((p, i) => ({
    idx: i + 1,
    vol: Number(p.vol || 1),
    printPage: Number(p.page || i + 1),
    text: normalizeTurathPageText(p.text || ''),
  }));
  return {
    id: meta.id,
    titleAr: meta.titleAr,
    titleEn: meta.titleEn,
    author: meta.author,
    discipline: meta.discipline,
    source: meta.source,
    info,
    volumes,
    toc,
    pageCount: pages.length,
    pages,
    parserVersion: PARSER_VERSION,
    cachedAt: Date.now(),
  };
}

export function parseOpenITIBook(rawText, meta) {
  const marker = '#META#Header#End#';
  const startIdx = rawText.indexOf(marker);
  let body = startIdx >= 0 ? rawText.slice(startIdx + marker.length) : rawText;

  // Clean OpenITI mARkdown tags while preserving chapter headers and page markers.
  body = body
    .replace(/^#META#.*$/gm, '')
    .replace(/^(?:###\s*\|+\s*)?CHECK\b.*$/gm, '')
    .replace(/\bCHECK\s*\[[^\]]*\]\s*/g, '')
    .replace(/^\[متن[^\]]*\]\s*/gm, '')
    .replace(/^### \|\|+\s*/gm, '### ')
    .replace(/^### \|\s*/gm, '### ')
    .replace(/^###\s*\|\s*/gm, '### ')
    .replace(/^#~\s*/gm, '')
    .replace(/~~/g, ' ')
    .replace(/ms\d+/g, '');

  const pages = [];
  const toc = [];
  const pageChunks = body.split(/PageV(\d+)P(\d+)/);
  if (pageChunks.length > 2) {
    let curText = pageChunks[0].trim();
    if (curText) pages.push({ idx: 1, vol: 1, printPage: 1, text: curText });
    for (let i = 1; i < pageChunks.length; i += 3) {
      const vol = Number(pageChunks[i] || 1);
      const printPage = Number(pageChunks[i + 1] || pages.length + 1);
      const txt = String(pageChunks[i + 2] || '').trim();
      if (!txt) continue;
      const idx = pages.length + 1;
      for (const m of txt.matchAll(/^###\s+(.+)$/gm)) {
        toc.push({ title: m[1].trim(), level: 1, page: idx });
      }
      pages.push({ idx, vol, printPage, text: txt });
    }
  } else {
    const paras = body.split(/\n{2,}/).map(x => x.trim()).filter(Boolean);
    let buf = [];
    let words = 0;
    const flush = () => {
      if (!buf.length) return;
      const txt = buf.join('\n\n');
      const idx = pages.length + 1;
      for (const m of txt.matchAll(/^###\s+(.+)$/gm)) {
        toc.push({ title: m[1].trim(), level: 1, page: idx });
      }
      pages.push({ idx, vol: 1, printPage: idx, text: txt });
      buf = [];
      words = 0;
    };
    for (const p of paras) {
      const wCount = p.split(/\s+/).length;
      if (words > 260 && buf.length) flush();
      buf.push(p);
      words += wCount;
    }
    flush();
  }

  return {
    id: meta.id,
    titleAr: meta.titleAr,
    titleEn: meta.titleEn,
    author: meta.author,
    discipline: meta.discipline,
    source: meta.source,
    info: `${meta.titleAr}\n${meta.author}`,
    volumes: ['1'],
    toc,
    pageCount: pages.length,
    pages,
    parserVersion: PARSER_VERSION,
    cachedAt: Date.now(),
  };
}

export function parseWikisourceBook(wikiText, meta) {
  let clean = String(wikiText || '')
    .replace(/__[\u0600-\u06FFa-zA-Z0-9_]+__/g, '')
    .replace(/\{\{[^}]*\}\}/g, '')
    .replace(/<noinclude>[\s\S]*?<\/noinclude>/gi, '')
    .replace(/<\/?(?:poem|center|div|span|b|i|big|small|onlyinclude)[^>]*>/gi, '')
    .replace(/\[\[(?:[^|\]]*\|)?([^\]]+)\]\]/g, '$1')
    .replace(/^={2,}\s*(.+?)\s*={2,}$/gm, '### $1')
    .replace(/'''?/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const paras = clean.split(/\n{2,}/).map(x => x.trim()).filter(Boolean);
  const pages = [];
  const toc = [];
  let buf = [];
  let words = 0;
  const flush = () => {
    if (!buf.length) return;
    const txt = buf.join('\n\n');
    const idx = pages.length + 1;
    for (const m of txt.matchAll(/^###\s+(.+)$/gm)) {
      toc.push({ title: m[1].trim(), level: 1, page: idx });
    }
    pages.push({ idx, vol: 1, printPage: idx, text: txt });
    buf = [];
    words = 0;
  };
  for (const p of paras) {
    const wc = p.split(/\s+/).length;
    if (words > 250 && buf.length) flush();
    buf.push(p);
    words += wc;
  }
  flush();

  return {
    id: meta.id,
    titleAr: meta.titleAr,
    titleEn: meta.titleEn,
    author: meta.author,
    discipline: meta.discipline,
    source: meta.source,
    info: `${meta.titleAr}\n${meta.author}`,
    volumes: ['1'],
    toc,
    pageCount: pages.length,
    pages,
    parserVersion: PARSER_VERSION,
    cachedAt: Date.now(),
  };
}

export function chapterHeadingForPage(bookData, pageNum) {
  const toc = bookData?.toc || [];
  let latest = '';
  for (const entry of toc) {
    if ((entry.page || 1) <= pageNum) latest = entry.title;
    else break;
  }
  return latest;
}

// ---------- IndexedDB Book Content Store & Local Reading Progress ----------
const IDB_NAME = 'qamus.qalam.books.v1';
const IDB_STORE = 'books';
const LS_PROGRESS = 'qamus.qalam.progress.v1';
const memBooks = new Map();

function openBookDb() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet(id) {
  try {
    const db = await openBookDb();
    if (!db) return null;
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

async function idbPut(bookData) {
  try {
    const db = await openBookDb();
    if (!db) return;
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const req = tx.objectStore(IDB_STORE).put(bookData);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {}
}

export async function isBookDownloaded(bookId) {
  if (memBooks.has(bookId)) return true;
  const hit = await idbGet(bookId);
  return Boolean(hit?.pages?.length && hit.parserVersion === PARSER_VERSION);
}

export async function loadQalamBook(bookId, onStatus = () => {}) {
  const meta = getQalamBookMeta(bookId);
  if (!meta) throw new Error(`Unknown Qalam book: ${bookId}`);
  if (meta.source === 'external') {
    throw new Error(`EXTERNAL_BOOK:${meta.externalUrl}`);
  }

  if (memBooks.has(bookId)) return memBooks.get(bookId);

  const cached = await idbGet(bookId);
  if (cached?.pages?.length && cached.parserVersion === PARSER_VERSION) {
    memBooks.set(bookId, cached);
    return cached;
  }

  let normalized;
  if (meta.source === 'turath') {
    onStatus(`Downloading ${meta.titleEn} from Turath…`);
    const url = `https://files.turath.io/books-v3/${meta.turathId}.json`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Failed to fetch Turath book ${meta.turathId} (HTTP ${res.status})`);
    const raw = await res.json();
    onStatus(`Preparing ${meta.titleEn}…`);
    normalized = normalizeTurathBook(raw, meta);
  } else if (meta.source === 'openiti') {
    onStatus(`Downloading ${meta.titleEn} from OpenITI…`);
    const res = await fetch(meta.url);
    if (!res.ok) throw new Error(`Failed to fetch OpenITI text (HTTP ${res.status})`);
    const txt = await res.text();
    normalized = parseOpenITIBook(txt, meta);
  } else if (meta.source === 'wikisource') {
    onStatus(`Downloading ${meta.titleEn} from Wikisource…`);
    const url = `https://ar.wikisource.org/w/api.php?action=query&titles=${encodeURIComponent(meta.wikiTitle)}&prop=revisions&rvprop=content&rvslots=main&format=json&origin=*`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Failed to fetch Wikisource text (HTTP ${res.status})`);
    const data = await res.json();
    const pagesObj = data?.query?.pages || {};
    const firstPage = Object.values(pagesObj)[0];
    const content = firstPage?.revisions?.[0]?.slots?.main?.['*'] || firstPage?.revisions?.[0]?.['*'] || '';
    if (!content) throw new Error('Wikisource returned an empty text.');
    normalized = parseWikisourceBook(content, meta);
  } else {
    throw new Error(`Unsupported book source: ${meta.source}`);
  }

  if (!normalized?.pages?.length) {
    throw new Error(`Book ${meta.titleEn} had no readable pages.`);
  }
  memBooks.set(bookId, normalized);
  idbPut(normalized);
  return normalized;
}

export function getAllQalamProgress() {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_PROGRESS) || '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}

export function getQalamProgress(bookId) {
  return getAllQalamProgress()[bookId] || null;
}

export function saveQalamProgress(bookId, page, pageCount = 1) {
  try {
    const all = getAllQalamProgress();
    all[bookId] = { page, pageCount, lastReadAt: Date.now() };
    localStorage.setItem(LS_PROGRESS, JSON.stringify(all));
  } catch {}
}

export function listRecentQalam(limit = 5) {
  const all = getAllQalamProgress();
  return Object.entries(all)
    .map(([id, prog]) => ({ meta: getQalamBookMeta(id), prog }))
    .filter(x => x.meta)
    .sort((a, b) => (b.prog.lastReadAt || 0) - (a.prog.lastReadAt || 0))
    .slice(0, limit);
}

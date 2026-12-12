// Blind test: two more poems attributed to al-Shāfiʿī, with the expected roles written down before
// the parser was ever run on them. The parser must not be tuned on these; quote this score.
export const BLIND = [
  ['verse', 'مَا فِي المُقَامِ لِذِي عَقْلٍ وَذِي أَدَبٍ مِنْ رَاحَةٍ', ['p:neg', 'p:prep', 'majrur', 'majrur', 'mudafIlayh', 'matuf', 'mudafIlayh', 'p:prep', 'majrur|mubtadaM']],
  ['verse', 'فَدَعِ الأَوْطَانَ وَاغْتَرِبِ', ['v', 'maful', 'v']],
  ['verse', 'سَافِرْ تَجِدْ عِوَضًا عَمَّنْ تُفَارِقُهُ', ['v', 'v:jazm', 'maful', 'majrur|p:prep', 'v:raf']],
  ['verse', 'وَانْصَبْ فَإِنَّ لَذِيذَ العَيْشِ فِي النَّصَبِ', ['v', 'p:inna', 'ismInna', 'mudafIlayh', 'p:prep', 'majrur']],
  ['verse', 'إِنِّي رَأَيْتُ وُقُوفَ المَاءِ يُفْسِدُهُ', ['p:inna', 'v', 'maful', 'mudafIlayh', 'v:raf']],
  ['verse', 'إِنْ سَاحَ طَابَ وَإِنْ لَمْ يَجْرِ لَمْ يَطِبِ', ['p:jazm2', 'v', 'v', 'p:jazm2', 'p:jazm', 'v:jazm', 'p:jazm', 'v:jazm']],
  ['verse', 'تَغَرَّبْ عَنِ الأَوْطَانِ فِي طَلَبِ العُلَا', ['v', 'p:prep', 'majrur', 'p:prep', 'majrur', 'mudafIlayh']],
  ['verse', 'وَسَافِرْ فَفِي الأَسْفَارِ خَمْسُ فَوَائِدِ', ['v', 'p:prep', 'majrur', 'mubtadaM', 'mudafIlayh']],
  ['verse', 'تَفَرُّجُ هَمٍّ وَاكْتِسَابُ مَعِيشَةٍ وَعِلْمٌ وَآدَابٌ وَصُحْبَةُ مَاجِدِ', ['badal|khabar|mubtada', 'mudafIlayh', 'matuf', 'mudafIlayh', 'matuf', 'matuf', 'matuf', 'mudafIlayh']],
];

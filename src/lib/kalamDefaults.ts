export interface DefaultKalamItem {
  id: string;
  teksArab: string;
  teksLatin: string;
  terjemah: string;
  sumber: string;
}

export const DEFAULT_KALAM_HIKMAH: DefaultKalamItem[] = [
  {
    id: 'kalam-1',
    teksArab: 'مَنْ سَلَكَ طَرِيقًا يَلْتَمِسُ فِيهِ عِلْمًا سَهَّلَ اللَّهُ لَهُ طَرِيقًا إِلَى الْجَنَّةِ',
    teksLatin: 'Man salaka thariqan yaltamisu fihi ‘ilman sahhalallahu lahu thariqan ilal jannah.',
    terjemah: 'Barang siapa menempuh jalan untuk mencari ilmu, niscaya Allah mudahkan baginya jalan menuju surga.',
    sumber: 'HR. Muslim',
  },
  {
    id: 'kalam-2',
    teksArab: 'الْعِلْمُ صَيْدٌ وَالْكِتَابَةُ قَيْدُهُ، قَيِّدْ صُيُودَكَ بِالْحِبَالِ الْوَاثِقَةِ',
    teksLatin: 'Al-‘ilmu shaidun wal-kitabatu qaiduhu, qayyid shuyudaka bil-hibalil watsiqah.',
    terjemah: 'Ilmu itu bagaikan hewan buruan dan tulisan adalah ikatannya; maka ikatlah buruanmu dengan tali yang kuat.',
    sumber: 'Imam Asy-Syafi‘i',
  },
  {
    id: 'kalam-3',
    teksArab: 'تَعَلَّمُوا الْأَدَبَ قَبْلَ أَنْ تَتَعَلَّمُوا الْعِلْمَ',
    teksLatin: 'Ta‘allamul adaba qabla an tata‘allamul ‘ilma.',
    terjemah: 'Pelajarilah adab terlebih dahulu sebelum engkau mempelajari ilmu.',
    sumber: 'Imam Malik bin Anas',
  },
  {
    id: 'kalam-4',
    teksArab: 'لَا يُنَالُ الْعِلْمُ إِلَّا بِسِتَّةٍ: ذَكَاءٍ وَحِرْصٍ وَاجْتِهَادٍ وَبُلْغَةٍ وَصُحْبَةِ أُسْتَاذٍ وَطُولِ زَمَانٍ',
    teksLatin: 'La yunalul ‘ilmu illa bisittatin: dzaka-in wa hirshin wajtihadin wa bulghatin wa shuhbati ustadzin wa thuli zaman.',
    terjemah: 'Ilmu tidak akan diraih kecuali dengan enam syarat: kecerdasan, semangat, kesungguhan, bekal, bimbingan guru, dan waktu yang panjang.',
    sumber: 'Diwan Al-Imam Asy-Syafi‘i',
  },
  {
    id: 'kalam-5',
    teksArab: 'مَنْ جَدَّ وَجَدَ وَمَنْ صَبَرَ ظَفِرَ',
    teksLatin: 'Man jadda wajada wa man shabara zhafira.',
    terjemah: 'Barang siapa bersungguh-sungguh ia akan berhasil, dan barang siapa bersabar ia akan beruntung.',
    sumber: 'Mahfuzhat',
  },
  {
    id: 'kalam-6',
    teksArab: 'خَيْرُكُمْ مَنْ تَعَلَّمَ الْقُرْآنَ وَعَلَّمَهُ',
    teksLatin: 'Khairukum man ta‘allamal Qur’ana wa ‘allamahu.',
    terjemah: 'Sebaik-baik kalian adalah orang yang mempelajari Al-Qur’an dan mengajarkannya.',
    sumber: 'HR. Al-Bukhari',
  },
  {
    id: 'kalam-7',
    teksArab: 'إِنَّمَا الْأَعْمَالُ بِالنِّيَّاتِ وَإِنَّمَا لِكُلِّ امْرِئٍ مَا نَوَى',
    teksLatin: 'Innamal a‘malu bin-niyyati wa innama likullimri-in ma nawa.',
    terjemah: 'Sesungguhnya setiap amal tergantung pada niatnya, dan setiap orang akan mendapatkan apa yang ia niatkan.',
    sumber: 'HR. Al-Bukhari & Muslim',
  },
];

export function getDayOfYear(date: Date = new Date()): number {
  const start = new Date(date.getFullYear(), 0, 0);
  const diff = date.getTime() - start.getTime();
  return Math.floor(diff / (1000 * 60 * 60 * 24));
}

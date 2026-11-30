// The practice papers: last year's responsi sheet (Lembar Penilaian Responsi Junior Projek,
// pages 66-68), sections A1-A4, B and C. Task text is quoted as printed (Indonesian); maths is
// written in plain Unicode. Field labels say exactly what number to type.

export const SECTIONS = {
  A: 'A. Pemahaman Penggunaan Peralatan Lab [45 poin]',
  B: 'B. Perancangan Filter LPF Pasif [25 poin]',
  C: 'C. Perancangan Filter Aktif [50 poin]',
  RLC: 'RLC. Untai RLC Seri: Resonansi, Frekuensi Cut-off dan Q [latihan]',
};

const K_HINT = n =>
  `The sheet calls K${n} "gain" but writes vo/vi = K${n}/(s + ωc${n}). Enter either the low-frequency gain vo/vi ` +
  `(a plain ratio) or K${n} = gain × ωc${n} in rad/s; both are accepted, but use the same definition for every K (K1–K4); the tick says which one matched. Measure K at a low frequency, well below the cut-off. If the output is too small to read, enter 0.`;
const PCT_HINT = 'Percent, from your own numbers above (e.g. 12,5).';

export const PAPERS = [
  {
    id: 'A1', section: 'A', no: '1', poin: 10,
    tugas: [
      'Bangkitkan gelombang tegangan sinusoidal v1(t) = 1.5 + 2sin(2000πt) dari Arbitrary Function Generator (AFG) Channel 1!',
      'Komponen penilaian: (a) Jenis Signal, (b) Freq. (c) Amp, (d) Offset, (e) Phase',
    ],
    fields: [],
  },
  {
    id: 'A2', section: 'A', no: '2', poin: 10,
    tugas: [
      'Tampilkan sinyal v1(t) pada osiloskop Channel 1! Dengan skala tinggi setiap kotak adalah 2V! Menggunakan DC Coupling!',
      'Komponen penilaian:',
      '(a) sinyal murni sinus,',
      'Menunjukkan dengan Cursor untuk:',
      '(b) Tegangan, Maximum, Minimum, dan Peak-to-Peak',
      '(c) Periode',
    ],
    fields: [],
    note: 'Show (b) with the V Cursor and (c) with the H Cursor; each tick is kept once earned (paraf), so you can switch cursor type between them.',
  },
  {
    id: 'A3', section: 'A', no: '3', poin: 5,
    tugas: [
      'Tampilkan sinyal v1(t) pada osiloskop Channel 1! Menggunakan AC Coupling! Untuk kondisi:',
      '(a) Tanpa attenuasi, dengan skala tinggi setiap kotak 2 V!',
      '(b) Dengan attenuasi 10 kali, dengan skala tinggi setiap kotak 200 mV!',
    ],
    fields: [],
    note: '(a) and (b) are separate set-ups; each tick is kept once earned (paraf).',
  },
  {
    id: 'A4', section: 'A', no: '4', poin: 15,
    tugas: [
      'Bangkitkan gelombang tegangan sinusoidal:',
      'Pada Channel 1 AFG v1i(t) = 1.5 + 2sin(2000πt)',
      'Pada Channel 2 AFG v2i(t) = 1.5 + 2cos(2000πt + π/2)',
      'Tampilkan pada osiloskop',
      'Pada Channel 1 Osiloscope: v1o(t) = 1.5 + 2sin(2000πt)',
      'Pada Channel 2 Osiloscope: v2o(t) = 1.5 + 2cos(2000πt + π/2)',
      'Komponen penilaian: (a) Memastikan bahwa beda fase antar dua puncak signal yang sama, adalah sebesar 360°, jika belum, maka harus dikalibrasi dahulu!',
      '(b) Membuktikan dengan Cursor beda fase antara dua isyarat di osiloskop, sama dengan beda fase antara dua isyarat di AFG!',
    ],
    fields: [],
  },
  {
    // Practice paper for the announced material ("untai RLC (termasuk Fc dan Q)"), written in the
    // sheet's style; not from last year's sheet. `track`: unlocked by A1–A4 alone, and B/C do not
    // wait for it (state.js isUnlocked).
    id: 'RLC', section: 'RLC', no: '1–5', poin: 30, track: 'rlc',
    input: 'Tegangan input: sinus dari AFG CH1 (mis. 2 Vpp, offset 0 V); frekuensi diatur sesuai tugas.',
    tugas: [
      '1. Rangkailah untai RLC seri (R, L, dan C dari kit) dengan sumber AFG CH1! Pasang probe Channel 1 osiloskop pada vin dan probe Channel 2 pada vout (output diambil pada R, C, L, atau L+C).',
      '2. Carilah frekuensi resonansi f0 dengan pengukuran, dan tentukan vout/vin pada f0! Biarkan AFG pada f0 saat dinilai.',
      '3. Ukurlah frekuensi cut-off bawah fL dan frekuensi cut-off atas fH (vout turun menjadi 1/√2 dari puncaknya, −3 dB)! Hitung BW = fH − fL dan Q = f0/BW. (Output pada R atau pada L+C.)',
      '4. Tunjukkan beda fase vout terhadap vin pada f0 (output pada R)! Atur AFG ke fL atau fH dan hitung atenuasi A = 20 log10(vout/vin) relatif terhadap puncak.',
      '5. Hitung f0 teoretis = 1/(2π√(LC)) dari nilai nominal komponen, lalu % selisih f0 terukur terhadap f0 teoretis!',
      'Dengan pengukuran BUKAN perhitungan! (kecuali no. 5)',
    ],
    note: 'Practice paper in the sheet\'s style for the announced material (untai RLC termasuk Fc dan Q), not from last year\'s sheet. Lab module values (Unit 3, Percobaan 2.1): R = 1 kΩ, L = 3.3 mH, C = 100 nF, sine 2 Vpp. Items 2 and 4 look at the AFG frequency when they tick (paraf), so leave the AFG where you measured.',
    fields: [
      { key: 'r_f0', label: '2. f0 terukur (Hz)', hint: 'Measured resonance frequency in Hz (f = ω/2π).' },
      { key: 'r_g0', label: '2. vout/vin pada f0', hint: 'Amplitude ratio (Vpp out / Vpp in), not dB.' },
      { key: 'r_fL', label: '3. fL (Hz)', hint: 'Lower −3 dB frequency, measured.' },
      { key: 'r_fH', label: '3. fH (Hz)', hint: 'Upper −3 dB frequency, measured.' },
      { key: 'r_bw', label: '3. BW = fH − fL (Hz)', hint: 'From your own fL and fH.' },
      { key: 'r_Q', label: '3. Q = f0/BW', hint: 'From your own f0 and BW (no unit).' },
      { key: 'r_ph', label: '4. Beda fase vout terhadap vin pada f0 (°)', hint: 'Degrees; negative when vout lags vin. AFG at f0.' },
      { key: 'r_db', label: '4. Atenuasi pada fL atau fH (dB)', hint: '20 log10(vout/vin) relative to the peak, with the AFG at your fL or fH.' },
      { key: 'r_f0t', label: '5. f0 teoretis (Hz)', hint: '1/(2π√(LC)) from the nominal L and C on the board.' },
      { key: 'r_pct', label: '5. % selisih', hint: 'Percent: |f0 terukur − f0 teoretis| / f0 teoretis × 100.' },
    ],
  },
  {
    id: 'B1', section: 'B', no: '1', poin: 10,
    input: 'Tegangan input yang digunakan adalah: v1(t) = 1 + 0.8sin(ωt)',
    tugas: [
      'Rancanglah filter pasif Low Pass Filter (LPF) orde satu dari komponen yang anda peroleh! Asumsikan fungsi alih output/input nya: vo(s)/vi(s) ≡ K1/(s + ωc1)',
      'Lakukan experiment untuk mendapatkan: (a) Frekuensi cut-off ωc1 (b) gain K1',
      'Dengan pengukuran BUKAN perhitungan!',
    ],
    fields: [
      { key: 'wc1', label: 'ωc1 (rad/s)', hint: 'Measured −3 dB point in rad/s (ω = 2πf).' },
      { key: 'K1', label: 'K1 (gain vo/vi, or gain × ωc1)', hint: K_HINT(1) },
    ],
  },
  {
    id: 'B2', section: 'B', no: '2–3', poin: 15, title: 'B2/B3',
    input: 'Tegangan input yang digunakan adalah: v1(t) = 1 + 0.8sin(ωt)',
    tugas: [
      '2. Hubungkan beban induktor pada tegangan output filter Anda! Asumsikan fungsi alih output/input nya: vo(s)/vi(s) ≡ K2/(s + ωc2)',
      'Lakukan experiment untuk mendapatkan: (a) Frekuensi cut-off ωc2 (b) gain K2',
      'Dengan pengukuran BUKAN perhitungan!',
      '3. Hitung berapa: (a) %ΔK ≙ |(K2 − K1)/K1| × 100%, (b) Faktor apa saja yang berpengaruh',
      '(c) %Δω ≙ |(ωc2 − ωc1)/ωc1| × 100%, (d) Faktor apa saja yang berpengaruh',
    ],
    fields: [
      { key: 'wc2', label: 'ωc2 (rad/s)', hint: 'With the inductor load connected.' },
      { key: 'K2', label: 'K2 (same definition as your K1)', hint: K_HINT(2) },
      { key: 'dK_B', label: '%ΔK', hint: PCT_HINT },
      { key: 'fK_B', label: '(b) Faktor yang berpengaruh (K)', text: true, hint: 'Free text, not auto-graded.' },
      { key: 'dW_B', label: '%Δω', hint: PCT_HINT },
      { key: 'fW_B', label: '(d) Faktor yang berpengaruh (ω)', text: true, hint: 'Free text, not auto-graded.' },
    ],
  },
  {
    id: 'C1', section: 'C', no: '1', poin: 25,
    input: 'Tegangan input yang digunakan adalah: v1(t) = 1 + 0.8sin(ωt)',
    tugas: [
      'Modifikasi filter pasif LPF tanpa beban Anda menjadi filter aktif tanpa beban agar output filter aktif tanpa beban nya memenuhi kriteria berikut: (definisikan va sebagai output filter pasif LPF tanpa beban, dan vb sebagai output filter aktif LPF tanpa beban)',
      '(a) 0.4va ≤ vb < va (b) Resistor berapa saja yang Anda pakai?',
      '(c) vb tidak ter-clip! (d) Berapa tegangan power supply yang Anda pakai?',
      'Note: boleh memanfaatkan komponen tambahan yang tersedia di tempat duduk masing-masing!',
      'Asumsikan fungsi alih output/input nya: vo(s)/vi(s) ≡ K3/(s + ωc3)',
      'Lakukan experiment untuk mendapatkan: (e) Frekuensi cut-off ωc4 (f) gain K4',
      'Dengan pengukuran BUKAN perhitungan!',
    ],
    note: 'The sheet prints ωc4/K4 in (e)/(f) but the transfer function above it is K3/(s + ωc3); the boxes below are ωc3 and K3.',
    fields: [
      { key: 'res', label: '(b) Resistor (mis. 10k 10k)', hint: 'Every resistor in the active filter, separated by spaces or ";". 4k7 and 4,7k both work.' },
      { key: 'vpos', label: '(d) V+ (V)', hint: 'Positive supply of the op-amp.' },
      { key: 'vneg', label: '(d) V− (V)', hint: 'Negative supply (0 for a single supply).' },
      { key: 'wc3', label: '(e) ωc3 (rad/s)', hint: 'Measured, no load.' },
      { key: 'K3', label: '(f) K3 (gain vo/vi, or gain × ωc3)', hint: K_HINT(3) },
    ],
  },
  {
    id: 'C2', section: 'C', no: '2–4', poin: 25, title: 'C2–C4',
    input: 'Tegangan input yang digunakan adalah: v1(t) = 1 + 0.8sin(ωt)',
    tugas: [
      '2. Hubungkan beban induktor pada tegangan output filter aktif Anda! Asumsikan fungsi alih output/input nya: vo(s)/vi(s) ≡ K4/(s + ωc4)',
      'Lakukan experiment untuk mendapatkan: (a) Frekuensi cut-off ωc4 (b) gain K4',
      'Dengan pengukuran BUKAN perhitungan!',
      '3. Hitung berapa: (a) %ΔK ≙ |(K2 − K1)/K1| × 100%, (b) Faktor apa saja yang berpengaruh',
      '(c) %Δω ≙ |(ωc2 − ωc1)/ωc1| × 100%, (d) Faktor apa saja yang berpengaruh',
      '4. Bandingkan input dan output LPF aktif saat diberikan ω = 10ωc4',
      'v out / v in = . . . .        Beda phase vo terhadap vi = . . . .',
    ],
    note: 'C3 repeats B3\'s formulas; here they compare the active filter with load (K4, ωc4) against without (K3, ωc3).',
    fields: [
      { key: 'wc4', label: '2(a) ωc4 (rad/s)', hint: 'With the inductor load on the active filter output.' },
      { key: 'K4', label: '2(b) K4 (same definition as your K3)', hint: K_HINT(4) },
      { key: 'dK_C', label: '3(a) %ΔK', hint: 'Percent: |K4 − K3| / K3 × 100.' },
      { key: 'fK_C', label: '3(b) Faktor yang berpengaruh (K)', text: true, hint: 'Free text, not auto-graded.' },
      { key: 'dW_C', label: '3(c) %Δω', hint: 'Percent: |ωc4 − ωc3| / ωc3 × 100.' },
      { key: 'fW_C', label: '3(d) Faktor yang berpengaruh (ω)', text: true, hint: 'Free text, not auto-graded.' },
      { key: 'g10', label: '4. vout/vin at ω = 10ωc4', hint: 'Amplitude ratio of the AC parts (Vpp out / Vpp in), not dB.' },
      { key: 'ph10', label: '4. Beda phase vo terhadap vi (°)', hint: 'Degrees; negative when vo lags vi.' },
    ],
  },
];

export const PAPER_IDS = PAPERS.map(p => p.id);
export const paperById = id => PAPERS.find(p => p.id === id);
/**
 * Papers that must be complete before `id` unlocks: every earlier paper on the main line (no
 * `track`) or on the same track. So RLC needs A1–A4, and B1 needs A1–A4 but not RLC.
 */
export function prerequisites(id) {
  const i = PAPERS.findIndex(p => p.id === id), track = PAPERS[i]?.track;
  return PAPERS.slice(0, Math.max(0, i)).filter(p => !p.track || p.track === track).map(p => p.id);
}

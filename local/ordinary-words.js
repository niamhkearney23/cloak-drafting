// Ordinary words for "Hide anything unusual" that the English word list
// (SCOWL, through the wordlist-english package) does not have: common Malay
// words, Malaysian legal and court words, legal English, titles, months and
// days, and abbreviations seen in Malaysian legal papers.
//
// Hand-written for Cloak from general knowledge of the language. Not taken
// from any test set, any client document or any other word list. No personal
// names are on it on purpose: a word here is never hidden by this mode.
// (A permissively licensed Malay word list was looked for on npm. The only one
// found, stopwords-ms (MIT), is drawn from news text and holds personal and
// party names such as Abdul, Ahmad, Najib, Mohd, Syed and UMNO, so it is not
// used.)

const words = (s) => s.split(/\s+/).filter(Boolean).map((w) => w.toLowerCase());

// Common Malay: function words, verbs, nouns and adjectives.
export const MALAY = words(`
  ada adalah agak agar akan akhir aku amat anda antara apa apabila apakah atas atau awal
  bagai bagaimana bagi bahagian bahawa baharu baik bakal banyak baru bawah beberapa begitu
  belum benar berapa berada berikut bersama besar betul bila boleh bukan bulan cara dalam
  dan dapat dari daripada dengan depan di dia diri dua hadapan hal hampir hanya hari harus
  hendak hingga ia iaitu ialah ini itu jadi jika juga jumlah kali kalau kami kamu kan kata
  ke kecil kedua kemudian kena kepada kerana kerja ketika kini kita lagi lain lalu lama
  lebih luar maka mahu mana masa masih mereka mesti mula mungkin namun nanti oleh orang pada
  paling para pernah perlu pertama pula pun saja sahaja sama sambil sangat saya sebab
  sebagai sebelum secara sedang sehingga sejak selagi selain selama selepas semua sendiri
  seorang seperti serta sesuatu setelah setiap sini situ suatu sudah supaya tahun tanpa
  tapi telah tempat tentang terhadap termasuk tersebut tetapi tiada tidak tiga untuk walau
  walaupun yang ya ini inilah itulah empat lima enam tujuh lapan sembilan sepuluh ratus ribu
  juta satu belas puluh
  ambil bawa beri bayar buat cakap datang dengar faham hantar jual beli jumpa kata lihat
  makan minum pergi pulang simpan tanya terima tulis baca guna tunggu cuba buka tutup
  berkata bertemu bekerja berjumpa membayar membuat memberi menerima menghantar menjual
  membeli mendapat mengambil meminta menulis menyatakan menyebabkan mengatakan memohon
  menuntut mengemukakan memfailkan dimaklumkan diberikan dibayar dibuat diterima dihantar
  difailkan dinyatakan disebut diminta dikenakan dipohon ditandatangani diperbuat
  rumah kereta wang duit bank syarikat pejabat kedai tanah bangunan kampung bandar negeri
  negara jalan lorong taman lot no nombor alamat telefon emel surat bil resit akaun cek
  harga kos bayaran hutang baki faedah sewa pinjaman jualan belian kontrak perjanjian
  pekerja majikan pengarah pemilik pembeli penjual penyewa tuan tanah keluarga anak isteri
  suami ibu bapa abang kakak adik saudara kawan rakan
  baik buruk besar kecil panjang pendek tinggi rendah baru lama penuh kosong benar salah
  sah betul segera lewat awal penting perlu wajib
  isnin selasa rabu khamis jumaat sabtu ahad
  januari februari mac april mei jun julai ogos september oktober november disember
  pagi petang malam tengah hari minggu bulan tahun tarikh masa jam minit saat
  ringgit sen peratus
  sila mohon terima kasih salam sekian hormat yang benar dengan hormatnya tuan puan
  encik cik saudari saudara
`);

// Malaysian legal and court words, in Malay and English.
export const LEGAL = words(`
  mahkamah tinggi rendah majistret sesyen rayuan persekutuan syariah perusahaan
  hakim pesuruhjaya kehakiman timbalan pendaftar penolong peguam bela cara peguambela
  peguamcara tetuan plaintif defendan pemohon responden perayu pencelah pihak ketiga
  saman writ pernyataan tuntutan pembelaan balasan tuntutan-balas jawapan afidavit
  afidavit-afidavit ikatan dokumen pliding notis usul permohonan penghakiman perintah
  keputusan alasan penghujahan hujahan bertulis lisan rekod rayuan nota prosiding
  pendengaran sebutan perbicaraan bicara kes guaman sivil jenayah keterangan saksi
  eksibit lampiran jadual seksyen subseksyen perkara perenggan kaedah kaedah-kaedah akta
  enakmen ordinan perlembagaan undang-undang kanun tatacara peraturan fasal klausa
  gadaian gadai janji kaveat hakmilik geran pajakan pindahmilik pertanahan wasiat
  probet surat kuasa mentadbir pusaka harta si mati waris pentadbir wasi amanah
  pemegang amanah penjamin jaminan gerenti injunksi interim ex parte inter partes
  kos ganti rugi gantirugi faedah bayaran mahkamah penyelesaian penyelesaian
  timbang tara penimbang tara pengantaraan muflis kebankrapan penggulungan
  pemiutang penghutang penghutang penghakiman pemiutang penghakiman
  sdn bhd berhad plt llp pte ltd enterprise trading holdings syarikat
  plaintiff plaintiffs defendant defendants applicant applicants respondent respondents
  appellant appellants intervener claimant petitioner deponent affirmant
  hereinafter aforesaid aforementioned hereto hereof herein hereunder thereof therein
  thereto thereunder whereas witnesseth notwithstanding pursuant inter alia mutatis
  mutandis prima facie bona fide ex parte inter partes sub judice res judicata ultra
  vires per curiam obiter dicta ratio decidendi locus standi quantum meruit
  affidavit affidavits exhibit exhibits annexure annexures enclosure enclosures writ
  summons pleading pleadings counterclaim subpoena injunction caveat chargee chargor
  mortgagee mortgagor lessee lessor assignee assignor guarantor indemnity indemnifier
  arbitration arbitrator mediation adjudication adjudicator liquidator receiver
  bankruptcy insolvency winding-up probate testator testatrix executor executrix
  administrator administratrix beneficiary beneficiaries trustee trustees
  solicitor solicitors advocate advocates counsel registrar judicial commissioner
  hon honourable justice lordship ladyship esq messrs
  sec ss para paras cl ch art arts pt reg regs
`);

// Words written with a capital in English that the word list keeps only in lowercase or not at all.
export const PROPER_ORDINARY = words(`
  january february march april may june july august september october november december
  jan feb mar apr jun jul aug sep sept oct nov dec
  monday tuesday wednesday thursday friday saturday sunday mon tue tues wed thu thur thurs fri sat sun
  english malay malaysian malaysia bahasa melayu chinese indian tamil mandarin cantonese hokkien
  islam islamic muslim christian christianity hindu buddhist sikh
  ringgit rm myr usd sgd
  mr mrs ms mdm dr prof dato datuk datin sri puan tun ybhg yb ym yab
  sir madam encik cik haji hajah hj hjh tuan ir ar ts
  ok re ref tel fax hp mobile email e-mail www http https pdf docx doc xls xlsx jpg png
  no nos pg pp vol ibid et al etc ie eg nb ps cc bcc attn encl fyi asap
  am pm gmt myt
`);

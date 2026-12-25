# EcoProblem

Ekologik ko‘rsatkichlarni mamlakatlar kesimida ko‘rsatadigan o‘zbek, ingliz va rus tillaridagi platforma.

## Ishga tushirish

Netlify’da loyiha ildizini publish directory sifatida belgilang. Functions katalogi `netlify/functions`. Mahalliy interfeys va funksiyalarni birga ko‘rish uchun Netlify CLI mavjud muhitda `netlify dev` buyrug‘idan foydalaning.

## Ma’lumotlar

World Bank indikatorlari har bir mamlakat uchun eng so‘nggi mavjud kuzatuvni qaytaradi. Kuzatuv yillari farq qilishi mumkin. PM2.5 yillik ta’sirlanish ko‘rsatkichi bo‘lib, AQI hisoblanmaydi. Aholi hisoblagichi U.S. Census Bureau bahosiga asoslanadi.

Kesh instansiya xotirasida bir soat yangi hisoblanadi. Yangilash muvaffaqiyatsiz bo‘lsa, 24 soatgacha avvalgi natija belgilab qaytarilishi mumkin. Yangi Netlify instansiyasida xotira keshi bo‘lmasligi mumkin.

## Sinov

Node.js 24 bilan `node --test tests/eco-data.test.mjs` buyrug‘ini bajaring. Sinovlar tashqi xizmatlarning sun’iy javoblari yordamida qisman natija, parallel so‘rov va kesh holatlarini tekshiradi.

## SEO

`/sitemap.xml` Netlify funksiyasi orqali asosiy sahifa uchun yaratiladi. Netlify’dagi `URL` qiymati asosiy domenni belgilaydi. Bo‘limlar hozir URL fragmentlari orqali ochiladi.

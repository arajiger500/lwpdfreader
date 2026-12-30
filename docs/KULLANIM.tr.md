# LWPDFReader hızlı başlangıç

## İlk defterin

1. Kütüphaneden **New notebook** düğmesine dokun. Başlık yaz, sayfa sayısını 1 ile 200 arasında seç.
2. **Blank** boş, **Lined** çizgili, **Grid** kareli, **Dotted** noktalı kâğıt oluşturur.
3. **Create notebook** ile aç. Kalem seçili gelir. Bir PDF üzerinde çalışmak için **Import PDF** ile dosya açıp **Draw** düğmesine dokun.

## Kalem ve okuma

| İşlem                    | Nasıl yapılır?                                                                                                                                                  |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Yazmak veya işaretlemek  | Kalem veya fosforlu kalem simgesini seç. Renk ve kalınlık her araç için ayrı tutulur.                                                                           |
| Düz çizmek               | Cetveli aç veya çizmeye başlarken Shift tuşunu basılı tut.                                                                                                      |
| Parmakla çizimi kapatmak | Parmak simgesini aç. Ekrana parmakla dokunmak çizgi oluşturmaz. El simgesiyle kaydırabilirsin.                                                                  |
| Silmek                   | Silgiyi çizginin üzerinden geçir. Tek harekette sildiğin tüm çizgileri birlikte geri alabilirsin.                                                               |
| Geri almak               | Çizim araçları açıkken geri ve ileri oklarını veya Ctrl/⌘ Z ve Ctrl/⌘ Shift Z kısayollarını kullan. Oturumda son 80 çizim işlemi tutulur.                       |
| Okumaya dönmek           | **Done** ile araçları kapat. Metin seçince renk seçenekleri açılır. Taranmış sayfalarda **Region** ile alan işaretleyebilirsin.                                 |
| Metin aramak             | Büyütece dokun veya Ctrl/⌘ F kullan. Enter sonraki, Shift Enter önceki sonuca geçer. Esc aramayı kapatır. El yazısı ve metin katmanı olmayan taramalar aranmaz. |

## Kaydetmek, paylaşmak ve yedeklemek

- Çizimlerini cihazındaki tarayıcı saklar. **Drawing not saved** görürsen uygulamayı kapatmadan önce depolama alanını kontrol et ve **Retry** ile yeniden dene.
- Birine işaretlenmiş bir kopya vermek için sağ üstten yan paneli açıp **Export annotated PDF** seç. Çizimler ve vurgular sayfaya işlenir. Yazılı notlar, yorum desteği olan okuyucularda sayfa yorumu olarak görünür. Paylaşmadan önce özel notlarını kontrol et.
- Düzenlemeye devam etmek için **Export document backup** veya tüm kütüphane için **Export backup** kullan. JSON yedeğinin yanında içe aktardığın orijinal PDF’leri sakla. İşaretlenmiş PDF ayrı bir dosyadır ve orijinalin yerine geçmez.
- **Restore backup** ile JSON dosyasını yükle. Defter kâğıdı yeniden oluşturulur. Diğer belgeler için aynı orijinal PDF’yi tekrar içe aktar. Yedekler birleştirildiği için eski bir yedek silinmiş çizgileri yeniden getirebilir.
- Uygulamayı ilk kez çevrimiçiyken aç. **Ready to read offline** uyarısını gördükten sonra bağlantısız kullanabilirsin. Veriler tarayıcıya ve site adresine bağlıdır. Önizlemeden başka bir adrese geçmeden önce yedek al.

## Kitaba bağlı beyaz tahtalar

**Restore backup** ile orijinal v3 JSON dosyanı seç. Daha önce tahtalar ayrı defterlere dönüştüyse onları silmeden orijinal yedeği yeniden yükle. Önceki dönüştürülmüş dosyada nokta koordinatları yok. Eksik görünen kitapları **Import PDF** ile aynı PDF dosyasından ekle.

Sayfadaki yeşil tahta simgesine dokun. Tahta kitabın üzerinde açılır. **Done** ile aynı yere dönersin. Yeni bir tahta için yan panelde **Pin whiteboard** seç ve sayfadaki bir noktaya dokun. Kitap yedeği bağlantıları ve tahta çizimlerini içerir. Bağlantısı kalmamış tahtalar kütüphanede **Unlinked whiteboard** olarak görünür.

Eski tahtadaki çizimler oranları korunarak yakınlaştırılabilir bir yüzeye sığdırılır. Sonsuz tuval, kalem basıncı ve silme geçmişi aktarılmaz. Eski yedeği sakla.

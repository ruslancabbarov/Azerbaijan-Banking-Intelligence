# DAXİLİ BANK SİYASƏTİ: KREDİT ANDERRAYTİNQİ VƏ RİSK QİYMƏTLƏNDİRİLMƏSİ (2026)

## 1. Ümumi Müddəalar və Məqsəd
Bu sənəd bankın pərakəndə və istehlak kreditləri portfeli üzrə kredit müraciətlərinin qiymətləndirilməsi, defolt ehtimalının (PD) tətbiqi və kredit qərarlarının qəbul edilməsi qaydalarını müəyyən edir.

## 2. Müştəri Uyğunluq Tələbləri (Minimum Standartlar)
Kredit müraciətinin ilkin mərhələdən keçməsi üçün müştəri aşağıdakı tələblərə cavab verməlidir:
- **Yaş həddi:** Müraciət anında minimum 20 yaş, kreditin bitmə tarixində maksimum 65 yaş.
- **İş stajı (`emp_length`):** Cari iş yerində minimum 6 ay fasiləsiz rəsmi iş stajı. Ümumi əmək stajı minimum 1 il olmalıdır.
- **Gəlir tələbi:** Rəsmi xalis aylıq gəlir Bakı şəhəri üzrə minimum 500 AZN, regionlar üzrə minimum 400 AZN təşkil etməlidir.
- **Borc Yükü Əmsalı (DTI - Debt-to-Income):** Bütün aktiv kredit öhdəlikləri üzrə aylıq ödənişlərin cəmi müştərinin rəsmi aylıq xalis gəlirinin 45%-dən çox ola bilməz.

## 3. Risk Kateqoriyaları və PD (Defolt Ehtimalı) Hədləri
LightGBM skoring modelinin hesabladığı Defolt Ehtimalı (PD) əsasında müştərilər 4 risk qrupuna bölünür:
- **Aşağı Risk (Grade A — PD < 5%):** Avtomatik təsdiq (Straight-Through Processing). Standart faiz dərəcəsindən 1.5% güzəşt tətbiq oluna bilər.
- **Orta-Aşağı Risk (Grade B — PD 5% – 12%):** Standart şərtlərlə təsdiq. Gəlir sənədlərinin avtomatik elektron yoxlanışı kifayətdir.
- **Orta-Yüksək Risk (Grade C — PD 12% – 25%):** Manual anderraytinq tələb olunur. Kredit məbləği maksimum 30% azaldıla və ya əlavə zamin/təminat tələb oluna bilər.
- **Yüksək Risk (Grade D — PD > 25%):** Avtomatik imtina (Reject). Müştəri yalnız 6 ay sonra kredit tarixçəsi yaxşılaşdıqda yenidən müraciət edə bilər.

## 4. SHAP İzahlılıq və İmtina Səbəblərinin Açıqlanması
Kredit imtina edildikdə və ya məbləğ azaldıldıqda, kredit analitiki (Worker view) SHAP dəyərlərinə əsasən əsas 3 mənfi təsir faktorunu qeyd etməlidir. Müştəriyə yalnız ümumi səbəblər (məsələn, "yüksək borc yükü", "qeyri-kafi iş stajı", "kredit tarixçəsində gecikmələr") bildirilir; daxili model əmsalları və PD faizi müştəriyə açıqlanmır.
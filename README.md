# Retool, HubSpot & Supabase Yönetici Paneli Altyapısı (Boilerplate)

Bu depo (repository), Bionluk platformundaki **Retool & Supabase Yönetici Paneli ve Dashboard Geliştirme** hizmetlerim için hazırlanmış kurumsal seviyede bir şablon / referans projedir.

Proje, düşük kodlu (low-code) arayüz araçlarının arkasında çalışan veri güvenliği, değiştirilemez loglama (audit logs), API entegrasyonu ve çift onay (Maker-Checker / 4-Göz Kuralı) mimarisini teknik olarak kanıtlamak amacıyla geliştirilmiştir.

---

## 🚀 Proje Mimarisi & Görsel Zihin Haritası

Sistemin arayüz, backend API ve veritabanı seviyesindeki veri akış şeması şu şekildedir:

```mermaid
graph TD
    classDef main fill:#6366F1,stroke:#4F46E5,stroke-width:2px,color:#fff;
    classDef db fill:#10B981,stroke:#059669,stroke-width:2px,color:#fff;
    classDef integrate fill:#A78BFA,stroke:#8B5CF6,stroke-width:2px,color:#fff;
    classDef ui fill:#3B82F6,stroke:#2563EB,stroke-width:2px,color:#fff;

    subgraph Retool_UI ["Retool Arayüz Katmanı"]
        UI_Table["İşlem Onay Tablosu (Retool)"]:::ui
        UI_Btn["Onayla Butonu (Disabled if Maker)"]:::ui
    end

    subgraph API_Proxy ["Node.js Express API (server.js)"]
        Verify["API Kimlik Doğrulama"]:::main
        Check_4Eyes["4-Göz Kuralı Kontrolü (Maker != Checker)"]:::main
        Format_Cents["Kuruş Tabanlı Matematik Doğrulama"]:::main
    end

    subgraph DB_Layer ["Supabase (PostgreSQL)"]
        RLS["Row-Level Security (RLS) Yetkileri"]:::db
        Trigger["PG Audit Trigger Fonksiyonu"]:::db
        Audit_Log["Audit Logs Tablosu (Immutable)"]:::db
        Trans_Table["Transactions Tablosu"]:::db
    end

    subgraph Integrations ["Dış Entegrasyonlar"]
        TG_Bot["Telegram Bot API (2FA Onay Bildirimi)"]:::integrate
        HS_CRM["HubSpot CRM (Kişi Senkronizasyonu)"]:::integrate
    end

    UI_Table --> UI_Btn
    UI_Btn -- "POST /api/transactions/:id/approve" --> Verify
    Verify --> Check_4Eyes
    Check_4Eyes --> Format_Cents
    Format_Cents -- "Telegram Bildirimi Fırlat" --> TG_Bot
    Format_Cents -- "Transaction Update" --> Trans_Table
    Trans_Table --> Trigger
    Trigger --> Audit_Log
    Format_Cents -- "Onay Sonrası CRM Sync" --> HS_CRM
    HS_CRM --> Trans_Table
    Trans_Table --> RLS
```

---

## 🛠️ Mimari Detaylar ve Standartlar

### 1. Maker-Checker (4-Göz) Güvenlik Filtresi
Finansal işlemlerde dolandırıcılığı veya hataları önlemek adına, bir işlemi oluşturan kişi (`Maker`), o işlemi kendisi onaylayamaz. `server.js` dosyasındaki `/api/transactions/:id/approve` ucu, işlemi oluşturan `created_by` ID'si ile onaylamaya çalışan yöneticinin `userId` değerini karşılaştırarak bu kuralı veritabanı güncellemesinden önce denetler.

### 2. Kuruş Tabanlı Hassas Hesaplama (Minor-Unit)
Muhasebe ve finansal doğruluk standartları gereği, veri tabanında ve API isteklerinde `float` veya `double` kullanımı yasaklanmıştır (ondalık sayı yuvarlama hatalarını önlemek için). Tüm parasal alanlar `amount_cents` olarak, en küçük para biriminde (örneğin kuruş/cents) tam sayı (`integer/bigint`) olarak saklanır ve işlenir.

### 3. Değiştirilemez Loglama (Immutable Audit Log)
Veri tabanında yapılan tüm `INSERT`, `UPDATE` ve `DELETE` işlemleri, PostgreSQL trigger fonksiyonu (`process_audit_logging`) sayesinde otomatik olarak `audit_logs` tablosuna eski ve yeni değerleri içeren JSONB formatında kaydedilir. Bu log tablosuna ait verilerin güncellenmesi veya silinmesi PostgreSQL kuralları (`RULE`) ile tamamen engellenerek değiştirilemez (immutable) hale getirilmiştir.

### 4. Row-Level Security (RLS)
Supabase/Postgres seviyesinde RLS politikaları tanımlanmıştır. `transactions` tablosundaki kayıtları sadece rolleri `Maker` veya `Checker` olan doğrulanmış kullanıcılar görebilir; güncellemeleri ise sadece `Checker` rolü yapabilir.

---

## 🚀 Yerel Çalıştırma (Kurulum)

API sunucusunu test etmek için:

1. Bağımlılıkları kurun:
   ```bash
   npm init -y
   npm install express axios
   ```
2. Sunucuyu başlatın:
   ```bash
   node server.js
   ```
3. SQL dosyalarını Supabase veya yerel Postgres SQL editörünüzde çalıştırarak tabloları oluşturun.

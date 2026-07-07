-- Retool & Supabase Kurumsal Yönetici Kontrol Paneli Veritabanı Şeması
-- Bu dosya, RLS, Audit Logging ve Maker-Checker (Çift Onay) tetikleyicilerini içerir.

-- 1. Rol Tanımlamaları ve Tabloları
CREATE TABLE IF NOT EXISTS user_roles (
    id SERIAL PRIMARY KEY,
    role_name VARCHAR(50) UNIQUE NOT NULL
);

INSERT INTO user_roles (role_name) VALUES ('Administrator'), ('Maker'), ('Checker') ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email VARCHAR(255) UNIQUE NOT NULL,
    role_id INT REFERENCES user_roles(id),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 2. Müşteriler ve Finansal Hareketler (Transactions)
CREATE TABLE IF NOT EXISTS customers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    first_name VARCHAR(100) NOT NULL,
    last_name VARCHAR(100) NOT NULL,
    hubspot_contact_id VARCHAR(100) UNIQUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id UUID REFERENCES customers(id),
    amount_cents BIGINT NOT NULL, -- Para birimleri minor-unit (kuruş) olarak tutulur (Float/Double yasak)
    currency VARCHAR(3) DEFAULT 'TRY',
    status VARCHAR(50) DEFAULT 'Pending', -- Pending, Approved, Rejected
    created_by UUID REFERENCES users(id),
    approved_by UUID REFERENCES users(id),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 3. Değiştirilemez Loglama Sistemi (Immutable Audit Logging)
CREATE TABLE IF NOT EXISTS audit_logs (
    id BIGSERIAL PRIMARY KEY,
    table_name VARCHAR(100) NOT NULL,
    action_type VARCHAR(20) NOT NULL, -- INSERT, UPDATE, DELETE
    row_id UUID NOT NULL,
    old_data JSONB,
    new_data JSONB,
    performed_by UUID REFERENCES users(id),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Audit logların değiştirilmesini veya silinmesini engelleyen kural (Immutability)
CREATE RULE no_delete_audit_logs AS ON DELETE TO audit_logs DO INSTEAD NOTHING;
CREATE RULE no_update_audit_logs AS ON UPDATE TO audit_logs DO INSTEAD NOTHING;

-- 4. PostgreSQL Audit Trigger Fonksiyonu
CREATE OR REPLACE FUNCTION process_audit_logging()
RETURNS TRIGGER AS $$
DECLARE
    current_user_id UUID;
BEGIN
    -- Uygulama seviyesinde set edilen kullanıcı ID'si çekilir
    current_user_id := NULLIF(current_setting('app.current_user_id', true), '')::UUID;

    IF (TG_OP = 'INSERT') THEN
        INSERT INTO audit_logs (table_name, action_type, row_id, new_data, performed_by)
        VALUES (TG_TABLE_NAME, 'INSERT', NEW.id, to_jsonb(NEW), current_user_id);
        RETURN NEW;
    ELSIF (TG_OP = 'UPDATE') THEN
        INSERT INTO audit_logs (table_name, action_type, row_id, old_data, new_data, performed_by)
        VALUES (TG_TABLE_NAME, 'UPDATE', NEW.id, to_jsonb(OLD), to_jsonb(NEW), current_user_id);
        RETURN NEW;
    ELSIF (TG_OP = 'DELETE') THEN
        INSERT INTO audit_logs (table_name, action_type, row_id, old_data, performed_by)
        VALUES (TG_TABLE_NAME, 'DELETE', OLD.id, to_jsonb(OLD), current_user_id);
        RETURN OLD;
    END IF;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

-- Trigger'ları tablolara bağlama
CREATE TRIGGER audit_transactions_trigger
AFTER INSERT OR UPDATE OR DELETE ON transactions
FOR EACH ROW EXECUTE FUNCTION process_audit_logging();

CREATE TRIGGER audit_customers_trigger
AFTER INSERT OR UPDATE OR DELETE ON customers
FOR EACH ROW EXECUTE FUNCTION process_audit_logging();

-- 5. Row-Level Security (RLS) Tanımlamaları
ALTER TABLE transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;

-- Maker ve Checker rollerine göre okuma yetkisi (Politika)
CREATE POLICY select_transactions_policy ON transactions
    FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM users 
            WHERE users.id = auth.uid() 
            AND users.role_id IN (SELECT id FROM user_roles WHERE role_name IN ('Maker', 'Checker', 'Administrator'))
        )
    );

-- Sadece Maker rolündekiler yeni işlem ekleyebilir
CREATE POLICY insert_transactions_maker ON transactions
    FOR INSERT
    TO authenticated
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM users 
            WHERE users.id = auth.uid() 
            AND users.role_id = (SELECT id FROM user_roles WHERE role_name = 'Maker')
        )
    );

-- Sadece Checker rolündekiler durum güncelleyebilir (Onay / Red)
CREATE POLICY update_transactions_checker ON transactions
    FOR UPDATE
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM users 
            WHERE users.id = auth.uid() 
            AND users.role_id = (SELECT id FROM user_roles WHERE role_name = 'Checker')
        )
    );

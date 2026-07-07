// Retool & Supabase Admin Panel Backend (Action Wrapper API)
// Bu API, Retool paneli ile veritabanı arasında kurumsal mantığı ve Maker-Checker kurallarını yürütür.

const express = require('express');
const axios = require('axios');
const app = express();
app.use(express.json());

// Mock Veritabanı Bağlantısı (Supabase Client Simülasyonu)
const supabase = {
    setSessionUser: (userId) => {
        // PostgreSQL app.current_user_id değerini set eder
        console.log(`[Database] RLS için aktif kullanıcı set edildi: ${userId}`);
    },
    query: async (sql, params) => {
        console.log(`[SQL Execute] ${sql} with params:`, params);
        return { rows: [] };
    }
};

// 1. HubSpot CRM Çift Yönlü Senkronizasyonu (Mock)
async function syncCustomerToHubSpot(customerData) {
    console.log(`[HubSpot Integration] Müşteri HubSpot CRM ile senkronize ediliyor:`, customerData);
    try {
        // Gerçek API çağrı şablonu
        // const response = await axios.post('https://api.hubapi.com/crm/v3/objects/contacts', {
        //     properties: {
        //         email: customerData.email,
        //         firstname: customerData.firstName,
        //         lastname: customerData.lastName
        //     }
        // }, {
        //     headers: { Authorization: `Bearer ${process.env.HUBSPOT_ACCESS_TOKEN}` }
        // });
        return { hubspotId: "hs_" + Math.random().toString(36).substr(2, 9) };
    } catch (error) {
        console.error(`[HubSpot Error] Senkronizasyon hatası:`, error.message);
        throw error;
    }
}

// 2. Telegram Bot API 2FA Bildirim Entegrasyonu (Checker Onayı İçin)
async function sendApprovalAlertToChecker(transactionId, amount, currency, makerEmail) {
    const message = `🔔 *Yeni İşlem Onay Talebi!*\n\n` +
                    `*İşlem ID:* ${transactionId}\n` +
                    `*Tutar:* ${amount / 100} ${currency}\n` +
                    `*Maker (Oluşturan):* ${makerEmail}\n\n` +
                    `Lütfen Retool panelinden onay durumunu doğrulayın.`;
                    
    console.log(`[Telegram Send] Checker grubuna bildirim gönderildi:\n`, message);
    
    // Gerçek API çağrı şablonu
    // await axios.post(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    //     chat_id: process.env.TELEGRAM_CHAT_ID,
    //     text: message,
    //     parse_mode: 'Markdown'
    // });
}

// 3. API Uç Noktaları

// A. Maker: Yeni finansal işlem oluşturma talebi (Pending)
app.post('/api/transactions', async (req, res) => {
    const { customerId, amountCents, currency, userId, userEmail, userRole } = req.body;

    // Güvenlik ve Kurallar
    if (userRole !== 'Maker') {
        return res.status(403).json({ error: 'Sadece Maker rolündeki kullanıcılar işlem başlatabilir.' });
    }

    // Muhasebe Standardı: Kuruş/cent hassasiyeti kontrolü
    if (!Number.isInteger(amountCents) || amountCents <= 0) {
        return res.status(400).json({ error: 'Geçersiz tutar. Parasal alanlar kuruş (integer) cinsinden olmalıdır.' });
    }

    const transactionId = "tx_" + Math.random().toString(36).substr(2, 9);
    console.log(`[Maker Action] Yeni işlem oluşturuldu. ID: ${transactionId}`);

    // Supabase RLS için oturum kullanıcısını set ediyoruz
    supabase.setSessionUser(userId);
    
    // Veritabanı kaydı (Simüle)
    await supabase.query(
        `INSERT INTO transactions (id, customer_id, amount_cents, currency, status, created_by) VALUES ($1, $2, $3, $4, $5, $6)`,
        [transactionId, customerId, amountCents, currency, 'Pending', userId]
    );

    // Checker onay grubuna Telegram'dan onay mesajı fırlatıyoruz
    await sendApprovalAlertToChecker(transactionId, amountCents, currency, userEmail);

    res.status(201).json({
        message: 'İşlem oluşturuldu, Checker onayı bekleniyor.',
        transactionId,
        status: 'Pending'
    });
});

// B. Checker: İşlemi onaylama veya reddetme (4-Göz Kuralı)
app.post('/api/transactions/:id/approve', async (req, res) => {
    const transactionId = req.params.id;
    const { userId, userRole, action } = req.body; // action: 'Approve' or 'Reject'

    if (userRole !== 'Checker') {
        return res.status(403).json({ error: 'Sadece Checker rolündeki yöneticiler işlem onaylayabilir veya reddedebilir.' });
    }

    // Veritabanından işlem detayları çekilir (Simüle)
    // const transaction = await db.getTransaction(transactionId);
    const mockTransaction = {
        id: transactionId,
        created_by: "user_maker_123", // İşlemi oluşturan Maker ID'si
        amount_cents: 250000,
        currency: 'TRY',
        customer_id: "cust_987"
    };

    // 4-Göz Kuralı Koruması: İşlemi oluşturan kişi kendisi onaylayamaz!
    if (mockTransaction.created_by === userId) {
        return res.status(400).json({ error: 'Maker-Checker kuralı ihlali: Kendi oluşturduğunuz işlemi onaylayamazsınız!' });
    }

    supabase.setSessionUser(userId);

    if (action === 'Approve') {
        console.log(`[Checker Action] İşlem onaylandı. ID: ${transactionId}`);
        
        // Veritabanını güncelle
        await supabase.query(
            `UPDATE transactions SET status = $1, approved_by = $2, updated_at = NOW() WHERE id = $3`,
            ['Approved', userId, transactionId]
        );

        // İşlem onaylandığı için müşteriyi CRM ile senkronize et
        await syncCustomerToHubSpot({
            id: mockTransaction.customer_id,
            email: "musteri@sirket.com",
            firstName: "Mehmet",
            lastName: "Yılmaz"
        });

        return res.status(200).json({ status: 'Approved', transactionId });
    } else {
        console.log(`[Checker Action] İşlem reddedildi. ID: ${transactionId}`);
        await supabase.query(
            `UPDATE transactions SET status = $1, updated_at = NOW() WHERE id = $2`,
            ['Rejected', transactionId]
        );
        return res.status(200).json({ status: 'Rejected', transactionId });
    }
});

// Port Tanımlama
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`[Server Running] Action-Wrapper API port ${PORT} üzerinde aktif.`);
});

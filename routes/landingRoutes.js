import express from "express";
import db from "../config.js";

const router = express.Router();

// The landing page needs several queries, so we use the promise
// version of the connection with async / await
const dbp = db.promise();

// GET API: All landing page content
router.get("/", async (req, res) => {

    try {

        const [
            [settingRows],
            [serviceRows],
            [deviceRows],
            [benefitRows],
            [hourRows]
        ] = await Promise.all([

            // Business information and website texts
            dbp.query(`
                SELECT setting_group, setting_key, setting_value
                FROM settings
                WHERE setting_group IN ('general', 'website')
            `),

            dbp.query(`
                SELECT id, name, description
                FROM website_services
                WHERE is_active = TRUE
                ORDER BY sort_order, id
            `),

            dbp.query(`
                SELECT id, name
                FROM website_supported_devices
                WHERE is_active = TRUE
                ORDER BY sort_order, id
            `),

            dbp.query(`
                SELECT id, title, description
                FROM website_benefits
                WHERE is_active = TRUE
                ORDER BY sort_order, id
            `),

            dbp.query(`
                SELECT days, hours
                FROM business_hours
                ORDER BY sort_order, id
            `)
        ]);

        // Turn the setting rows into objects: general.businessName, website.heroTitle, ...
        const general = {};
        const website = {};

        settingRows.forEach((row) => {
            const group = row.setting_group === "general" ? general : website;

            group[row.setting_key] = row.setting_value;
        });

        // Same shape as landingPageData.js in the frontend
        return res.json({
            shop: {
                name: general.businessName,
                tagline: website.tagline
            },

            hero: {
                title: website.heroTitle,
                highlight: website.heroHighlight,
                description: website.heroDescription,
                imageUrl: website.heroImageUrl
            },

            services: serviceRows,

            supportedDevices: deviceRows,

            devicesImageUrl: website.devicesImageUrl,

            about: {
                title: website.aboutTitle,
                description: website.aboutDescription,
                imageUrl: website.aboutImageUrl
            },

            benefits: benefitRows,

            contact: {
                phone: general.phone,
                whatsapp: website.whatsapp,
                email: general.email,
                address: general.address,

                openingHours: hourRows.map(
                    (row) => `${row.days}: ${row.hours}`
                ),

                mapUrl: website.mapUrl,
                mapEmbedUrl: website.mapEmbedUrl,
                mapImageUrl: website.mapImageUrl
            }
        });

    } catch (err) {

        console.log("Error retrieving landing page:", err.message);

        return res.status(500).json({
            message: "Error retrieving landing page content"
        });
    }
});

// GET API: Track a repair by ticket ID (public, no customer details)
router.get("/track/:id", (req, res) => {

    const ticketId = req.params.id.trim().toUpperCase();

    const q = `
        SELECT r.id, r.status, r.received_at, r.updated_at, r.completed_at,
               d.type, d.brand, d.model
        FROM repairs r
        JOIN devices d ON d.id = r.device_id
        WHERE r.id = ?
    `;

    db.query(q, [ticketId], (err, data) => {

        if (err) {
            console.log("Error tracking repair:", err);

            return res.status(500).json({
                message: "Error retrieving repair status"
            });
        }

        if (data.length === 0) {
            return res.status(404).json({
                message: "No repair found with this ticket ID."
            });
        }

        const repair = data[0];

        return res.json({
            id: repair.id,
            status: repair.status,
            deviceType: repair.type,
            deviceName: `${repair.brand} ${repair.model}`,
            receivedAt: repair.received_at,
            updatedAt: repair.updated_at,
            completedAt: repair.completed_at
        });
    });
});

export default router;

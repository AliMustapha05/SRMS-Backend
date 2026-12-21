import express from "express";
import db from "../config.js";

const router = express.Router();

// Each dashboard needs several queries, so we use the promise
// version of the connection with async / await instead of callbacks
const dbp = db.promise();

const repairStatuses = [
    "Received",
    "Pending Inspection",
    "In Progress",
    "Waiting for Parts",
    "Ready for Pickup",
    "Completed",
    "Cancelled"
];

// Statuses considered finished by the technician
const finishedStatuses = ["Ready for Pickup", "Completed"];

const priorityOrder = { High: 1, Medium: 2, Low: 3 };

const monthNames = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"
];

// Outstanding balance of all invoices: total - discount - payments
const outstandingBalanceQuery = `
    SELECT COALESCE(SUM(GREATEST(t.total - COALESCE(p.paid, 0), 0)), 0) AS balance
    FROM (
        SELECT i.id, SUM(it.quantity * it.price) - i.discount AS total
        FROM invoices i
        JOIN invoice_items it ON it.invoice_id = i.id
        GROUP BY i.id, i.discount
    ) t
    LEFT JOIN (
        SELECT invoice_id, SUM(amount) AS paid
        FROM payments
        GROUP BY invoice_id
    ) p ON p.invoice_id = t.id
`;

// Repair with its device, customer and technician
const repairDetailsQuery = `
    SELECT r.id, r.status, r.priority, r.problem, r.received_at, r.updated_at,
           d.type AS device_type, d.brand AS device_brand, d.model AS device_model,
           c.name AS customer_name, c.phone AS customer_phone,
           t.name AS technician_name
    FROM repairs r
    JOIN devices d ON d.id = r.device_id
    JOIN customers c ON c.id = d.customer_id
    LEFT JOIN employees t ON t.id = r.technician_id
`;

// Convert a repair row to the shape the frontend uses
const formatRepair = (row) => ({
    id: row.id,
    status: row.status,
    priority: row.priority,
    problem: row.problem,
    receivedAt: row.received_at,
    updatedAt: row.updated_at,
    device: {
        type: row.device_type,
        brand: row.device_brand,
        model: row.device_model
    },
    customer: {
        name: row.customer_name,
        phone: row.customer_phone
    },
    technician: row.technician_name
        ? { name: row.technician_name }
        : null
});

// Percentage change between two values
const getTrend = (current, previous) => {
    const change = previous
        ? Math.round(((current - previous) / previous) * 100)
        : current > 0 ? 100 : 0;

    return {
        change: Math.abs(change),
        direction: change < 0 ? "down" : "up"
    };
};

// Build the admin header notifications from the database
const getAdminNotifications = async () => {

    const [[[totals]], [partRows]] = await Promise.all([
        dbp.query(`
            SELECT
                COALESCE(SUM(DATE(received_at) = CURDATE()), 0) AS new_today,
                COALESCE(SUM(status = 'Ready for Pickup'), 0) AS ready_for_pickup
            FROM repairs
        `),

        dbp.query(`
            SELECT id, name, quantity
            FROM inventory_parts
            WHERE quantity <= minimum_stock
            ORDER BY quantity
        `)
    ]);

    const notifications = [];

    if (Number(totals.new_today) > 0) {
        notifications.push({
            id: "new-repairs",
            message: `${totals.new_today} new repair request(s) today`,
            read: false
        });
    }

    if (Number(totals.ready_for_pickup) > 0) {
        notifications.push({
            id: "ready-for-pickup",
            message: `${totals.ready_for_pickup} repair(s) ready for pickup`,
            read: false
        });
    }

    partRows.forEach((part) => {
        notifications.push({
            id: `stock-${part.id}`,
            message: part.quantity === 0
                ? `${part.name} is out of stock`
                : `${part.name} stock is low`,
            read: false
        });
    });

    return notifications;
};

// GET API: Admin header notifications (used on every admin page)
router.get("/admin/notifications", async (req, res) => {

    try {

        return res.json(await getAdminNotifications());

    } catch (err) {

        console.log("Admin notifications error:", err.message);

        return res.status(500).json({
            message: "Error loading notifications"
        });
    }
});

// GET API: Admin dashboard
router.get("/admin", async (req, res) => {

    try {

        const [
            [statusRows],
            [recentRows],
            [lowStockRows],
            [workloadRows],
            [monthlyRows],
            [weeklyRows],
            [[ticketTotals]],
            [[revenueTotals]],
            [[durationRow]],
            [[customerTotals]],
            [[balanceRow]],
            notifications
        ] = await Promise.all([

            // Number of repairs in each status
            dbp.query(`
                SELECT status, COUNT(*) AS total
                FROM repairs
                GROUP BY status
            `),

            // Latest updated repairs
            dbp.query(`${repairDetailsQuery}
                ORDER BY r.updated_at DESC
                LIMIT 5
            `),

            // Parts at or below their minimum stock
            dbp.query(`
                SELECT id, name, category, quantity, minimum_stock
                FROM inventory_parts
                WHERE quantity <= minimum_stock
                ORDER BY quantity
            `),

            // Active repairs of each technician
            dbp.query(`
                SELECT e.id, e.name, COUNT(r.id) AS repairs
                FROM employees e
                LEFT JOIN repairs r
                       ON r.technician_id = e.id
                      AND r.status NOT IN ('Completed', 'Cancelled')
                WHERE e.role = 'Technician'
                GROUP BY e.id, e.name
                ORDER BY e.id
            `),

            // Repairs received in each of the last 6 months
            dbp.query(`
                SELECT YEAR(received_at) AS year, MONTH(received_at) AS month,
                       COUNT(*) AS total
                FROM repairs
                WHERE received_at >= DATE_FORMAT(CURDATE(), '%Y-%m-01') - INTERVAL 5 MONTH
                GROUP BY YEAR(received_at), MONTH(received_at)
            `),

            // Payments of this month, grouped by week (days 1-7 = week 1, ...)
            dbp.query(`
                SELECT CEIL(DAY(paid_at) / 7) AS week, SUM(amount) AS revenue
                FROM payments
                WHERE paid_at >= DATE_FORMAT(CURDATE(), '%Y-%m-01')
                GROUP BY CEIL(DAY(paid_at) / 7)
            `),

            // New tickets this week and last week
            dbp.query(`
                SELECT
                    COALESCE(SUM(received_at >= CURDATE() - INTERVAL 7 DAY), 0) AS this_week,
                    COALESCE(SUM(received_at >= CURDATE() - INTERVAL 14 DAY
                             AND received_at < CURDATE() - INTERVAL 7 DAY), 0) AS last_week
                FROM repairs
            `),

            // Revenue this month and last month
            dbp.query(`
                SELECT
                    COALESCE(SUM(CASE WHEN paid_at >= DATE_FORMAT(CURDATE(), '%Y-%m-01')
                                      THEN amount END), 0) AS this_month,
                    COALESCE(SUM(CASE WHEN paid_at >= DATE_FORMAT(CURDATE(), '%Y-%m-01') - INTERVAL 1 MONTH
                                       AND paid_at < DATE_FORMAT(CURDATE(), '%Y-%m-01')
                                      THEN amount END), 0) AS last_month
                FROM payments
            `),

            // Average repair duration in days (completed repairs)
            dbp.query(`
                SELECT AVG(TIMESTAMPDIFF(HOUR, received_at, completed_at)) / 24 AS days
                FROM repairs
                WHERE status = 'Completed' AND completed_at IS NOT NULL
            `),

            // Total customers and customers added this month
            dbp.query(`
                SELECT COUNT(*) AS total,
                       COALESCE(SUM(created_at >= DATE_FORMAT(CURDATE(), '%Y-%m-01')), 0) AS this_month
                FROM customers
            `),

            dbp.query(outstandingBalanceQuery),

            getAdminNotifications()
        ]);

        // All statuses, including the ones with no repairs
        const statusCounts = repairStatuses.map((status) => ({
            name: status,
            value: statusRows.find((row) => row.status === status)?.total || 0
        }));

        // Last 6 months, including months with no repairs
        const monthlyRepairs = Array.from({ length: 6 }, (_, index) => {
            const date = new Date();
            date.setDate(1);
            date.setMonth(date.getMonth() - (5 - index));

            const row = monthlyRows.find(
                (item) =>
                    item.year === date.getFullYear() &&
                    item.month === date.getMonth() + 1
            );

            return {
                month: monthNames[date.getMonth()],
                repairs: row?.total || 0
            };
        });

        const weeklyRevenue = [1, 2, 3, 4, 5].map((week) => ({
            week: `Week ${week}`,
            revenue: weeklyRows.find((row) => Number(row.week) === week)?.revenue || 0
        }));

        const previousCustomers =
            customerTotals.total - Number(customerTotals.this_month);

        return res.json({
            statusCounts,

            recentRepairs: recentRows.map(formatRepair),

            lowStockParts: lowStockRows.map((part) => ({
                id: part.id,
                name: part.name,
                category: part.category,
                quantity: part.quantity,
                minimumStock: part.minimum_stock
            })),

            technicianWorkload: workloadRows,

            monthlyRepairs,

            weeklyRevenue,

            notifications,

            ticketTrend: getTrend(
                Number(ticketTotals.this_week),
                Number(ticketTotals.last_week)
            ),

            metrics: {
                monthlyRevenue: revenueTotals.this_month,

                revenueTrend: getTrend(
                    revenueTotals.this_month,
                    revenueTotals.last_month
                ),

                averageRepairDays: durationRow.days === null
                    ? null
                    : Number(Number(durationRow.days).toFixed(1)),

                totalCustomers: customerTotals.total,

                customerTrend: getTrend(
                    customerTotals.total,
                    previousCustomers
                ),

                outstandingBalance: balanceRow.balance
            }
        });

    } catch (err) {

        console.log("Admin dashboard error:", err);

        return res.status(500).json({
            message: "Error loading the admin dashboard"
        });
    }
});

// GET API: Cashier dashboard
router.get("/cashier", async (req, res) => {

    try {

        const [
            [[totals]],
            [[balanceRow]],
            [recentRows],
            [readyRows],
            [paymentRows]
        ] = await Promise.all([

            // Today's numbers
            dbp.query(`
                SELECT
                    (SELECT COUNT(*) FROM customers
                     WHERE DATE(created_at) = CURDATE()) AS today_customers,

                    (SELECT COUNT(*) FROM repairs
                     WHERE DATE(received_at) = CURDATE()) AS today_repairs,

                    (SELECT COUNT(*) FROM repairs
                     WHERE status = 'Ready for Pickup') AS ready_for_pickup,

                    (SELECT COALESCE(SUM(amount), 0) FROM payments
                     WHERE DATE(paid_at) = CURDATE()) AS today_payments,

                    (SELECT COUNT(*) FROM repairs
                     WHERE technician_id IS NULL
                       AND status NOT IN ('Completed', 'Cancelled')) AS unassigned_repairs
            `),

            dbp.query(outstandingBalanceQuery),

            // Latest repair tickets
            dbp.query(`${repairDetailsQuery}
                ORDER BY r.received_at DESC
                LIMIT 5
            `),

            // Devices ready for collection
            dbp.query(`${repairDetailsQuery}
                WHERE r.status = 'Ready for Pickup'
                ORDER BY r.updated_at DESC
            `),

            // Latest payments with invoice information
            dbp.query(`
                SELECT p.id, p.invoice_id, p.amount, p.method, p.paid_at,
                       i.customer_name, i.device_name
                FROM payments p
                JOIN invoices i ON i.id = p.invoice_id
                ORDER BY p.paid_at DESC, p.id DESC
                LIMIT 5
            `)
        ]);

        return res.json({
            summary: {
                todayCustomers: totals.today_customers,
                todayRepairs: totals.today_repairs,
                readyForPickup: totals.ready_for_pickup,
                todayPayments: totals.today_payments,
                pendingPayments: balanceRow.balance,
                unassignedRepairs: totals.unassigned_repairs
            },

            recentRepairs: recentRows.map(formatRepair),

            readyForPickup: readyRows.map(formatRepair),

            recentPayments: paymentRows.map((payment) => ({
                id: payment.id,
                invoiceId: payment.invoice_id,
                amount: payment.amount,
                method: payment.method,
                date: payment.paid_at,
                customerName: payment.customer_name,
                deviceName: payment.device_name
            }))
        });

    } catch (err) {

        console.log("Cashier dashboard error:", err);

        return res.status(500).json({
            message: "Error loading the cashier dashboard"
        });
    }
});

// GET API: Technician dashboard (customer details are not included)
router.get("/technician/:id", async (req, res) => {

    const technicianId = req.params.id;

    try {

        const [technicianRows] = await dbp.query(
            `SELECT id, name, capacity
             FROM employees
             WHERE id = ? AND role = 'Technician'`,
            [technicianId]
        );

        if (technicianRows.length === 0) {
            return res.status(404).json({
                message: "Technician not found"
            });
        }

        const technician = technicianRows[0];

        const [[repairRows], [activityRows]] = await Promise.all([

            // Repairs assigned to the technician
            dbp.query(`
                SELECT r.id, r.status, r.priority, r.problem,
                       r.received_at, r.updated_at, r.completed_at,
                       d.type, d.brand, d.model
                FROM repairs r
                JOIN devices d ON d.id = r.device_id
                WHERE r.technician_id = ?
            `, [technicianId]),

            // Latest updates on the technician's repairs
            dbp.query(`
                SELECT u.id, u.repair_id, u.title, u.status, u.created_at,
                       e.name AS by_name, d.brand, d.model
                FROM repair_updates u
                JOIN repairs r ON r.id = u.repair_id
                JOIN devices d ON d.id = r.device_id
                LEFT JOIN employees e ON e.id = u.created_by
                WHERE r.technician_id = ?
                ORDER BY u.created_at DESC, u.id DESC
                LIMIT 6
            `, [technicianId])
        ]);

        const repairs = repairRows.map((row) => ({
            id: row.id,
            status: row.status,
            priority: row.priority,
            problem: row.problem,
            receivedAt: row.received_at,
            updatedAt: row.updated_at,
            completedAt: row.completed_at,
            device: {
                type: row.type,
                brand: row.brand,
                model: row.model
            }
        }));

        // Repairs still being worked on, by priority then oldest first
        const activeRepairs = repairs
            .filter(
                (repair) =>
                    !finishedStatuses.includes(repair.status) &&
                    repair.status !== "Cancelled"
            )
            .sort(
                (a, b) =>
                    priorityOrder[a.priority] - priorityOrder[b.priority] ||
                    new Date(a.receivedAt) - new Date(b.receivedAt)
            );

        const completedRepairs = repairs.filter((repair) =>
            finishedStatuses.includes(repair.status)
        );

        // Count active repairs with the given statuses
        const countStatus = (...statuses) =>
            activeRepairs.filter((repair) =>
                statuses.includes(repair.status)
            ).length;

        const capacity = technician.capacity || 0;

        const percentage = capacity
            ? Math.min(100, Math.round((activeRepairs.length / capacity) * 100))
            : 0;

        return res.json({
            summary: {
                assigned: activeRepairs.length,
                awaitingInspection: countStatus("Received", "Pending Inspection"),
                inProgress: countStatus("In Progress"),
                waitingForParts: countStatus("Waiting for Parts"),
                highPriority: activeRepairs.filter(
                    (repair) => repair.priority === "High"
                ).length,
                completed: completedRepairs.length
            },

            activeRepairs,

            workload: {
                active: activeRepairs.length,
                capacity,
                available: Math.max(0, capacity - activeRepairs.length),
                percentage,
                level:
                    percentage >= 85
                        ? "high"
                        : percentage >= 50
                            ? "medium"
                            : "low",

                statusBreakdown: [
                    "Received",
                    "Pending Inspection",
                    "In Progress",
                    "Waiting for Parts"
                ].map((status) => ({
                    status,
                    count: countStatus(status)
                })),

                priorityBreakdown: ["High", "Medium", "Low"].map(
                    (priority) => ({
                        priority,
                        count: activeRepairs.filter(
                            (repair) => repair.priority === priority
                        ).length
                    })
                )
            },

            activities: activityRows.map((activity) => ({
                key: `${activity.repair_id}-${activity.id}`,
                repairId: activity.repair_id,
                deviceName: `${activity.brand} ${activity.model}`,
                title: activity.title,
                status: activity.status,
                date: activity.created_at,
                by: activity.by_name || "System"
            }))
        });

    } catch (err) {

        console.log("Technician dashboard error:", err);

        return res.status(500).json({
            message: "Error loading the technician dashboard"
        });
    }
});

export default router;

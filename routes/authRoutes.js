import express from "express";
import bcrypt from "bcryptjs";
import db from "../config.js";

const router = express.Router();

// POST API: Employee login
router.post("/login", (req, res) => {

    const { email, password } = req.body;

    // Validate required fields
    if (!email || !password) {
        return res.status(400).json({
            message: "Please enter your email and password."
        });
    }

    const q = `
        SELECT id, name, email, phone, password_hash, role,
               specialization, capacity, status, is_active
        FROM employees
        WHERE email = ?
    `;

    db.query(q, [email.trim().toLowerCase()], async (err, data) => {

        if (err) {
            console.log("Login error:", err.message);

            return res.status(500).json({
                message: "Error signing in: the server cannot connect to the database."
            });
        }

        const employee = data[0];

        // Same message for a wrong email or a wrong password
        if (!employee) {
            return res.status(401).json({
                message: "Invalid email or password."
            });
        }

        // Compare the password with the stored bcrypt hash
        const passwordMatches = await bcrypt.compare(
            password,
            employee.password_hash
        );

        if (!passwordMatches) {
            return res.status(401).json({
                message: "Invalid email or password."
            });
        }

        if (!employee.is_active) {
            return res.status(403).json({
                message: "Your account is inactive. Please contact your administrator."
            });
        }

        // Record the login time
        db.query(
            "UPDATE employees SET last_login_at = NOW() WHERE id = ?",
            [employee.id]
        );

        // Never send the password hash to the frontend
        return res.json({
            message: "Login successful!",
            employee: {
                id: employee.id,
                name: employee.name,
                email: employee.email,
                phone: employee.phone,
                role: employee.role,
                specialization: employee.specialization,
                capacity: employee.capacity,
                status: employee.status,
                active: Boolean(employee.is_active)
            }
        });
    });
});

export default router;

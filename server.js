import express from "express";
import cors from "cors";

import landingRoutes from "./routes/landingRoutes.js";
import authRoutes from "./routes/authRoutes.js";
import dashboardRoutes from "./routes/dashboardRoutes.js";

const app = express();

const PORT = Number(process.env.PORT) || 5000;

// Middleware
app.use(cors());
app.use(express.json());

// Test API
app.get("/", (req, res) => {
    res.send("FixTech SRMS API is running!");
});

// Landing page APIs: /landing/...
app.use("/landing", landingRoutes);

// Login API: /auth/login
app.use("/auth", authRoutes);

// Dashboard APIs: /dashboard/...
app.use("/dashboard", dashboardRoutes);

// Start server
app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});

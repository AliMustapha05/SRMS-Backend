import mysql from "mysql2";

// MySQL connection pool. The real values are read from the .env file
// (copy .env.example to .env and put your MySQL password there).
// A pool works like createConnection (db.query(...)), but it returns an
// error right away when MySQL refuses the connection, and it reconnects
// by itself if MySQL restarts.
const db = mysql.createPool({
    host: process.env.DB_HOST || "localhost",
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "",
    database: process.env.DB_NAME || "srms",
    port: Number(process.env.DB_PORT) || 3306,

    // Return DECIMAL columns (prices, amounts) as numbers instead of text
    decimalNumbers: true
});

// Test the connection when the server starts
db.getConnection((err, connection) => {
    if (err) {
        console.log("Database connection failed:", err.message);
        return;
    }

    console.log("Connected to MySQL database!");

    connection.release();
});

export default db;

const crypto = require("node:crypto");
const { AppError } = require("../errors");

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const key = crypto.scryptSync(password, salt, 32).toString("hex");
  return `${salt}:${key}`;
}

function checkPassword(password, stored) {
  const [salt, key] = stored.split(":");
  const test = crypto.scryptSync(password, salt, 32);
  return crypto.timingSafeEqual(Buffer.from(key, "hex"), test);
}

function authenticate(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS auth_users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    phone TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS auth_sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL
  )`);

  // Demo users, created once so you can log in without a seed script
  const count = db.prepare("SELECT COUNT(*) AS n FROM auth_users").get().n;
  if (count === 0) {
    const insert = db.prepare(
      "INSERT INTO auth_users (phone, password_hash, role) VALUES (?, ?, ?)",
    );
    insert.run("670000000", hashPassword("demo-owner"), "owner");
    insert.run("671000000", hashPassword("demo-seller"), "seller");
  }

  return (req, res, next) => {
    if (req.method === "POST" && req.path === "/auth/login") {
      const { phone, password } = req.body ?? {};
      const user = db
        .prepare("SELECT * FROM auth_users WHERE phone = ?")
        .get(phone);
      if (!user || !checkPassword(String(password), user.password_hash)) {
        throw new AppError(401, "UNAUTHORIZED", "Wrong phone or password");
      }
      const token = crypto.randomBytes(24).toString("hex");
      db.prepare(
        "INSERT INTO auth_sessions (token, user_id) VALUES (?, ?)",
      ).run(token, user.id);
      return res.json({ token, role: user.role });
    }

    const header = req.headers.authorization ?? "";
    const token = header.replace("Bearer ", "");
    const user = db
      .prepare(
        `SELECT u.id, u.phone, u.role FROM auth_sessions s
         JOIN auth_users u ON u.id = s.user_id WHERE s.token = ?`,
      )
      .get(token);
    if (!user) throw new AppError(401, "UNAUTHORIZED", "Please log in");
    req.user = user;
    next();
  };
}

function requireRole(role) {
  return (req, res, next) => {
    if (!req.user || req.user.role !== role) {
      throw new AppError(403, "FORBIDDEN", `Only the ${role} can do this`);
    }
    next();
  };
}

module.exports = { authenticate, requireRole };

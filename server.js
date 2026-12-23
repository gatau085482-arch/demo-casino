const express = require("express");
const Database = require("better-sqlite3");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const cors = require("cors");

const app = express();
const db = new Database(process.env.DB_PATH || "casino.db");
const JWT_SECRET = process.env.JWT_SECRET || "ganti-di-produksi";

app.use(cors());
app.use(express.json());

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,
  balance INTEGER DEFAULT 1000,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS spins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  bet INTEGER,
  win INTEGER,
  reels TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
`);

const SYMBOLS = ["🍒","🍋","🍊","🍇","⭐","💎"];
const WEIGHTS = [30, 25, 20, 15, 7, 3];
const PAYOUT = { "🍒":5, "🍋":10, "🍊":15, "🍇":25, "⭐":50, "💎":100 };
const COST = 10;

function pick() {
  let r = Math.random() * 100, acc = 0;
  for (let i = 0; i < SYMBOLS.length; i++) {
    acc += WEIGHTS[i];
    if (r < acc) return SYMBOLS[i];
  }
  return SYMBOLS[0];
}

function auth(req, res, next) {
  const h = req.headers.authorization || "";
  const token = h.replace("Bearer ", "");
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: "Unauthorized" });
  }
}

app.post("/api/register", (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: "Isi semua" });
  try {
    const hash = bcrypt.hashSync(password, 10);
    const info = db.prepare("INSERT INTO users (username, password) VALUES (?, ?)").run(username, hash);
    const token = jwt.sign({ id: info.lastInsertRowid, username }, JWT_SECRET);
    res.json({ token, username, balance: 1000 });
  } catch (e) {
    res.status(400).json({ error: "Username sudah dipakai" });
  }
});

app.post("/api/login", (req, res) => {
  const { username, password } = req.body;
  const user = db.prepare("SELECT * FROM users WHERE username = ?").get(username);
  if (!user || !bcrypt.compareSync(password, user.password))
    return res.status(400).json({ error: "Salah username/password" });
  const token = jwt.sign({ id: user.id, username }, JWT_SECRET);
  res.json({ token, username, balance: user.balance });
});

app.get("/api/me", auth, (req, res) => {
  const user = db.prepare("SELECT id, username, balance FROM users WHERE id = ?").get(req.user.id);
  res.json(user);
});

app.post("/api/spin", auth, (req, res) => {
  const bet = parseInt(req.body.bet) || COST;
  const user = db.prepare("SELECT * FROM users WHERE id = ?").get(req.user.id);
  if (user.balance < bet) return res.status(400).json({ error: "Saldo kurang" });

  const reels = [pick(), pick(), pick()];
  let win = 0;
  if (reels[0] === reels[1] && reels[1] === reels[2]) {
    win = PAYOUT[reels[0]] * bet / 10;
  } else if (reels[0] === reels[1] || reels[1] === reels[2] || reels[0] === reels[2]) {
    win = bet / 2;
  }

  const newBalance = user.balance - bet + win;
  db.prepare("UPDATE users SET balance = ? WHERE id = ?").run(newBalance, user.id);
  db.prepare("INSERT INTO spins (user_id, bet, win, reels) VALUES (?, ?, ?, ?)").run(user.id, bet, win, reels.join(","));

  res.json({ reels, win, balance: newBalance });
});

app.get("/api/leaderboard", (req, res) => {
  const rows = db.prepare("SELECT username, balance FROM users ORDER BY balance DESC LIMIT 10").all();
  res.json(rows);
});

app.get("/api/history", auth, (req, res) => {
  const rows = db.prepare("SELECT bet, win, reels, created_at FROM spins WHERE user_id = ? ORDER BY id DESC LIMIT 20").all(req.user.id);
  res.json(rows);
});

app.get("/", (req, res) => {
  res.send(`<!DOCTYPE html>
<html lang="id"><head><meta charset="UTF-8"><title>Demo Casino — Koin Virtual</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:monospace;background:#0a0a0a;color:#0f0;padding:1rem;max-width:720px;margin:auto}
h1{color:#ff0;margin-bottom:1rem}
input,button{font-family:monospace;padding:.5rem;margin:.2rem 0;width:100%;background:#111;color:#0f0;border:1px solid #0f0}
button{cursor:pointer;background:#0f0;color:#111;font-weight:bold}
.card{border:1px solid #0f0;padding:1rem;margin:1rem 0}
.reels{font-size:3rem;text-align:center;letter-spacing:1rem;margin:1rem 0}
.row{display:flex;gap:.5rem}.row>*{flex:1}
.small{font-size:.85rem;color:#8f8}
.win{color:#ff0}.lose{color:#f55}
table{width:100%;border-collapse:collapse;font-size:.85rem}
td,th{border:1px solid #0f0;padding:.3rem;text-align:left}
</style></head><body>
<div id="app"></div>
<script>
const API="/api";let token=localStorage.getItem("token"),user=null;
async function api(p,o={}){const r=await fetch(API+p,{...o,headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{}),...(o.headers||{})}});const d=await r.json();if(!r.ok)throw new Error(d.error||"Error");return d;}
function render(){const a=document.getElementById("app");if(!token||!user)return renderAuth(a);renderGame(a);}
function renderAuth(a){a.innerHTML=\`<h1>🎰 Demo Casino</h1><div class="card"><div class="small">Saldo awal 1000 koin virtual. Bukan uang sungguhan.</div><input id="u" placeholder="username"><input id="p" type="password" placeholder="password"><div class="row"><button id="login">Login</button><button id="reg">Daftar</button></div><div id="msg" class="small"></div></div>\`;
document.getElementById("login").onclick=async()=>{try{const d=await api("/login",{method:"POST",body:JSON.stringify({username:u.value,password:p.value})});token=d.token;localStorage.setItem("token",token);user={username:d.username,balance:d.balance};render();}catch(e){document.getElementById("msg").textContent=e.message;}};
document.getElementById("reg").onclick=async()=>{try{const d=await api("/register",{method:"POST",body:JSON.stringify({username:u.value,password:p.value})});token=d.token;localStorage.setItem("token",token);user={username:d.username,balance:d.balance};render();}catch(e){document.getElementById("msg").textContent=e.message;}};}
async function renderGame(a){a.innerHTML=\`<h1>🎰 Demo Casino</h1><div class="card"><div>User: <b>\${user.username}</b> | Saldo: <b id="bal">\${user.balance}</b> koin</div><button id="logout" style="width:auto;margin-top:.5rem">Logout</button></div><div class="card"><div class="reels" id="reels">❓ ❓ ❓</div><div class="row"><input id="bet" type="number" value="10" min="10" step="10"><button id="spin">Tarik</button></div><div id="result" class="small"></div></div><div class="card"><h3>Leaderboard</h3><table id="lb"></table></div><div class="card"><h3>Riwayat</h3><table id="hist"></table></div>\`;
document.getElementById("logout").onclick=()=>{token=null;localStorage.removeItem("token");user=null;render();};
document.getElementById("spin").onclick=async()=>{try{const bet=parseInt(document.getElementById("bet").value)||10;const d=await api("/spin",{method:"POST",body:JSON.stringify({bet})});document.getElementById("reels").textContent=d.reels.join(" ");document.getElementById("bal").textContent=d.balance;user.balance=d.balance;const r=document.getElementById("result");r.textContent=d.win>0?\`Menang \${d.win} koin\`:"Kalah";r.className=d.win>0?"win":"lose";loadLeaderboard();loadHistory();}catch(e){document.getElementById("result").textContent=e.message;}};
loadLeaderboard();loadHistory();}
async function loadLeaderboard(){const rows=await api("/leaderboard");document.getElementById("lb").innerHTML="<tr><th>#</th><th>User</th><th>Saldo</th></tr>"+rows.map((r,i)=>\`<tr><td>\${i+1}</td><td>\${r.username}</td><td>\${r.balance}</td></tr>\`).join("");}
async function loadHistory(){const rows=await api("/history");document.getElementById("hist").innerHTML="<tr><th>Bet</th><th>Win</th><th>Reels</th></tr>"+rows.map(r=>\`<tr><td>\${r.bet}</td><td>\${r.win}</td><td>\${r.reels}</td></tr>\`).join("");}
async function init(){if(token){try{user=await api("/me");}catch{token=null;localStorage.removeItem("token");}}render();}
init();
</script></body></html>`);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, "0.0.0.0", () => console.log(`Live on ${PORT}`));

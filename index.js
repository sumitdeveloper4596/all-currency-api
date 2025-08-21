const express = require("express");
const axios = require("axios");
const cors = require("cors");

const app = express();
app.use(cors());

const PORT = process.env.PORT || 5000;

// Open-source, keyless dataset (daily updated)
const CDN_BASE = "https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api";
const latestRoot = `${CDN_BASE}@latest/v1`;
const dayRoot = (d) => `${CDN_BASE}@${d}/v1`;

// In-memory cache (CDN hits कम करने के लिए)
const cache = new Map();
const TTL_MS = 12 * 60 * 60 * 1000; // 12 घंटे

function getCached(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.t > hit.ttl) { cache.delete(key); return null; }
  return hit.v;
}
function setCached(key, value, ttl = TTL_MS) {
  cache.set(key, { v: value, t: Date.now(), ttl });
}
async function getJSON(url, ttl = TTL_MS) {
  const c = getCached(url);
  if (c) return c;
  const { data } = await axios.get(url, { timeout: 10000 });
  setCached(url, data, ttl);
  return data;
}

async function fetchRates(base, date) {
  const b = base.toLowerCase();
  const root = date ? dayRoot(date) : latestRoot;
  const url = `${root}/currencies/${b}.json`;
  try {
    // historical हो तो cache लंबा रख दो
    const data = await getJSON(url, date ? 7 * 24 * 60 * 60 * 1000 : TTL_MS);
    return data; // { date, usd: { inr: 83.2, ... } }
  } catch (e) {
    // अगर historical नहीं मिला, latest पर fallback
    if (date) {
      const data = await getJSON(`${latestRoot}/currencies/${b}.json`);
      return data;
    }
    throw e;
  }
}

// Health check
app.get("/health", (req, res) => res.json({ ok: true }));

// 1) सभी currencies
app.get("/currencies", async (req, res) => {
  try {
    const data = await getJSON(`${latestRoot}/currencies.json`);
    res.json(data);
  } catch {
    res.status(500).json({ error: "Failed to fetch currency list" });
  }
});

// 2) base के खिलाफ rates
app.get("/rates", async (req, res) => {
  const base = (req.query.base || "USD").toUpperCase();
  const date = req.query.date; // YYYY-MM-DD
  try {
    const data = await fetchRates(base, date);
    res.json({ base, date: data.date, rates: data[base.toLowerCase()] });
  } catch {
    res.status(500).json({ error: "Failed to fetch rates" });
  }
});

// 3) conversion
app.get("/convert", async (req, res) => {
  const from = (req.query.from || "").toUpperCase();
  const to = (req.query.to || "").toUpperCase();
  const amountStr = req.query.amount || "0";
  const date = req.query.date;

  if (!from || !to || !amountStr) {
    return res.status(400).json({ error: "Missing parameters: from,to,amount" });
  }
  const amount = Number(amountStr);
  if (!isFinite(amount)) return res.status(400).json({ error: "Invalid amount" });

  try {
    const data = await fetchRates(from, date);
    const rates = data[from.toLowerCase()];
    const rate = rates?.[to.toLowerCase()];
    if (!rate) return res.status(400).json({ error: "Invalid currency code" });

    const converted = Number((amount * rate).toFixed(6));
    res.json({ from, to, amount, converted, rate, date: data.date });
  } catch {
    res.status(500).json({ error: "Conversion failed" });
  }
});

app.listen(PORT, () =>
  console.log(`💱 Currency API listening on http://localhost:${PORT}`)
);

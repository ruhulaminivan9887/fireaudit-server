const express = require('express');
const app = express();
app.use(express.json({ limit: '50kb' }));

// Simple in-memory rate limiter
const ipStore = {};
const DAILY_LIMIT = 10;

function getToday() {
  return new Date().toISOString().slice(0, 10);
}

// Serve the frontend
const path = require('path');
app.use(express.static(path.join(__dirname, 'public')));

// CORS
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Headers', 'Content-Type');
  res.header('Access-Control-Allow-Methods', 'POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// Audit endpoint
app.post('/api/audit', async (req, res) => {
  // Rate limit
  const ip = (req.headers['x-forwarded-for'] || req.ip || 'unknown').split(',')[0].trim();
  const key = ip + '::' + getToday();
  if (!ipStore[key]) ipStore[key] = 0;
  ipStore[key]++;

  if (ipStore[key] > DAILY_LIMIT) {
    return res.status(429).json({ error: 'Daily limit of 10 free audits reached. Resets at midnight UTC.' });
  }

  const remaining = DAILY_LIMIT - ipStore[key];
  const apiKey = process.env.ANTHROPIC_API_KEY;

  if (!apiKey) {
    return res.status(500).json({ error: 'API key not configured on server.' });
  }

  const { messages } = req.body;
  if (!messages) {
    return res.status(400).json({ error: 'Missing messages' });
  }

  try {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 1500,
        messages,
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      return res.status(response.status).json({ error: data.error?.message || 'Anthropic error' });
    }

    res.set('X-RateLimit-Remaining', String(remaining));
    res.json(data);

  } catch (err) {
    res.status(502).json({ error: 'Server error: ' + err.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log('FireAudit server running on port ' + PORT));

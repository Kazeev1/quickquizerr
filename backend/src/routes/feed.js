const express = require('express');
const rateLimit = require('express-rate-limit');
const { recentFinishes } = require('../services/finishFeed');

const router = express.Router();

// The ticker polls about once a minute; this only stops abuse.
const feedLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  message: { error: 'Слишком много запросов. Попробуйте позже.' },
});

// GET /api/feed/finished — last 20 finished public tests (24 h), nickname only
router.get('/finished', feedLimiter, (req, res) => {
  res.set('Cache-Control', 'public, max-age=15');
  res.json({ items: recentFinishes() });
});

module.exports = router;

const express = require('express');
const { getPicture } = require('../services/pictureStore');

const router = express.Router();

// GET /api/pictures/:id — picture of a question. Open to everyone, like tests with a direct link:
// the id is known only from the text of the question. The content behind an id never changes.
router.get('/:id', (req, res) => {
  const picture = /^[0-9a-f]{12}$/.test(req.params.id) ? getPicture(req.params.id) : null;
  if (!picture) return res.status(404).json({ error: 'Картинка не найдена' });
  res.set('Cache-Control', 'public, max-age=31536000, immutable');
  res.type(picture.mime).send(Buffer.from(picture.data));
});

module.exports = router;

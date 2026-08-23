const express = require('express');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.static(__dirname));
app.use(express.json({ limit: '50mb' }));

let serverDataset = [];

app.get('/api/dataset', (req, res) => {
  res.json(serverDataset);
});

app.post('/api/dataset', (req, res) => {
  const { caption, frames } = req.body;
  if (!caption || !frames) {
    return res.status(400).json({ error: 'Caption and frames required' });
  }
  serverDataset.push({ id: Date.now(), caption: caption.toLowerCase().trim(), frames });
  res.status(201).json({ success: true, totalItems: serverDataset.length });
});

app.delete('/api/dataset/:id', (req, res) => {
  const id = parseInt(req.params.id);
  serverDataset = serverDataset.filter(item => item.id !== id);
  res.json({ success: true, dataset: serverDataset });
});

app.listen(PORT, () => {
  console.log(`Pixel-Average Video Generator running at http://localhost:${PORT}`);
});

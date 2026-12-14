import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const port = Number(process.env.PORT) || 3000;

app.get(['/admin', '/admin/'], (_req, res) => {
  res.sendFile(path.join(__dirname, 'admin', 'index.html'));
});

app.get(['/verify-email', '/verify-email/'], (_req, res) => {
  res.sendFile(path.join(__dirname, 'verify-email', 'index.html'));
});

app.use(express.static(__dirname));

app.use((req, res) => {
  if (req.method === 'GET' && req.accepts('html')) {
    if (req.path === '/admin' || req.path.startsWith('/admin/')) {
      return res.sendFile(path.join(__dirname, 'admin', 'index.html'));
    }
    if (req.path === '/verify-email' || req.path.startsWith('/verify-email/')) {
      return res.sendFile(path.join(__dirname, 'verify-email', 'index.html'));
    }
    return res.sendFile(path.join(__dirname, 'index.html'));
  }
  return res.status(404).end();
});

app.listen(port, '0.0.0.0', () => {
  console.log(`BD Tool listening on http://0.0.0.0:${port}`);
});

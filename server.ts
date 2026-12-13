import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { AccessStore } from './src/server/accessStore.ts';
import { createApp } from './src/server/createApp.ts';
import { SignalStore } from './src/server/signalStore.ts';

const PORT = 3000;
const dbPath = path.resolve(process.cwd(), 'data', 'vip-signal.db');
const signalStore = new SignalStore(dbPath);
const accessStore = new AccessStore(dbPath);

async function startServer(): Promise<void> {
  const app = createApp({ signalStore, accessStore });

  const isProd = process.env.NODE_ENV === 'production';
  if (isProd) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`VIP SIGNAL MODE server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start VIP SIGNAL MODE server:', err);
  process.exit(1);
});

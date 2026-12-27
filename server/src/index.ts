// server/src/index.ts
import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { apiRouter } from './routes/api';
import { startScheduler } from './jobs/scheduler';

dotenv.config();
export const app = express();

app.use(cors());
app.use(express.json());
app.get('/health', (_req, res) => res.json({ status: 'ok' }));
app.use('/api', apiRouter);

const PORT = Number(process.env.PORT || 5000);
if (require.main === module) {
  app.listen(PORT, async () => {
    console.log(`Server running on http://localhost:${PORT}`);
    await startScheduler();
  });
}
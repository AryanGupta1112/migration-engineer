import express from 'express';

const app = express();
app.get('/items/:id', (req, res) => res.status(200).json({ id: req.params.id }));
app.get('/health', (req, res) => res.status(200).json({ ready: true }));

export default app;

import express from 'express';
import users from './routes/users.mjs';
import { requireToken } from './middleware/authentication.mjs';
import { validateItem } from './middleware/validation.mjs';
import { errorHandler } from './middleware/errors.mjs';
import { saveUser } from './persistence/store.mjs';

const app = express();
app.use(express.json());
app.get('/health', (req, res) => res.status(200).json({ ready: true }));
app.get('/items/:id', (req, res) => res.status(200).json({ id: req.params.id }));
app.post('/items', validateItem, (req, res) => res.status(201).json(saveUser({ id: '2', name: req.body.name })));
app.use('/users', requireToken, users);
app.use(errorHandler);

export default app;

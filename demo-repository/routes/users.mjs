import express from 'express';
import { findUser } from '../persistence/store.mjs';

const router = express.Router();
router.get('/:id', (req, res) => {
  const user = findUser(req.params.id);
  if (!user) return res.status(404).json({ error: 'User not found' });
  res.json(user);
});
export default router;

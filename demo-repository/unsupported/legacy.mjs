import express from 'express';

const router = express.Router();
router.all('/legacy/*', (req, res) => res.status(200).send('legacy catch-all'));

export default router;

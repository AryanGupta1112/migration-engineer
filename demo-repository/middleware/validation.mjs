export function validateItem(req, res, next) {
  if (!req.body || typeof req.body.name !== 'string' || !req.body.name.trim()) {
    return res.status(400).json({ error: 'name is required' });
  }
  next();
}

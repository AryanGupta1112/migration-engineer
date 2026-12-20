export function requireToken(req, res, next) {
  if (req.headers.authorization !== 'Bearer demo-token') {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  next();
}

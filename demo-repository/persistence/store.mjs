const users = new Map([['1', { id: '1', name: 'Ada' }]]);
export function findUser(id) { return users.get(String(id)); }
export function saveUser(user) { users.set(String(user.id), user); return user; }

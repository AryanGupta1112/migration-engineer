export const routes = {
  Overview: '/overview',
  Migrations: '/migrations',
  Files: '/files',
  Project: '/project',
  Dependencies: '/dependencies',
  'Night Shift': '/android-migrations',
  Verification: '/verification',
  'Agent Trace': '/agent-trace',
  Activity: '/activity',
  Journal: '/journal',
  Compare: '/compare',
  Agent: '/agent',
  Settings: '/settings',
};

export function displayName(view) {
  if (view === 'Night Shift') return 'Android migrations';
  return view === 'Agent' ? 'Ask Cipher' : view === 'Agent Trace' ? 'Cipher Trace' : view;
}

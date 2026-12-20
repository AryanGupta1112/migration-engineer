export const routes = {
  Overview: '/overview',
  Migrations: '/migrations',
  Files: '/files',
  Project: '/project',
  Dependencies: '/dependencies',
  Verification: '/verification',
  'Agent Trace': '/agent-trace',
  Activity: '/activity',
  Journal: '/journal',
  Compare: '/compare',
  Agent: '/agent',
  Settings: '/settings',
};

export function displayName(view) {
  return view === 'Agent' ? 'Ask Cipher' : view === 'Agent Trace' ? 'Cipher Trace' : view;
}

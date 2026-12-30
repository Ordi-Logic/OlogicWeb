// Développement : serveur relancé à chaque changement et administration avec rechargement à chaud.
import { spawn } from 'node:child_process';
import './assets.mjs';

// Un serveur de développement ne s'annonce pas à OlogicLicensing, sauf demande (TELEMETRY=true).
process.env.TELEMETRY ??= 'false';

const run = (args) => spawn('npx', args, { stdio: 'inherit' });
const children = [
  run(['tsx', 'watch', '--env-file-if-exists=.env', 'apps/server/src/index.ts']),
  run(['vite', 'apps/admin']),
];
const stop = () => children.forEach((c) => c.kill());
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
children.forEach((c) => c.on('exit', stop));

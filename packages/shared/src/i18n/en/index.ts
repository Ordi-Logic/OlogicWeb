import { admin } from './admin';
import { labels } from './labels';
import { server } from './server';

export const en = { ...labels, ...server, ...admin };

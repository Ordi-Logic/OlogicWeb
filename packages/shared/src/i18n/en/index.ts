import { admin } from './admin';
import { labels } from './labels';
import { server } from './server';
import { shop } from './shop';

export const en = { ...labels, ...server, ...admin, ...shop };

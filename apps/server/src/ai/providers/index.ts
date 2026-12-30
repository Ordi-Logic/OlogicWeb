import { anthropicProvider } from './anthropic';
import { openaiProvider } from './openai';
import type { Provider, ProviderOptions } from './types';

export * from './types';
export const createProvider = (o: ProviderOptions): Provider => (o.kind === 'anthropic' ? anthropicProvider(o) : openaiProvider(o));

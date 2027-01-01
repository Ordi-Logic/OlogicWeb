import { useState } from 'react';
import type { AiConfigView } from '@ologic/shared';
import { useApi } from '../api';
import { local } from '../storage';

const KEY = 'ol-ai-config';

/** Les configurations utilisables et celle choisie, retenue dans ce navigateur. */
export function useAiConfig() {
  const configs = useApi<AiConfigView[]>('ai/configs');
  const [choice, setChoice] = useState(() => local.get(KEY) ?? '');
  const list = configs.data ?? [];
  const config = list.find((c) => c._id === choice) ?? list.find((c) => c.own) ?? list[0];
  const choose = (id: string) => {
    local.set(KEY, id);
    setChoice(id);
  };
  return { configs, list, config, choose, options: list.map((c) => ({ value: c._id, label: c.own ? c.name : `${c.name} (${c.ownerName})` })) };
}

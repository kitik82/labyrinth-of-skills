import { bindings, defineConfig, exports } from 'cf/config';
import * as entrypoint from './src/index.ts' with { type: 'cf-worker' };

export default defineConfig({
  accountId: '5c7dce8b0976911fb5e593773b7efa12',
  worker: {
    name: 'labyrinth-of-skills-api',
    compatibilityDate: '2026-12-29',
    entrypoint: './src/index.ts',
    observability: {
      enabled: true,
      logs: { enabled: true },
      traces: { enabled: true, headSamplingRate: 0.1 },
    },
    exports: {
      ChatRoomDO: exports.durableObject({ storage: 'sqlite' }),
    },
    env: {
      ALLOWED_ORIGINS: bindings.text('https://kitik82.github.io,http://localhost:5173,http://127.0.0.1:5173'),
      MAX_ALLOWED_FLOOR: bindings.text('2'),
      DB: bindings.d1({
        name: 'labyrinth-of-skills-db',
        id: 'aa7cd19c-490d-4883-b8de-b09eda14dfa3',
      }),
      CHAT_ROOM: bindings.durableObject({
        worker: 'labyrinth-of-skills-api',
        exportName: 'ChatRoomDO',
      }),
    },
  },
});

void entrypoint;

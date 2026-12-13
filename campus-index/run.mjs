import { setTimeout as sleep } from 'node:timers/promises';
import { collector } from './collector.mjs';

const worker = collector({ stateDir: '/state', publicDir: '/public' });
await worker.initialize();
console.log('Campus index ready. Create /state/PAUSED to suspend requests.');
for (;;) {
  await worker.tick();
  await sleep(15000);
}

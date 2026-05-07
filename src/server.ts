import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { webRoutes } from './adapters/web/routes.js';
import { ConvexPalaceClient } from './palace/convexClient.js';
import { MockPalaceClient } from './palace/mockClient.js';
import type { PalaceClient } from './palace/client.js';
import { ConversationLoop } from './orchestrator/conversationLoop.js';
import { buildGenerators } from './orchestrator/generators/anthropic.js';
import { IntentClassifier } from './orchestrator/intentClassifier.js';
import { NeopRouter } from './orchestrator/neopRouter.js';
import { SkillsRegistry } from './orchestrator/skillsRegistry.js';
import { ProactiveEngine } from './proactive/engine.js';
import { Heartbeat } from './proactive/heartbeat.js';
import { loadConfig } from './shared/config.js';
import { createLogger } from './shared/logging.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

async function main(): Promise<void> {
  const config = loadConfig();
  const logger = createLogger(config);

  let palace: PalaceClient;
  if (config.convexUrl && config.convexServiceToken) {
    palace = new ConvexPalaceClient({
      url: config.convexUrl,
      serviceToken: config.convexServiceToken,
    });
    logger.info({ url: config.convexUrl }, 'palace: ConvexPalaceClient');
  } else {
    palace = new MockPalaceClient();
    logger.warn('palace: MockPalaceClient (CONVEX_URL/SERVICE_TOKEN not set)');
  }

  const skillsDir = join(__dirname, 'skills', 'files');
  const skills = new SkillsRegistry(skillsDir);
  await skills.load();
  logger.info({ skills: skills.all().map((s) => s.name) }, 'skills loaded');

  const generators = buildGenerators(config);
  const classifier = new IntentClassifier(generators.haiku);
  const router = new NeopRouter();

  const proactiveEngine = new ProactiveEngine({
    palace,
    generators: { sonnet: generators.sonnet, haiku: generators.haiku },
    logger,
    tenantId: config.tenantId,
  });

  const loop = new ConversationLoop({
    palace,
    classifier,
    skills,
    router,
    generators,
    logger,
    config,
    proactive: proactiveEngine,
  });

  const heartbeat = new Heartbeat(proactiveEngine, 60_000, logger);
  if (process.env.HEARTBEAT_DISABLED !== '1') heartbeat.start();

  const app = new Hono();
  app.get('/health', async (c) => {
    const palaceHealth = await palace.health();
    return c.json({
      ok: true,
      palace: palaceHealth,
      skills: skills.all().length,
      heartbeat: heartbeat.isRunning(),
    });
  });
  app.route('/', webRoutes({ loop, logger }));

  serve({ fetch: app.fetch, port: config.port });
  logger.info(
    { port: config.port, env: config.nodeEnv, heartbeat: heartbeat.isRunning() },
    'neural-chat listening',
  );
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});

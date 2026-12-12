import 'reflect-metadata';
import { config } from 'dotenv';
import { resolve } from 'path';
config({ path: resolve(__dirname, '../../../.env') });

import { NestFactory } from '@nestjs/core';
import { Logger, PinoLogger } from 'nestjs-pino';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/exceptions.filter';
import { loadEnv } from './common/env';
import { initializeSentry } from './common/sentry';

async function bootstrap() {
  // A2: fail at boot, naming every bad or missing variable, rather than at the first request.
  const env = loadEnv();
  initializeSentry(env);
  // rawBody: needed to verify the WhatsApp webhook HMAC
  const app = await NestFactory.create(AppModule, { rawBody: true, bufferLogs: true });
  app.useLogger(app.get(Logger));
  app.use(helmet());
  app.enableCors({ origin: true, credentials: false }); // tighten to known origins in production
  app.useGlobalFilters(new AllExceptionsFilter(app.get(PinoLogger)));
  await app.listen(env.PORT);
  app.get(PinoLogger).info({ event: 'api.started', port: env.PORT });
}
bootstrap();

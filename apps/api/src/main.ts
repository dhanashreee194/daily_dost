import 'reflect-metadata';
import { config } from 'dotenv';
import { resolve } from 'path';
config({ path: resolve(__dirname, '../../../.env') });

import { NestFactory } from '@nestjs/core';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/exceptions.filter';
import { loadEnv } from './common/env';

async function bootstrap() {
  // A2: fail at boot, naming every bad or missing variable, rather than at the first request.
  const env = loadEnv();
  // rawBody: needed to verify the WhatsApp webhook HMAC
  const app = await NestFactory.create(AppModule, { rawBody: true });
  app.use(helmet());
  app.enableCors({ origin: true, credentials: false }); // tighten to known origins in production
  app.useGlobalFilters(new AllExceptionsFilter());
  await app.listen(env.PORT);
  console.log(`API on :${env.PORT} · docs on :${env.PORT}/docs`);
}
bootstrap();

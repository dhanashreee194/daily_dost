import 'reflect-metadata';
import { config } from 'dotenv';
import { resolve } from 'path';
config({ path: resolve(__dirname, '../../../.env') });

import { NestFactory } from '@nestjs/core';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/exceptions.filter';

async function bootstrap() {
  for (const k of ['DATABASE_URL', 'JWT_ACCESS_SECRET', 'ENCRYPTION_KEY']) {
    if (!process.env[k]) throw new Error(`Missing env ${k} (copy .env.example to .env)`);
  }
  // rawBody: needed to verify the WhatsApp webhook HMAC
  const app = await NestFactory.create(AppModule, { rawBody: true });
  app.use(helmet());
  app.enableCors({ origin: true, credentials: false }); // tighten to known origins in production
  app.useGlobalFilters(new AllExceptionsFilter());
  await app.listen(Number(process.env.PORT ?? 3000));
  console.log(`API on :${process.env.PORT ?? 3000}`);
}
bootstrap();

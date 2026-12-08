import { Global, Module } from '@nestjs/common';
import { TenantController } from './tenant.controller';
import { TenantSettingsService } from './tenant-settings.service';

/** Global: the sync path needs settings on every lead write. */
@Global()
@Module({ controllers: [TenantController], providers: [TenantSettingsService], exports: [TenantSettingsService] })
export class TenantModule {}

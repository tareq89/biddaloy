import {
  Body,
  Controller,
  Inject,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { JwtPayload, Permission } from '@biddaloy/shared';
import { ApiTenantAuth } from '../../common/decorators/api-tenant-auth.decorator';
import { STRICT_RATE_LIMIT } from '../../rate-limit';
import { CurrentTenant } from '../auth/decorators/current-tenant.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';
import { ContextGuard, RolesGuard } from '../auth/guards/context.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { CommitSubjectImportDto } from './dto/subject-import.dto';
import { SubjectImportService } from './subject-import.service';

const MAX_FILE_SIZE = 5 * 1024 * 1024;

/** Bulk subject upload. Same permission as adding one subject by hand. */
@ApiTags('subjects')
@ApiTenantAuth()
@Controller('subjects/import')
@UseGuards(AuthGuard('jwt'), ContextGuard, RolesGuard, PermissionsGuard)
export class SubjectImportController {
  constructor(@Inject(SubjectImportService) private readonly service: SubjectImportService) {}

  @Post('validate')
  @RequirePermissions(Permission.CLASS_MANAGE)
  @Throttle({ default: STRICT_RATE_LIMIT })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_FILE_SIZE } }))
  @ApiOperation({
    summary: 'Check a CSV/XLSX of subjects (max 5MB, 500 rows) and stage it. Writes nothing.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } },
  })
  validate(
    @UploadedFile() file: Express.Multer.File,
    @CurrentTenant() tenant: { id: string; role: string },
    @CurrentUser() user: JwtPayload,
  ) {
    return this.service.validate(file, tenant.id, user.sub);
  }

  @Post('commit')
  @RequirePermissions(Permission.CLASS_MANAGE)
  @Throttle({ default: STRICT_RATE_LIMIT })
  @ApiOperation({ summary: 'Create the subjects of a staged upload, all or nothing.' })
  commit(
    @Body() dto: CommitSubjectImportDto,
    @CurrentTenant() tenant: { id: string; role: string },
    @CurrentUser() user: JwtPayload,
  ) {
    return this.service.commit(dto.staging_id, tenant.id, user.sub);
  }
}

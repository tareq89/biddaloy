import {
  Body,
  Controller,
  Inject,
  Post,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Throttle } from '@nestjs/throttler';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { ContextGuard, RolesGuard } from '../auth/guards/context.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { STRICT_RATE_LIMIT } from '../../rate-limit';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';
import { CurrentTenant } from '../auth/decorators/current-tenant.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ApiTenantAuth } from '../../common/decorators/api-tenant-auth.decorator';
import { requestContext } from '../../common/request-context.util';
import { SyllabusBulkUploadService } from './syllabus-bulk-upload.service';
import { CommitSyllabusBulkUploadDto } from './dto/syllabus-bulk-upload.dto';
import { JwtPayload, Permission, ModuleKey } from '@biddaloy/shared';
import { RequiresModule } from '../auth/decorators/require-module.decorator';

const BULK_UPLOAD_MAX_FILE_SIZE = 5 * 1024 * 1024;

/** [103.8] CSV/Excel bulk syllabus topic import, validate then commit. */
@ApiTags('syllabus-topics')
@ApiTenantAuth()
@Controller('syllabus-topics/bulk')
@RequiresModule(ModuleKey.syllabus)
@UseGuards(AuthGuard('jwt'), ContextGuard, RolesGuard, PermissionsGuard)
export class SyllabusBulkUploadController {
  constructor(
    @Inject(SyllabusBulkUploadService)
    private readonly bulkUploadService: SyllabusBulkUploadService,
  ) {}

  @Post('validate')
  @RequirePermissions(Permission.SYLLABUS_MANAGE)
  @Throttle({ default: STRICT_RATE_LIMIT })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: BULK_UPLOAD_MAX_FILE_SIZE } }))
  @ApiOperation({
    summary:
      'Validate a CSV/XLSX spreadsheet of syllabus topics (max 5MB) and stage the accepted rows. Writes nothing.',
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
    return this.bulkUploadService.validate(file, tenant.id, user.sub, tenant.role);
  }

  @Post('commit')
  @RequirePermissions(Permission.SYLLABUS_MANAGE)
  @Throttle({ default: STRICT_RATE_LIMIT })
  @ApiOperation({ summary: 'Create the topics of a previously validated, staged upload.' })
  commit(
    @Body() dto: CommitSyllabusBulkUploadDto,
    @CurrentTenant() tenant: { id: string; role: string },
    @CurrentUser() user: JwtPayload,
    @Req() request: Request,
  ) {
    return this.bulkUploadService.commit(
      dto.staging_id,
      tenant.id,
      user.sub,
      tenant.role,
      requestContext(request),
    );
  }
}

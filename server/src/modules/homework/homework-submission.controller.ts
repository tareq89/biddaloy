import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Res,
  StreamableFile,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
  ParseUUIDPipe,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { FilesInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { ApiBody, ApiConsumes, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, UserRole, ModuleKey } from '@biddaloy/shared';
import { ContextGuard, RolesGuard } from '../auth/guards/context.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';
import { CurrentTenant } from '../auth/decorators/current-tenant.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ApiTenantAuth } from '../../common/decorators/api-tenant-auth.decorator';
import {
  HOMEWORK_SUBMISSION_MAX_FILES,
  HOMEWORK_SUBMISSION_MAX_FILE_SIZE,
  HomeworkSubmissionService,
} from './homework-submission.service';
import {
  CreateHomeworkSubmissionDto,
  GradeSubmissionsDto,
  HomeworkSubmissionResponseDto,
  HomeworkSubmissionRosterRowDto,
  UpdateHomeworkSubmissionDto,
} from './dto/homework-submission.dto';
import { buildContentDisposition } from '../staff-hr/staff-document.controller';
import { RequiresModule } from '../auth/decorators/require-module.decorator';

/**
 * `@Roles(...)` is the coarse gate. Object-level scoping is
 * `FamilyAccessService` (D26, upload — a STUDENT/PARENT only for their own
 * child) or `HomeworkAccessService` (PATCH/GET, teacher section/subject
 * scoping) — both inside `HomeworkSubmissionService`.
 */
@ApiTags('homework')
@ApiTenantAuth()
@Controller()
@RequiresModule(ModuleKey.homework)
@UseGuards(AuthGuard('jwt'), ContextGuard, RolesGuard, PermissionsGuard)
export class HomeworkSubmissionController {
  constructor(private readonly submissionService: HomeworkSubmissionService) {}

  @Post('homework-assignments/:id/submissions')
  @Roles(UserRole.STUDENT, UserRole.PARENT)
  @RequirePermissions(Permission.HOMEWORK_READ)
  @UseInterceptors(
    FilesInterceptor('files', HOMEWORK_SUBMISSION_MAX_FILES, {
      limits: { fileSize: HOMEWORK_SUBMISSION_MAX_FILE_SIZE },
      // Multer's latin1 default garbles Bangla filenames; not in Nest's option type.
      ...({ defParamCharset: 'utf8' } as object),
    }),
  )
  @ApiOperation({
    summary:
      'Upload (or resubmit) a homework submission — up to 10 files, 5MB each, PDF/JPG/PNG/WebP (D27). Blocked once due_date has passed; 409 once a teacher has checked it.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        student_id: { type: 'string', format: 'uuid' },
        files: { type: 'array', items: { type: 'string', format: 'binary' } },
      },
    },
  })
  @ApiOkResponse({ type: HomeworkSubmissionResponseDto })
  async upload(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateHomeworkSubmissionDto,
    @UploadedFiles() files: Express.Multer.File[],
    @CurrentTenant() tenant: { id: string; role: string },
    @CurrentUser() user: { sub: string },
  ) {
    if (!files?.length) {
      throw new BadRequestException('At least one file is required');
    }
    return this.submissionService.upload(id, dto.student_id, files, {
      role: tenant.role,
      userId: user.sub,
      tenantId: tenant.id,
    });
  }

  @Get('homework-submissions/:id/files/:index')
  @RequirePermissions(Permission.HOMEWORK_READ)
  @ApiOperation({ summary: 'Stream one submitted file, by its position (0-based) on the row.' })
  async file(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('index', ParseIntPipe) index: number,
    @CurrentTenant() tenant: { id: string; role: string },
    @CurrentUser() user: { sub: string },
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const file = await this.submissionService.getFile(id, index, {
      role: tenant.role,
      userId: user.sub,
      tenantId: tenant.id,
    });
    // Replaceable until checked, so never cache; nosniff + sandbox for uploaded content.
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    );
    res.setHeader('Content-Type', file.mimetype);
    res.setHeader(
      'Content-Disposition',
      buildContentDisposition(file.filename).replace(/^attachment/, 'inline'),
    );
    return new StreamableFile(file.body);
  }

  @Patch('homework-submissions/:id')
  @RequirePermissions(Permission.HOMEWORK_GRADE)
  @ApiOperation({ summary: 'Teacher grade/tick/override of a submission (D9).' })
  @ApiOkResponse({ type: HomeworkSubmissionResponseDto })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateHomeworkSubmissionDto,
    @CurrentTenant() tenant: { id: string; role: string },
    @CurrentUser() user: { sub: string },
  ) {
    return this.submissionService.update(id, dto, {
      role: tenant.role,
      userId: user.sub,
      tenantId: tenant.id,
    });
  }

  @Patch('homework-assignments/:id/submissions')
  @RequirePermissions(Permission.HOMEWORK_GRADE)
  @ApiOperation({
    summary:
      'Tick, done/partial or marks for many students of one assignment, in one transaction (#2899).',
  })
  @ApiOkResponse({ type: HomeworkSubmissionRosterRowDto, isArray: true })
  async grade(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: GradeSubmissionsDto,
    @CurrentTenant() tenant: { id: string; role: string },
    @CurrentUser() user: { sub: string },
  ) {
    return this.submissionService.grade(id, dto, {
      role: tenant.role,
      userId: user.sub,
      tenantId: tenant.id,
    });
  }

  @Get('homework-assignments/:id/submissions')
  @Roles(UserRole.ADMIN, UserRole.TEACHER)
  @RequirePermissions(Permission.HOMEWORK_READ)
  @ApiOperation({
    summary:
      'One row per student on this assignment, with their submission (teacher check-work view, #2899).',
  })
  @ApiOkResponse({ type: HomeworkSubmissionRosterRowDto, isArray: true })
  async findAll(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentTenant() tenant: { id: string; role: string },
    @CurrentUser() user: { sub: string },
  ) {
    return this.submissionService.findAllForAssignment(id, {
      role: tenant.role,
      userId: user.sub,
      tenantId: tenant.id,
    });
  }
}

import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { requestContext } from '../../common/request-context.util';
import { Permission, UserRole, ModuleKey } from '@biddaloy/shared';
import { ContextGuard, RolesGuard } from '../auth/guards/context.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';
import { CurrentTenant } from '../auth/decorators/current-tenant.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ApiTenantAuth } from '../../common/decorators/api-tenant-auth.decorator';
import { HomeworkService } from './homework.service';
import { HomeworkAnalyticsService } from './homework-analytics.service';
import { HomeworkAccessService } from './homework-access.service';
import { SchoolsService } from '../schools/schools.service';
import { FamilyAccessService } from '../students/family-access.service';
import {
  AssignHomeworkDto,
  CreateHomeworkDto,
  FamilyHomeworkListDto,
  HomeworkAssignmentListItemDto,
  HomeworkAssignmentResponseDto,
  HomeworkResponseDto,
  QueryHomeworkDto,
  UpdateHomeworkAssignmentDto,
  UpdateHomeworkDto,
  HomeworkDetailResponseDto,
} from './dto/homework.dto';
import { HomeworkOverridesService } from './homework-overrides.service';
import {
  HomeworkOverridesDto,
  HomeworkSectionSettingsResponseDto,
} from './dto/homework-overrides.dto';
import { RequiresModule } from '../auth/decorators/require-module.decorator';

/**
 * `@Roles(...)` is the coarse gate; `HomeworkAccessService` (injected inside
 * `HomeworkService`) is the real, object-level gate on every mutating route.
 */
@ApiTags('homework')
@ApiTenantAuth()
@Controller()
@RequiresModule(ModuleKey.homework)
@UseGuards(AuthGuard('jwt'), ContextGuard, RolesGuard, PermissionsGuard)
export class HomeworkController {
  constructor(
    private readonly homeworkService: HomeworkService,
    private readonly homeworkAnalyticsService: HomeworkAnalyticsService,
    private readonly homeworkAccessService: HomeworkAccessService,
    private readonly schoolsService: SchoolsService,
    private readonly familyAccessService: FamilyAccessService,
    private readonly homeworkOverridesService: HomeworkOverridesService,
  ) {}

  private async resolveTimezone(tenantId: string): Promise<string> {
    const settings = await this.schoolsService.getResolvedSettings(tenantId);
    return settings.region?.timezone ?? 'UTC';
  }

  // [8.10.7.4.14] Family-only: a PARENT/STUDENT reads one linked child's upcoming homework.
  // `assertLinked` runs first (unlinked child -> 401, same as `GET /attendance/students/:id/summary`).
  @Get('students/:studentId/homework')
  @Roles(UserRole.PARENT, UserRole.STUDENT)
  @RequirePermissions(Permission.HOMEWORK_READ)
  @ApiOperation({ summary: "One linked child's active homework due today or later." })
  @ApiOkResponse({ type: FamilyHomeworkListDto })
  async findForStudent(
    @Param('studentId', ParseUUIDPipe) studentId: string,
    @CurrentTenant() tenant: { id: string; role: string },
    @CurrentUser() user: { sub: string },
  ) {
    await this.familyAccessService.assertLinked(tenant.role, user.sub, studentId, tenant.id);
    return this.homeworkService.findForStudent(
      tenant.id,
      studentId,
      await this.schoolsService.todayFor(tenant.id),
    );
  }

  @Get('homework/sections/:sectionId/overrides')
  @RequirePermissions(Permission.HOMEWORK_ASSIGN)
  @ApiOperation({ summary: "One section's homework overrides and effective values." })
  @ApiOkResponse({ type: HomeworkSectionSettingsResponseDto })
  async getSectionOverrides(
    @Param('sectionId', ParseUUIDPipe) sectionId: string,
    @CurrentTenant() tenant: { id: string; role: string },
    @CurrentUser() user: { sub: string },
  ) {
    return this.homeworkOverridesService.get(sectionId, {
      role: tenant.role,
      userId: user.sub,
      tenantId: tenant.id,
    });
  }

  @Put('homework/sections/:sectionId/overrides')
  @RequirePermissions(Permission.HOMEWORK_ASSIGN)
  @ApiOperation({ summary: "Replace one section's homework overrides (class teacher or admin)." })
  @ApiOkResponse({ type: HomeworkSectionSettingsResponseDto })
  async setSectionOverrides(
    @Param('sectionId', ParseUUIDPipe) sectionId: string,
    @Body() dto: HomeworkOverridesDto,
    @CurrentTenant() tenant: { id: string; role: string },
    @CurrentUser() user: { sub: string },
    @Req() request: Request,
  ) {
    return this.homeworkOverridesService.set(
      sectionId,
      dto,
      { role: tenant.role, userId: user.sub, tenantId: tenant.id },
      requestContext(request),
    );
  }

  @Post('homework')
  @RequirePermissions(Permission.HOMEWORK_ASSIGN)
  @ApiOperation({ summary: 'Create a Homework for a subject/class.' })
  @ApiOkResponse({ type: HomeworkResponseDto })
  async create(
    @Body() dto: CreateHomeworkDto,
    @CurrentTenant() tenant: { id: string; role: string },
    @CurrentUser() user: { sub: string },
  ) {
    return this.homeworkService.create(dto, {
      role: tenant.role,
      userId: user.sub,
      tenantId: tenant.id,
    });
  }

  @Get('homework')
  @Roles(UserRole.ADMIN, UserRole.TEACHER)
  @RequirePermissions(Permission.HOMEWORK_READ)
  @ApiOperation({ summary: 'List homework, filtered by class/section/subject/status.' })
  @ApiOkResponse({ type: HomeworkResponseDto, isArray: true })
  async findAll(
    @Query() query: QueryHomeworkDto,
    @CurrentTenant() tenant: { id: string; role: string },
    @CurrentUser() user: { sub: string },
  ) {
    return this.homeworkService.findAll(query, {
      role: tenant.role,
      userId: user.sub,
      tenantId: tenant.id,
    });
  }

  // [22.3.6] D25 — the controller stays thin, all rollup math lives in
  // `HomeworkAnalyticsService`. Read-only, same `HOMEWORK_READ` permission
  // as `findAll`/`findOne`. Registered BEFORE `homework/:id` below: Nest
  // matches routes in declaration order, and `:id` would otherwise swallow
  // `homework/analytics/...` by matching "analytics" as the id param.

  @Get('homework/analytics/student/:studentId')
  @Roles(UserRole.ADMIN, UserRole.TEACHER)
  @RequirePermissions(Permission.HOMEWORK_READ)
  @ApiOperation({ summary: 'Completion/defaulter rollup for one student (D13).' })
  async studentRollup(
    @Param('studentId', ParseUUIDPipe) studentId: string,
    @CurrentTenant() tenant: { id: string; role: string },
    @CurrentUser() user: { sub: string },
  ) {
    await this.homeworkAccessService.assertCanViewStudent(
      tenant.role,
      user.sub,
      studentId,
      tenant.id,
    );
    return this.homeworkAnalyticsService.getStudentRollup(
      studentId,
      tenant.id,
      await this.resolveTimezone(tenant.id),
    );
  }

  @Get('homework/analytics/section/:sectionId')
  @Roles(UserRole.ADMIN, UserRole.TEACHER)
  @RequirePermissions(Permission.HOMEWORK_READ)
  @ApiOperation({ summary: 'Completion/defaulter rollup for one section (D13).' })
  async sectionRollup(
    @Param('sectionId', ParseUUIDPipe) sectionId: string,
    @CurrentTenant() tenant: { id: string; role: string },
    @CurrentUser() user: { sub: string },
  ) {
    await this.homeworkAccessService.assertCanViewSection(
      tenant.role,
      user.sub,
      sectionId,
      tenant.id,
    );
    return this.homeworkAnalyticsService.getSectionRollup(
      sectionId,
      tenant.id,
      await this.resolveTimezone(tenant.id),
    );
  }

  @Get('homework/analytics/class/:classId')
  @Roles(UserRole.ADMIN, UserRole.TEACHER)
  @RequirePermissions(Permission.HOMEWORK_READ)
  @ApiOperation({
    summary: 'Completion/defaulter + syllabus-completion rollup for one class (D13/D29).',
  })
  async classRollup(
    @Param('classId', ParseUUIDPipe) classId: string,
    @CurrentTenant() tenant: { id: string; role: string },
    @CurrentUser() user: { sub: string },
  ) {
    await this.homeworkAccessService.assertCanViewClass(tenant.role, user.sub, classId, tenant.id);
    return this.homeworkAnalyticsService.getClassRollup(
      classId,
      tenant.id,
      await this.resolveTimezone(tenant.id),
    );
  }

  @Get('homework/:id')
  @Roles(UserRole.ADMIN, UserRole.TEACHER)
  @RequirePermissions(Permission.HOMEWORK_READ)
  @ApiOperation({ summary: 'One Homework by id.' })
  @ApiOkResponse({ type: HomeworkDetailResponseDto })
  async findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentTenant() tenant: { id: string; role: string },
    @CurrentUser() user: { sub: string },
  ) {
    return this.homeworkService.findDetail(id, {
      role: tenant.role,
      userId: user.sub,
      tenantId: tenant.id,
    });
  }

  @Patch('homework/:id')
  @RequirePermissions(Permission.HOMEWORK_ASSIGN)
  @ApiOperation({
    summary: "Edit title, description or grading mode. Changes every section's copy.",
  })
  @ApiOkResponse({ type: HomeworkResponseDto })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateHomeworkDto,
    @CurrentTenant() tenant: { id: string; role: string },
    @CurrentUser() user: { sub: string },
    @Req() request: Request,
  ) {
    return this.homeworkService.update(
      id,
      dto,
      { role: tenant.role, userId: user.sub, tenantId: tenant.id },
      requestContext(request),
    );
  }

  @Delete('homework/:id')
  @RequirePermissions(Permission.HOMEWORK_ASSIGN)
  @ApiOperation({ summary: 'Soft-delete a homework for every section.' })
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentTenant() tenant: { id: string; role: string },
    @CurrentUser() user: { sub: string },
    @Req() request: Request,
  ): Promise<{ deleted: true }> {
    await this.homeworkService.remove(
      id,
      { role: tenant.role, userId: user.sub, tenantId: tenant.id },
      requestContext(request),
    );
    return { deleted: true };
  }

  @Get('homework/:id/assignments')
  @Roles(UserRole.ADMIN, UserRole.TEACHER)
  @RequirePermissions(Permission.HOMEWORK_READ)
  @ApiOperation({ summary: "One homework's assignment rows (teacher: own sections only)." })
  @ApiOkResponse({ type: HomeworkAssignmentListItemDto, isArray: true })
  async findAssignments(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentTenant() tenant: { id: string; role: string },
    @CurrentUser() user: { sub: string },
  ) {
    return this.homeworkService.findAssignments(id, {
      role: tenant.role,
      userId: user.sub,
      tenantId: tenant.id,
    });
  }

  @Post('homework/:id/assign')
  @RequirePermissions(Permission.HOMEWORK_ASSIGN)
  @ApiOperation({ summary: 'Assign a Homework to a section or a single student (D24).' })
  @ApiOkResponse({ type: HomeworkAssignmentResponseDto })
  async assign(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AssignHomeworkDto,
    @CurrentTenant() tenant: { id: string; role: string },
    @CurrentUser() user: { sub: string },
  ) {
    return this.homeworkService.assign(id, dto, {
      role: tenant.role,
      userId: user.sub,
      tenantId: tenant.id,
    });
  }

  @Post('homework-assignments/:id/reassign')
  @RequirePermissions(Permission.HOMEWORK_ASSIGN)
  @ApiOperation({
    summary:
      'Reassign — creates a new HomeworkAssignment row (D20); the old row is marked SUPERSEDED.',
  })
  @ApiOkResponse({ type: HomeworkAssignmentResponseDto })
  async reassign(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AssignHomeworkDto,
    @CurrentTenant() tenant: { id: string; role: string },
    @CurrentUser() user: { sub: string },
  ) {
    return this.homeworkService.reassign(id, dto, {
      role: tenant.role,
      userId: user.sub,
      tenantId: tenant.id,
    });
  }

  @Patch('homework-assignments/:id')
  @RequirePermissions(Permission.HOMEWORK_ASSIGN)
  @ApiOperation({
    summary:
      'Deactivate or reactivate an assignment, or move its due date in place (Q10 D22, #2900).',
  })
  @ApiOkResponse({ type: HomeworkAssignmentResponseDto })
  async updateAssignment(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateHomeworkAssignmentDto,
    @CurrentTenant() tenant: { id: string; role: string },
    @CurrentUser() user: { sub: string },
    @Req() request: Request,
  ) {
    return this.homeworkService.updateAssignment(
      id,
      dto,
      { role: tenant.role, userId: user.sub, tenantId: tenant.id },
      requestContext(request),
    );
  }
}

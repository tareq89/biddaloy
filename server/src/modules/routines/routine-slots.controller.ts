import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  ParseUUIDPipe,
  Inject,
  Req,
} from '@nestjs/common';
import { Request } from 'express';
import { AuthGuard } from '@nestjs/passport';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ContextGuard, RolesGuard } from '../auth/guards/context.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';
import { CurrentTenant } from '../auth/decorators/current-tenant.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ApiTenantAuth } from '../../common/decorators/api-tenant-auth.decorator';
import { requestContext } from '../../common/request-context.util';
import { RoutineService } from './routine.service';
import { RoutineSlotsService } from './routine-slots.service';
import { GreedyFillService } from './greedy-fill.service';
import { RoutineStateService } from './routine-state.service';
import { CopyRoutineService } from './copy-routine.service';
import { WorkloadService } from './workload.service';
import {
  CreateRoutineDto,
  UpsertRoutineSlotDto,
  GreedyFillQueryDto,
} from './dto/routine-slots.dto';
import { CopyRoutineDto } from './dto/workflow.dto';
import { FamilyAccessService } from '../students/family-access.service';
import { JwtPayload, Permission, isGuardianRole, ModuleKey } from '@biddaloy/shared';
import { RequiresModule } from '../auth/decorators/require-module.decorator';

/** [21.4.1] Routine document + its slots, plus the greedy-fill proposer. */
@ApiTags('routines')
@ApiTenantAuth()
@Controller('routines')
@RequiresModule(ModuleKey.routines)
@UseGuards(AuthGuard('jwt'), ContextGuard, RolesGuard, PermissionsGuard)
export class RoutineSlotsController {
  constructor(
    @Inject(RoutineService) private readonly routineService: RoutineService,
    @Inject(RoutineSlotsService) private readonly slotsService: RoutineSlotsService,
    @Inject(GreedyFillService) private readonly greedyFillService: GreedyFillService,
    @Inject(RoutineStateService) private readonly stateService: RoutineStateService,
    @Inject(CopyRoutineService) private readonly copyRoutineService: CopyRoutineService,
    @Inject(WorkloadService) private readonly workloadService: WorkloadService,
    @Inject(FamilyAccessService) private readonly familyAccess: FamilyAccessService,
  ) {}

  @Post()
  @RequirePermissions(Permission.ROUTINE_MANAGE)
  @ApiOperation({ summary: 'Create a draft routine for an academic year.' })
  create(@Body() dto: CreateRoutineDto, @CurrentTenant() tenant: { id: string; role: string }) {
    return this.routineService.create(dto, tenant.id);
  }

  @Get()
  @RequirePermissions(Permission.ROUTINE_READ)
  @ApiOperation({ summary: 'List routines.' })
  findAll(@CurrentTenant() tenant: { id: string; role: string }) {
    return this.routineService.findAll(tenant.id);
  }

  @Get(':id')
  @RequirePermissions(Permission.ROUTINE_READ)
  @ApiOperation({ summary: 'Get a routine by ID.' })
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentTenant() tenant: { id: string; role: string },
  ) {
    return this.routineService.findOne(id, tenant.id);
  }

  @Get(':id/slots')
  @RequirePermissions(Permission.ROUTINE_READ)
  @ApiOperation({
    summary:
      "List a routine's slots. A PARENT or STUDENT sees only the sections of students they are linked to.",
  })
  async findSlots(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentTenant() tenant: { id: string; role: string },
    @CurrentUser() user: JwtPayload,
  ) {
    const familyStudentIds = isGuardianRole(tenant.role)
      ? await this.familyAccess.getLinkedStudentIds(tenant.role, user.sub, tenant.id)
      : undefined;
    return this.slotsService.findForRoutine(id, tenant.id, {
      role: tenant.role,
      userId: user.sub,
      familyStudentIds,
    });
  }

  @Post(':id/slots')
  @RequirePermissions(Permission.ROUTINE_MANAGE)
  @ApiOperation({ summary: 'Create a routine slot (hard constraints enforced server-side).' })
  createSlot(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpsertRoutineSlotDto,
    @CurrentTenant() tenant: { id: string; role: string },
    @CurrentUser() user: JwtPayload,
  ) {
    return this.slotsService.create(id, dto, tenant.id, user.sub);
  }

  @Patch('slots/:slotId')
  @RequirePermissions(Permission.ROUTINE_MANAGE)
  @ApiOperation({
    summary: 'Effective-date an edit to a slot (D4: closes the old row, opens a new one).',
  })
  updateSlot(
    @Param('slotId', ParseUUIDPipe) slotId: string,
    @Body() dto: UpsertRoutineSlotDto,
    @CurrentTenant() tenant: { id: string; role: string },
    @CurrentUser() user: JwtPayload,
  ) {
    return this.slotsService.update(slotId, dto, tenant.id, user.sub);
  }

  @Delete('slots/:slotId')
  @RequirePermissions(Permission.ROUTINE_MANAGE)
  @ApiOperation({ summary: 'Delete a routine slot.' })
  removeSlot(
    @Param('slotId', ParseUUIDPipe) slotId: string,
    @CurrentTenant() tenant: { id: string; role: string },
    @CurrentUser() user: JwtPayload,
  ) {
    return this.slotsService.remove(slotId, tenant.id, user.sub);
  }

  @Get(':id/greedy-fill')
  @RequirePermissions(Permission.ROUTINE_MANAGE)
  @ApiOperation({ summary: 'Propose slots for empty grid cells — does not write anything.' })
  greedyFill(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: GreedyFillQueryDto,
    @CurrentTenant() tenant: { id: string; role: string },
    @CurrentUser() user: JwtPayload,
  ) {
    return this.greedyFillService.fill(id, query, tenant.id, user.sub);
  }

  @Post(':id/submit-for-review')
  @RequirePermissions(Permission.ROUTINE_MANAGE)
  @ApiOperation({ summary: 'D11: DRAFT -> REVIEW.' })
  submitForReview(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentTenant() tenant: { id: string; role: string },
    @CurrentUser() user: JwtPayload,
    @Req() request: Request,
  ) {
    return this.stateService.submitForReview(id, tenant.id, user.sub, requestContext(request));
  }

  @Post(':id/withdraw')
  @RequirePermissions(Permission.ROUTINE_MANAGE)
  @ApiOperation({ summary: 'D11: REVIEW -> DRAFT.' })
  withdraw(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentTenant() tenant: { id: string; role: string },
    @CurrentUser() user: JwtPayload,
    @Req() request: Request,
  ) {
    return this.stateService.withdraw(id, tenant.id, user.sub, requestContext(request));
  }

  @Post(':id/publish')
  @RequirePermissions(Permission.ROUTINE_MANAGE)
  @ApiOperation({ summary: 'D11: REVIEW -> PUBLISHED. There is no transition back out.' })
  publish(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentTenant() tenant: { id: string; role: string },
    @CurrentUser() user: JwtPayload,
    @Req() request: Request,
  ) {
    return this.stateService.publish(id, tenant.id, user.sub, requestContext(request));
  }

  @Post(':id/copy-year')
  @RequirePermissions(Permission.ROUTINE_MANAGE)
  @ApiOperation({
    summary:
      'D19: copy every slot into a new DRAFT routine for another academic year. Reports anything it could not remap.',
  })
  copyYear(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CopyRoutineDto,
    @CurrentTenant() tenant: { id: string; role: string },
  ) {
    return this.copyRoutineService.copyToYear(id, dto, tenant.id);
  }

  @Get(':id/workload')
  @RequirePermissions(Permission.ROUTINE_MANAGE)
  @ApiOperation({ summary: 'D19: read-only per-teacher periods-per-week/day for this routine.' })
  workload(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentTenant() tenant: { id: string; role: string },
  ) {
    return this.workloadService.forRoutine(id, tenant.id);
  }
}

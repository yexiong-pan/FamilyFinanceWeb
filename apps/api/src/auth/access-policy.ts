import { ForbiddenException, SetMetadata } from "@nestjs/common";
import type { PrismaService } from "../prisma.service";
import type { AuthenticatedUser } from "./auth.types";

export const OWNER_ONLY = Symbol("ownerOnly");
export const OwnerOnly = () => SetMetadata(OWNER_ONLY, true);

export const mcpScopes = ["finance", "calendar", "health", "record"] as const;

export function authorizeClient(scopes: string[], controller: string, action: string, method: string) {
  const read = method === "GET";
  const allowed =
    read &&
    ((controller === "FinanceController" && action === "listFamilyMembers") ||
      (["FinanceController", "MortgageController", "FinancialPlanningController"].includes(controller) &&
        scopes.includes("finance")) ||
      (controller === "CalendarController" && scopes.includes("calendar")) ||
      (controller === "HealthController" && scopes.includes("health") && action === "getHealthData"));
  if (
    allowed ||
    (method === "POST" &&
      controller === "FinanceController" &&
      action === "createTransaction" &&
      scopes.includes("record"))
  )
    return;
  throw new ForbiddenException("此集成凭证没有该操作的授权");
}

export async function authorizeHealth(
  db: PrismaService,
  user: AuthenticatedUser,
  action: string,
  params: Record<string, string>,
  query: Record<string, unknown>
) {
  const { id } = params;
  let memberId: unknown = params.memberId ?? query.memberId;
  if (id) {
    const where = { id, familyId: user.familyId };
    const select = { memberId: true };
    const row = action.endsWith("BodyMeasurement")
      ? await db.bodyMeasurement.findFirst({ where, select })
      : action.endsWith("ExerciseLog")
        ? await db.exerciseLog.findFirst({ where, select })
        : action.endsWith("BloodGlucose")
          ? await db.bloodGlucoseRecord.findFirst({ where, select })
          : action.endsWith("Hba1c")
            ? await db.hba1cRecord.findFirst({ where, select })
            : action.endsWith("HealthFollowup")
              ? await db.healthFollowup.findFirst({ where, select })
              : action.includes("Medication")
                ? await db.medicationPlan.findFirst({ where, select })
                : null;
    memberId = row?.memberId;
  }
  if (
    typeof memberId !== "string" ||
    (user.role !== "OWNER" && memberId !== user.memberId) ||
    !(await db.familyMember.count({ where: { id: memberId, familyId: user.familyId, archivedAt: null } }))
  ) {
    throw new ForbiddenException("无权访问该成员的健康记录");
  }
}

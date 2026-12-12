import { CallHandler, ExecutionContext, Inject, Injectable, NestInterceptor } from "@nestjs/common";
import { catchError, concatMap } from "rxjs";
import { PrismaService } from "../prisma.service";
import type { AuthenticatedUser } from "./auth.types";

// Only operation metadata is retained. Never include request bodies, responses or exceptions.
export async function recordOperation(
  db: PrismaService,
  user: AuthenticatedUser,
  context: ExecutionContext,
  result: "success" | "failed" | "denied",
  createdId?: string
) {
  const { params, query } = context
    .switchToHttp()
    .getRequest<{ params: Record<string, string>; query: Record<string, unknown> }>();
  const action = context.getHandler().name;
  const entityType = context.getClass().name;
  const target = params.id ?? params.memberId ?? createdId ?? query.memberId;
  const entityId = typeof target === "string" && /^[a-z0-9_-]{1,80}$/i.test(target) ? target : user.memberId;
  await db.auditLog
    .create({
      data: {
        familyId: user.familyId,
        actorName: user.displayName,
        action,
        entityType,
        entityId,
        detail: { actorId: user.userId, client: user.scopes ? "mcp" : "web", result }
      }
    })
    .catch(() => console.error("审计记录写入失败", entityType, action));
}

@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(@Inject(PrismaService) private readonly db: PrismaService) {}

  intercept(context: ExecutionContext, next: CallHandler) {
    const req = context
      .switchToHttp()
      .getRequest<{ user?: AuthenticatedUser; method: string; params: Record<string, string> }>();
    const user = req.user;
    const action = context.getHandler().name;
    const entityType = context.getClass().name;
    if (!user || entityType === "AuthController" || (req.method === "GET" && action !== "exportCsv"))
      return next.handle();
    return next.handle().pipe(
      catchError(async (error: unknown) => {
        await recordOperation(this.db, user, context, "failed");
        throw error;
      }),
      concatMap(async (result: unknown) => {
        const id = result && typeof result === "object" && "id" in result ? String(result.id) : undefined;
        await recordOperation(this.db, user, context, "success", id);
        return result;
      })
    );
  }
}

import { authorizeClient, authorizeHealth, OWNER_ONLY } from "./access-policy";
import { recordOperation } from "./audit.interceptor";
import { PrismaService } from "../prisma.service";
import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
  ForbiddenException
} from "@nestjs/common";
import { AuthService } from "./auth.service";
import { IS_PUBLIC_KEY } from "./public.decorator";

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(AuthService) private readonly authService: AuthService,
    @Inject(PrismaService) private readonly db: PrismaService
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (
      Reflect.getMetadata(IS_PUBLIC_KEY, context.getHandler()) ||
      Reflect.getMetadata(IS_PUBLIC_KEY, context.getClass())
    )
      return true;
    const request = context.switchToHttp().getRequest<{
      headers: Record<string, string | undefined>;
      user?: unknown;
      method: string;
      params: Record<string, string>;
      query: Record<string, unknown>;
    }>();
    const credential = /^Bearer (\S+)$/.exec(request.headers.authorization ?? "")?.[1];
    const token = credential ?? readCookie(request.headers.cookie, "family_finance_session");
    if (!token) throw new UnauthorizedException("请先登录");
    const user = await this.authService.currentUser(token);
    if (Boolean(credential) !== Boolean(user.scopes)) throw new UnauthorizedException();
    const handler = context.getHandler();
    const controller = context.getClass().name;
    try {
      if (Reflect.getMetadata(OWNER_ONLY, handler) && (user.role !== "OWNER" || user.scopes)) {
        throw new ForbiddenException("需要家庭管理员权限");
      }
      if (user.scopes) authorizeClient(user.scopes, controller, handler.name, request.method);
      if (controller === "HealthController")
        await authorizeHealth(this.db, user, handler.name, request.params, request.query);
    } catch (error) {
      if (error instanceof ForbiddenException) await recordOperation(this.db, user, context, "denied");
      throw error;
    }
    request.user = user;
    return true;
  }
}

export function readCookie(header: string | undefined, name: string): string | undefined {
  return header
    ?.split(";")
    .map((item) => item.trim())
    .find((item) => item.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}

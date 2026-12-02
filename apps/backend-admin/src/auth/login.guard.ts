import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';

class ProConnectLoginFailure extends UnauthorizedException {
  constructor(readonly publicReason: 'unauthorized' | 'proconnect') {
    super();
  }
}

@Catch(ProConnectLoginFailure)
export class LoginFailureFilter implements ExceptionFilter {
  constructor(private readonly configService: ConfigService) {}

  catch(exception: ProConnectLoginFailure, host: ArgumentsHost) {
    const destination = new URL(
      '/connexion',
      this.configService.getOrThrow<string>('WEBSITE_URL'),
    );
    destination.searchParams.set('error', exception.publicReason);
    host.switchToHttp().getResponse<Response>().redirect(303, destination.href);
  }
}

// Passport can include authorization codes, nonces or tokens in its error details.
function failureReason(error: unknown): string {
  if (!(error instanceof Error)) return 'authentication_failed';
  if (error instanceof UnauthorizedException) return 'identity_refused';
  const algorithm =
    /^unexpected JWT alg received, expected (HS256|ES256|RS256), got: (HS256|ES256|RS256)$/.exec(
      error.message,
    );
  if (algorithm)
    return `algorithm_mismatch expected=${algorithm[1]} received=${algorithm[2]}`;
  if (
    error.message.startsWith(
      'did not find expected authorization request details in session',
    )
  )
    return 'login_session_missing';
  if (error.message.startsWith('state mismatch')) return 'state_mismatch';
  if (error.message.startsWith('nonce mismatch')) return 'nonce_mismatch';
  if (error.message.includes('JWT signature')) return 'signature_invalid';
  if (error.message.startsWith('invalid_client')) return 'client_refused';
  if (error.message.startsWith('invalid_grant'))
    return 'authorization_code_refused';
  return 'authentication_failed';
}

@Injectable()
export class LoginGuard extends AuthGuard('oidc') {
  private readonly logger = new Logger(LoginGuard.name);

  handleRequest<TUser>(error: unknown, user: TUser, info: unknown): TUser {
    if (error || !user) {
      const reason = failureReason(error ?? info);
      this.logger.warn(`ProConnect login failed: ${reason}`);
      throw new ProConnectLoginFailure(
        reason === 'identity_refused' ? 'unauthorized' : 'proconnect',
      );
    }
    return user;
  }
}

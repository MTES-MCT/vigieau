import { Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LoginFailureFilter, LoginGuard } from './login.guard';

describe('ProConnect callback', () => {
  const guard = new LoginGuard();
  const logger = jest
    .spyOn(Logger.prototype, 'warn')
    .mockImplementation(() => undefined);
  afterAll(() => logger.mockRestore());

  it('passes the authenticated identity to the callback', () => {
    const user = { userinfo: { email: 'demo@example.test' } };
    expect(guard.handleRequest(null, user, undefined)).toBe(user);
  });

  it('preserves a refusal of access by the local account check', () => {
    try {
      guard.handleRequest(new UnauthorizedException(), false, undefined);
      throw new Error('unexpected authenticated identity');
    } catch (error) {
      expect(error.publicReason).toBe('unauthorized');
    }
  });

  it('distinguishes a signature mismatch reported as a Passport failure', () => {
    const info = new Error(
      'unexpected JWT alg received, expected HS256, got: ES256',
    );
    expect(() => guard.handleRequest(null, false, info)).toThrow();
    expect(logger).toHaveBeenLastCalledWith(
      'ProConnect login failed: algorithm_mismatch expected=HS256 received=ES256',
    );
  });

  it('redirects a failed login once and keeps details out of the log and location', () => {
    const redirect = jest.fn();
    const host = {
      switchToHttp: () => ({ getResponse: () => ({ redirect }) }),
    };
    const filter = new LoginFailureFilter(
      new ConfigService({ WEBSITE_URL: 'https://admin.example.test/' }),
    );
    let failure;
    try {
      guard.handleRequest(
        new Error('nonce mismatch, expected sensitive, got: sensitive'),
        false,
        undefined,
      );
    } catch (error) {
      failure = error;
    }
    expect(failure).toBeInstanceOf(Error);
    expect(logger).toHaveBeenLastCalledWith(
      'ProConnect login failed: nonce_mismatch',
    );
    filter.catch(failure, host as any);
    expect(redirect).toHaveBeenCalledTimes(1);
    expect(redirect).toHaveBeenCalledWith(
      303,
      'https://admin.example.test/connexion?error=proconnect',
    );
  });
});

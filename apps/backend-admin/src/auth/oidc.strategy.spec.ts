import { ConfigService } from '@nestjs/config';
import { Issuer } from 'openid-client';
import { buildOpenIdClient } from './oidc.strategy';

describe('ProConnect signature configuration', () => {
  const issuer = new Issuer({ issuer: 'https://issuer.example.test' });
  beforeEach(() => jest.spyOn(Issuer, 'discover').mockResolvedValue(issuer));
  afterEach(() => jest.restoreAllMocks());

  const config = (settings: Record<string, string> = {}) =>
    new ConfigService({
      OAUTH2_CLIENT_PROVIDER_OIDC_ISSUER: issuer.issuer,
      OAUTH2_CLIENT_REGISTRATION_LOGIN_CLIENT_ID: 'test',
      ...settings,
    });

  it('preserves both existing signing algorithms by default', async () => {
    const { metadata } = await buildOpenIdClient(config());
    expect(metadata.id_token_signed_response_alg).toBe('HS256');
    expect(metadata.userinfo_signed_response_alg).toBe('HS256');
  });

  it('pins ID token and userinfo verification independently', async () => {
    const { metadata } = await buildOpenIdClient(
      config({
        OAUTH2_CLIENT_REGISTRATION_LOGIN_ID_TOKEN_SIGNING_ALG: 'RS256',
        OAUTH2_CLIENT_REGISTRATION_LOGIN_USERINFO_SIGNING_ALG: 'ES256',
      }),
    );
    expect(metadata.id_token_signed_response_alg).toBe('RS256');
    expect(metadata.userinfo_signed_response_alg).toBe('ES256');
  });

  it.each(['ID_TOKEN', 'USERINFO'])(
    'rejects unsigned %s responses',
    async (part) => {
      await expect(
        buildOpenIdClient(
          config({
            [`OAUTH2_CLIENT_REGISTRATION_LOGIN_${part}_SIGNING_ALG`]: 'none',
          }),
        ),
      ).rejects.toThrow('Unsupported ProConnect signing algorithm');
    },
  );
});

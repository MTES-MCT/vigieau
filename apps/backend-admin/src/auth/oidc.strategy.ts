import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { Commune } from '@shared/entities/commune.entity';
import {
  Client,
  Issuer,
  Strategy,
  TokenSet,
  UserinfoResponse,
  generators,
} from 'openid-client';
import { CommuneService } from '../commune/commune.service';
import { RegleauLogger } from '../logger/regleau.logger';
import { UserService } from '../user/user.service';
import random = generators.random;
import { randomUUID } from 'node:crypto';
import {
  auditActor,
  getAuditContext,
  setAuditActor,
  withAuditContext,
} from '../audit/audit-context';

function signingAlgorithm(config: ConfigService, name: string): string {
  const algorithm = config.get<string>(name) ?? 'HS256';
  if (!['HS256', 'ES256', 'RS256'].includes(algorithm)) {
    throw new Error(`Unsupported ProConnect signing algorithm for ${name}`);
  }
  return algorithm;
}

export const buildOpenIdClient = async (configService: ConfigService) => {
  const issuerUrl = configService.get<string>(
    'OAUTH2_CLIENT_PROVIDER_OIDC_ISSUER',
  );
  const trustIssuer = await Issuer.discover(
    `${issuerUrl}/.well-known/openid-configuration`,
  );
  const client = new trustIssuer.Client({
    client_id: configService.get<string>(
      'OAUTH2_CLIENT_REGISTRATION_LOGIN_CLIENT_ID',
    ),
    client_secret: configService.get<string>(
      'OAUTH2_CLIENT_REGISTRATION_LOGIN_CLIENT_SECRET',
    ),
    acr_values: trustIssuer.acr_values_supported,
    response_type: 'code',
    userinfo_signed_response_alg: signingAlgorithm(
      configService,
      'OAUTH2_CLIENT_REGISTRATION_LOGIN_USERINFO_SIGNING_ALG',
    ),
    id_token_signed_response_alg: signingAlgorithm(
      configService,
      'OAUTH2_CLIENT_REGISTRATION_LOGIN_ID_TOKEN_SIGNING_ALG',
    ),
  });
  return client;
};

export class OidcStrategy extends PassportStrategy(Strategy, 'oidc') {
  private readonly _logger = new RegleauLogger('OidcStrategy');

  client: Client;

  constructor(
    private readonly userService: UserService,
    private readonly communeService: CommuneService,
    private readonly configService: ConfigService,
    client: Client,
  ) {
    super({
      client: client,
      params: {
        redirect_uri: configService.get<string>(
          'OAUTH2_CLIENT_REGISTRATION_LOGIN_REDIRECT_URI',
        ),
        scope: configService.get<string>(
          'OAUTH2_CLIENT_REGISTRATION_LOGIN_SCOPE',
        ),
        // openid-client types expect a string; keep undefined if not provided.
        acr_values:
          typeof (client as any).acr_values === 'string'
            ? ((client as any).acr_values as string)
            : undefined,
      },
      usePKCE: false,
    });

    this.client = client;
  }

  async authenticate(req, options: any = {}) {
    options.nonce = random();
    super.authenticate(req, options);
  }

  async validate(tokenset: TokenSet): Promise<any> {
    const userinfo: UserinfoResponse = await this.client.userinfo(tokenset);
    setAuditActor({
      email: userinfo.email,
      first_name: userinfo.given_name,
      last_name: userinfo.usual_name,
    });
    let userInDb = await this.userService.findOne(<string>userinfo?.email);

    /**
     * Si l'utilisateur n'existe pas en BDD, on vérifie son numéro SIREN associé afin d'associer sa commune
     * Si il y a une commune associée à un numéro SIREN, on crée l'utilisateur automatiquement
     */
    if (!userInDb && userinfo.siret) {
      const commune: Commune = await this.communeService.findBySiren(
        (<string>userinfo.siret).substring(0, 9),
      );
      if (commune) {
        const userToCreate = {
          email: userinfo.email.toLowerCase(),
          role: 'commune',
          role_communes: [commune.code],
        };
        const parent = getAuditContext();
        const provision = () =>
          this.userService.create({ role: 'mte' } as any, userToCreate as any);
        userInDb = parent
          ? await withAuditContext(
              {
                ...parent,
                operationId: randomUUID(),
                action: 'user.provision',
                source: 'proconnect',
                actor: auditActor(null),
                metadata: { parentOperationId: parent.operationId },
              },
              provision,
            )
          : await provision();
      }
    }
    if (!userInDb) {
      this._logger.error(
        'ERROR LOGIN VALIDATE - USER NOT IN DB -',
        'Verified identity has no authorized account',
      );
      throw new UnauthorizedException();
    }

    setAuditActor(userInDb);

    await this.userService.updateName(
      <string>userinfo.email,
      <string>userinfo.given_name,
      <string>userinfo.usual_name,
    );

    try {
      const id_token = tokenset.id_token;
      const access_token = tokenset.access_token;
      const refresh_token = tokenset.refresh_token;
      const user = {
        id_token,
        access_token,
        refresh_token,
        userinfo,
      };
      return user;
    } catch {
      throw new UnauthorizedException();
    }
  }
}

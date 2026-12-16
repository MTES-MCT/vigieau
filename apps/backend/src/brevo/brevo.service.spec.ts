import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { BrevoService, SituationMailError } from './brevo.service';
import { CommunesService } from '../communes/communes.service';
import { BrevoClient } from '@getbrevo/brevo';

const mockSendTransacEmail = jest.fn();
const mockGetSmtpTemplate = jest.fn();

jest.mock('@getbrevo/brevo', () => ({
  BrevoClient: jest.fn(() => ({
    transactionalEmails: {
      sendTransacEmail: mockSendTransacEmail,
      getSmtpTemplate: mockGetSmtpTemplate,
    },
  })),
}));

describe('BrevoService', () => {
  let service: BrevoService;
  let configService: ConfigService;
  let jwtService: JwtService;
  let communesService: CommunesService;
  const envVars = {
    BREVO_API_KEY: 'test-api-key',
    EMAIL_NOTIFICATIONS_ENABLED: '1',
    WEBSITE_URL: 'https://example.com',
    JWT_SECRET: 'jwt-secret-key',
  };

  beforeEach(async () => {
    mockSendTransacEmail
      .mockReset()
      .mockResolvedValue({ messageId: 'message-id' });
    mockGetSmtpTemplate.mockReset();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BrevoService,
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string) => envVars[key]),
          },
        },
        {
          provide: JwtService,
          useValue: {
            sign: jest.fn(
              (payload: any) => `signed-token-for-${payload.email}`,
            ), // Simule la génération d'un token JWT
          },
        },
        {
          provide: CommunesService,
          useValue: {
            getCommune: jest.fn((codeCommune: any) => ({
              nom: `Commune-${codeCommune}`,
            })), // Simule le service des communes
          },
        },
      ],
    }).compile();

    service = <BrevoService>module.get(BrevoService);
    configService = <ConfigService>module.get(ConfigService);
    jwtService = <JwtService>module.get(JwtService);
    communesService = <CommunesService>module.get(CommunesService);
  });

  afterEach(() => {
    jest.clearAllMocks(); // Réinitialise les mocks après chaque test
  });

  describe('Initialisation', () => {
    it('devrait initialiser le service avec la clé API Brevo', () => {
      expect(BrevoClient).toHaveBeenCalledWith({
        apiKey: 'test-api-key',
        maxRetries: 0,
      });
    });
  });

  describe('sendSituationUpdate', () => {
    it.each([
      { lon: 0, lat: 0 },
      { lon: '-61.5532', lat: '16.2415' },
    ])(
      'links directly to the subscribed coordinates (%j)',
      async (coordinates) => {
        await service.sendSituationUpdate(
          'user@example.com',
          'alerte',
          true,
          'vigilance',
          false,
          'pas_restriction',
          false,
          '97105',
          'Point sur la carte',
          'particulier',
          coordinates,
        );
        const url = new URL(
          mockSendTransacEmail.mock.calls[0][0].params.restrictionUrl,
        );
        expect(url.searchParams.get('lon')).toBe(String(coordinates.lon));
        expect(url.searchParams.get('lat')).toBe(String(coordinates.lat));
        expect(url.searchParams.get('commune')).toBe('97105');
      },
    );

    it.each([181, '', ' ', '0x10', '1oops', null, undefined])(
      'refuses invalid longitude %p rather than sending a misleading link',
      async (lon) => {
        await expect(
          service.sendSituationUpdate(
            'user@example.com',
            'alerte',
            true,
            'vigilance',
            false,
            'pas_restriction',
            false,
            undefined,
            'Point sur la carte',
            'particulier',
            { lon, lat: 0 },
          ),
        ).rejects.toMatchObject({ kind: 'invalid' });
        expect(mockSendTransacEmail).not.toHaveBeenCalled();
      },
    );
    it('preserves special characters in the situation link parameters', async () => {
      const address = '12 rue A & B + annexe #3, Test';
      await service.sendSituationUpdate(
        'user@example.com',
        'alerte',
        true,
        'vigilance',
        false,
        'pas_restriction',
        false,
        '75001',
        address,
        'particulier',
      );
      const url = new URL(
        mockSendTransacEmail.mock.calls[0][0].params.restrictionUrl,
      );
      expect(url.origin).toBe('https://example.com');
      expect(url.pathname).toBe('/situation');
      expect(url.searchParams.get('adresse')).toBe(address);
      expect(url.searchParams.get('profil')).toBe('particulier');
      expect([...url.searchParams.keys()]).toEqual(['profil', 'adresse']);
      expect(url.hash).toBe('');
    });
    it('devrait envoyer un email avec les bons paramètres', async () => {
      const email = 'user@example.com';
      const params = {
        niveauGraviteAep: 'alerte',
        changementAep: true,
        niveauGraviteSup: 'pas_restriction',
        changementSup: false,
        niveauGraviteSou: 'vigilance',
        changementSou: true,
        codeCommune: '75001',
        libelleLocalisation: 'Rue de Rivoli, Paris',
        profil: 'user_profile',
      };

      const result = await service.sendSituationUpdate(
        email,
        params.niveauGraviteAep,
        params.changementAep,
        params.niveauGraviteSup,
        params.changementSup,
        params.niveauGraviteSou,
        params.changementSou,
        params.codeCommune,
        params.libelleLocalisation,
        params.profil,
        undefined,
        '08fbb55a-82fb-41d0-a6ea-44efebc2c51a',
      );

      expect(mockSendTransacEmail).toHaveBeenCalledWith(
        {
          templateId: 65,
          to: [{ email }],
          headers: { idempotencyKey: '08fbb55a-82fb-41d0-a6ea-44efebc2c51a' },
          params: expect.objectContaining({
            address: 'Rue de Rivoli, Paris',
            city: 'Commune-75001',
            niveauGraviteAep: 'alerte',
            changementAep: true,
            niveauGraviteSup: 'pas de restrictions',
            changementSup: false,
            niveauGraviteSou: 'vigilance',
            changementSou: true,
            unsubscribeUrl:
              'https://example.com/abonnements?token=signed-token-for-user@example.com',
          }),
        },
        { timeoutInSeconds: 10 },
      );
      expect(result).toEqual({ messageId: 'message-id' });
    });

    it('devrait utiliser le libellé de localisation si la commune est introuvable', async () => {
      jest.spyOn(communesService, 'getCommune').mockReturnValueOnce(undefined);

      await service.sendSituationUpdate(
        'user@example.com',
        'alerte',
        true,
        'pas_restriction',
        false,
        'vigilance',
        true,
        '75001',
        'Rue de Rivoli, Paris',
        'user_profile',
      );

      expect(mockSendTransacEmail.mock.calls[0][0].params.city).toBe(
        'Rue de Rivoli, Paris',
      );
    });

    const send = (
      aep = 'pas_restriction',
      sup = 'pas_restriction',
      sou = 'pas_restriction',
    ) =>
      service.sendSituationUpdate(
        'user@example.com',
        aep,
        true,
        sup,
        true,
        sou,
        true,
        '75001',
        'Rue de Rivoli, Paris',
        'user_profile',
      );

    it('uses the general lifting template only with three confirmed clear levels and generates distinct UUIDs', async () => {
      await send();
      await send('crise');
      const [first, second] = mockSendTransacEmail.mock.calls.map(
        ([payload]) => payload,
      );
      expect(first.templateId).toBe(32);
      expect(second.templateId).toBe(65);
      expect(first.headers.idempotencyKey).toMatch(/^[a-f0-9-]{36}$/);
      expect(first.headers.idempotencyKey).not.toEqual(
        second.headers.idempotencyKey,
      );
    });

    it.each(['Aep', 'Sup', 'Sou'])(
      'does not announce a global lift if %s is unavailable',
      async (type) => {
        await send(
          ...['Aep', 'Sup', 'Sou'].map((t) =>
            t === type ? 'indisponible' : 'pas_restriction',
          ),
        );
        const payload = mockSendTransacEmail.mock.calls[0][0];
        expect(payload.templateId).toBe(65);
        expect(payload.params['niveauGravite' + type]).toBe(
          'situation indéterminée (données indisponibles)',
        );
        expect(payload.params['changement' + type]).toBe(false);
      },
    );

    it('refuses an unrecognised level', async () => {
      await expect(send('inconnu')).rejects.toMatchObject({ kind: 'invalid' });
      expect(mockSendTransacEmail).not.toHaveBeenCalled();
    });

    it.each([
      ['EMAIL_NOTIFICATIONS_ENABLED', '0', 'disabled'],
      ['EMAIL_NOTIFICATIONS_DEV_RECIPIENT', 'dev@example.com', 'redirected'],
      ['BREVO_API_KEY', undefined, 'configuration'],
      ['WEBSITE_URL', 'invalid', 'configuration'],
    ])(
      'does not mark an email as sent with %s misconfigured',
      async (key, value, kind) => {
        jest
          .spyOn(configService, 'get')
          .mockImplementation((name) => (name === key ? value : envVars[name]));
        service = new BrevoService(jwtService, configService, communesService);
        await expect(send()).rejects.toMatchObject({ kind });
        expect(jwtService.sign).not.toHaveBeenCalled();
        expect(mockSendTransacEmail).not.toHaveBeenCalled();
      },
    );

    it.each([undefined, {}, { messageId: ' ' }, { messageId: 42 }])(
      'requires an acceptance ID, got %j',
      async (response) => {
        mockSendTransacEmail.mockResolvedValueOnce(response);
        await expect(send()).rejects.toMatchObject({ kind: 'uncertain' });
        expect(mockSendTransacEmail).toHaveBeenCalledTimes(1);
      },
    );

    it.each([
      [400, 'invalid_parameter', 'rejected'],
      [429, 'too_many_requests', 'rejected'],
      [400, 'duplicate_parameter', 'uncertain'],
      [408, undefined, 'uncertain'],
      [503, undefined, 'uncertain'],
      [undefined, undefined, 'uncertain'],
    ])(
      'sanitises Brevo %s %s without automatic retries',
      async (statusCode, code, kind) => {
        mockSendTransacEmail.mockRejectedValueOnce({
          message: 'user@example.com',
          statusCode,
          body: { code, message: 'private-token' },
        });
        const error = await send().catch((e) => e);
        expect(error).toBeInstanceOf(SituationMailError);
        expect(error).toMatchObject({ kind, statusCode });
        expect(String(error) + JSON.stringify(error)).not.toMatch(
          /user@example.com|private-token/,
        );
        expect(mockSendTransacEmail).toHaveBeenCalledTimes(1);
      },
    );
  });

  describe('computeUnsubscribeUrl', () => {
    it('devrait générer une URL de désinscription avec un token valide', () => {
      const result = service.computeUnsubscribeUrl('user@example.com');

      expect(jwtService.sign).toHaveBeenCalledWith(
        { email: 'user@example.com' },
        {
          secret: 'jwt-secret-key',
          expiresIn: '7d',
        },
      );

      expect(result).toBe(
        'https://example.com/abonnements?token=signed-token-for-user@example.com',
      );
    });
  });

  describe('sendMail', () => {
    const createServiceWithoutApiKey = (nodeEnv: string) => {
      const configServiceWithoutApiKey = {
        get: jest.fn((key: string) =>
          key === 'NODE_ENV' ? nodeEnv : undefined,
        ),
      } as unknown as ConfigService;

      return new BrevoService(
        jwtService,
        configServiceWithoutApiKey,
        communesService,
      );
    };

    it('devrait envoyer un email via Brevo', async () => {
      mockSendTransacEmail.mockResolvedValueOnce({
        messageId: '12345',
      });

      const result = await service['sendMail'](65, 'user@example.com', {
        param1: 'value1',
      });

      expect(mockSendTransacEmail).toHaveBeenCalledWith({
        templateId: 65,
        to: [{ email: 'user@example.com' }],
        params: { param1: 'value1' },
      });
      expect(result).toEqual({ messageId: '12345' });
    });

    it('devrait gérer les erreurs lors de l’envoi d’email', async () => {
      mockSendTransacEmail.mockRejectedValueOnce(new Error('API Error'));

      await expect(
        service['sendMail'](65, 'user@example.com', { param1: 'value1' }),
      ).rejects.toThrow('API Error');
    });

    it('propagates synchronous SDK errors instead of reporting success', () => {
      mockSendTransacEmail.mockImplementationOnce(() => {
        throw new Error('SDK error');
      });
      expect(() => service.sendMail(29, 'user@example.com', {})).toThrow(
        'SDK error',
      );
    });

    it("ne devrait pas envoyer d'email sans clé API hors production", () => {
      const serviceWithoutApiKey = createServiceWithoutApiKey('test');

      expect(
        serviceWithoutApiKey.sendMail(65, 'user@example.com', {
          param1: 'value1',
        }),
      ).toBeUndefined();
      expect(mockSendTransacEmail).not.toHaveBeenCalled();
    });

    it('devrait refuser de démarrer un envoi sans clé API en production', () => {
      const serviceWithoutApiKey = createServiceWithoutApiKey('production');

      expect(() =>
        serviceWithoutApiKey.sendMail(65, 'user@example.com', {
          param1: 'value1',
        }),
      ).toThrow('BREVO_API_KEY is required');
      expect(mockSendTransacEmail).not.toHaveBeenCalled();
    });
  });

  describe('sendManagementLink', () => {
    it('sends a fresh management link with the verified sender and dedicated content', async () => {
      mockGetSmtpTemplate.mockResolvedValueOnce({
        sender: { email: 'alerts@example.com', name: 'VigiEau', id: '42' },
        replyTo: 'support@example.com',
      });
      mockSendTransacEmail.mockResolvedValueOnce({
        messageId: 'management-link',
      });
      await expect(
        service.sendManagementLink('user@example.com'),
      ).resolves.toEqual({
        messageId: 'management-link',
      });
      expect(mockGetSmtpTemplate).toHaveBeenCalledWith({ templateId: 29 });
      expect(jwtService.sign).toHaveBeenCalledWith(
        { email: 'user@example.com' },
        { secret: 'jwt-secret-key', expiresIn: '7d' },
      );
      expect(mockSendTransacEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          sender: { email: 'alerts@example.com', name: 'VigiEau' },
          replyTo: { email: 'support@example.com' },
          to: [{ email: 'user@example.com' }],
          subject: 'Gérer vos abonnements aux alertes VigiEau',
          textContent: expect.stringContaining(
            'https://example.com/abonnements?token=signed-token-for-user@example.com',
          ),
          htmlContent: expect.stringContaining('Gérer mes abonnements</a>'),
        }),
      );
      expect(mockSendTransacEmail.mock.calls[0][0]).not.toHaveProperty(
        'templateId',
      );
    });

    it('does not send when the template sender cannot be resolved', async () => {
      mockGetSmtpTemplate.mockResolvedValueOnce({ sender: {} });
      await expect(
        service.sendManagementLink('user@example.com'),
      ).rejects.toThrow('sender is unavailable');
      expect(mockSendTransacEmail).not.toHaveBeenCalled();
    });

    it('propagates provider errors so a new request can be made', async () => {
      mockGetSmtpTemplate.mockResolvedValueOnce({
        sender: { email: 'alerts@example.com' },
      });
      mockSendTransacEmail.mockRejectedValueOnce(
        new Error('Email service unavailable'),
      );
      await expect(
        service.sendManagementLink('user@example.com'),
      ).rejects.toThrow('Email service unavailable');
    });
  });
});

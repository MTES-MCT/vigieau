import { Test, TestingModule } from '@nestjs/testing';
import { SubscriptionsService } from './subscriptions.service';
import { FindOperator, Repository } from 'typeorm';
import { CommunesService } from '../communes/communes.service';
import { HttpService } from '@nestjs/axios';
import { ZonesService } from '../zones/zones.service';
import { BrevoService } from '../brevo/brevo.service';
import { AbonnementMail } from '@shared/entities/abonnement_mail.entity';
import { getRepositoryToken } from '@nestjs/typeorm';
import { of, throwError } from 'rxjs';
import { HttpException, HttpStatus } from '@nestjs/common';
import type { AxiosResponse } from 'axios';

describe('SubscriptionsService', () => {
  let service: SubscriptionsService;
  let abonnementMailRepository: Repository<AbonnementMail>;
  let communesService: CommunesService;
  let zonesService: ZonesService;
  let brevoService: BrevoService;
  let httpService: HttpService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SubscriptionsService,
        {
          provide: getRepositoryToken(AbonnementMail),
          useClass: Repository,
        },
        {
          provide: CommunesService,
          useValue: {
            getCommune: jest.fn(),
          },
        },
        {
          provide: HttpService,
          useValue: {
            get: jest.fn(),
          },
        },
        {
          provide: ZonesService,
          useValue: {
            resolveSubscriptionZones: jest
              .fn()
              .mockRejectedValue(new Error('unavailable')),
          },
        },
        {
          provide: BrevoService,
          useValue: {
            sendMail: jest.fn(),
            computeUnsubscribeUrl: jest.fn(),
            sendSituationUpdate: jest.fn(),
            sendManagementLink: jest.fn(),
          },
        },
      ],
    }).compile();

    service = <SubscriptionsService>module.get(SubscriptionsService);
    abonnementMailRepository = <Repository<AbonnementMail>>(
      module.get(getRepositoryToken(AbonnementMail))
    );
    communesService = <CommunesService>module.get(CommunesService);
    zonesService = <ZonesService>module.get(ZonesService);
    brevoService = <BrevoService>module.get(BrevoService);
    httpService = <HttpService>module.get(HttpService);
    jest.spyOn((service as any).logger, 'warn').mockImplementation();
    jest.spyOn((service as any).logger, 'error').mockImplementation();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('getAllLight', () => {
    it('should return all subscriptions with selected fields', async () => {
      const mockData = [
        { id: 1, email: 'test@test.com', createdAt: Date.now() },
      ];
      jest
        .spyOn(abonnementMailRepository, 'find')
        .mockResolvedValue(mockData as AbonnementMail[]);

      const result = await service.getAllLight();
      expect(result).toEqual(mockData);
      expect(abonnementMailRepository.find).toHaveBeenCalledWith({
        select: ['id', 'email', 'createdAt'],
      });
    });
  });

  describe('create', () => {
    it('should create a subscription and send a confirmation email', async () => {
      const mockSubscription = {
        email: 'test@test.com',
        profil: 'particulier',
        commune: '12345',
        typesEau: ['AEP'],
      };
      const mockCommune = { nom: 'Test Commune' };
      const mockSavedSubscription = {
        ...mockSubscription,
        id: 1,
        createdAt: new Date(),
        situation: {},
      };

      jest
        .spyOn(communesService, 'getCommune')
        .mockReturnValue(
          mockCommune as ReturnType<CommunesService['getCommune']>,
        );
      jest.spyOn(abonnementMailRepository, 'exists').mockResolvedValue(false);
      jest
        .spyOn(abonnementMailRepository, 'save')
        .mockResolvedValue(mockSavedSubscription as any);
      jest.spyOn(brevoService, 'sendMail').mockResolvedValue(undefined);

      const result = await service.create(mockSubscription as any, '127.0.0.1');
      expect(result).toEqual({
        ...mockSubscription,
        ip: '127.0.0.1',
        libelleLocalisation: 'Test Commune',
        situation: {},
      });
      expect(abonnementMailRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({
          email: 'test@test.com',
          commune: '12345',
          libelleLocalisation: 'Test Commune',
          typesEau: ['AEP'],
        }),
      );
      expect(brevoService.sendMail).toHaveBeenCalledWith(
        29,
        'test@test.com',
        expect.objectContaining({
          city: 'Test Commune',
        }),
      );
    });

    it('should update an existing subscription if it already exists', async () => {
      const mockSubscription = {
        email: 'test@test.com',
        profil: 'particulier',
        commune: '12345',
        typesEau: ['AEP'],
      };

      jest
        .spyOn(communesService, 'getCommune')
        .mockReturnValue({ nom: 'Test Commune' } as any);
      jest.spyOn(abonnementMailRepository, 'exists').mockResolvedValue(true);
      jest
        .spyOn(abonnementMailRepository, 'update')
        .mockResolvedValue(undefined);

      const result = await service.create(mockSubscription as any, '127.0.0.1');
      expect(result).toEqual({
        email: 'test@test.com',
        profil: 'particulier',
        commune: '12345',
        typesEau: ['AEP'],
        ip: '127.0.0.1',
        libelleLocalisation: 'Test Commune',
        situation: {},
      });
      expect(abonnementMailRepository.update).toHaveBeenCalled();
    });

    it('should use the address commune name when the commune is not loaded locally', async () => {
      const mockSubscription = {
        email: 'test@test.com',
        profil: 'particulier',
        idAdresse: 'address-id',
        lon: 2.3522,
        lat: 48.8566,
        typesEau: ['AEP'],
      };
      const mockAddress = {
        data: {
          commune: { code: '75056', nom: 'Paris' },
          type: 'numero',
          numero: '10',
          voie: { nomVoie: 'Rue de Rivoli' },
        },
      };

      jest
        .spyOn(httpService, 'get')
        .mockReturnValue(of(mockAddress as AxiosResponse));
      jest.spyOn(communesService, 'getCommune').mockReturnValue(undefined);
      jest.spyOn(abonnementMailRepository, 'exists').mockResolvedValue(false);
      jest.spyOn(abonnementMailRepository, 'save').mockResolvedValue({
        ...mockSubscription,
        commune: '75056',
        libelleLocalisation: '10, Rue de Rivoli, Paris',
      } as any);
      jest.spyOn(brevoService, 'sendMail').mockResolvedValue(undefined);

      const result = await service.create(mockSubscription as any, '127.0.0.1');

      expect(result).toEqual(
        expect.objectContaining({
          commune: '75056',
          libelleLocalisation: '10, Rue de Rivoli, Paris',
        }),
      );
      expect(brevoService.sendMail).toHaveBeenCalledWith(
        29,
        'test@test.com',
        expect.objectContaining({
          city: 'Paris',
          address: '10, Rue de Rivoli, Paris',
        }),
      );
    });

    it('should create a coordinate subscription without a commune name', async () => {
      jest.mocked(zonesService.resolveSubscriptionZones).mockResolvedValue({
        AEP: 'alerte',
        SUP: 'pas_restriction',
        SOU: 'indisponible',
        zones: [1],
      });
      const mockSubscription = {
        email: 'test@test.com',
        profil: 'particulier',
        lon: 2.3522,
        lat: 48.8566,
        typesEau: ['AEP'],
      };

      jest.spyOn(abonnementMailRepository, 'exists').mockResolvedValue(false);
      jest
        .spyOn(abonnementMailRepository, 'save')
        .mockResolvedValue(mockSubscription as any);
      jest.spyOn(brevoService, 'sendMail').mockResolvedValue(undefined);

      await service.create(mockSubscription as any, '127.0.0.1');

      expect(abonnementMailRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({
          situation: { AEP: 'alerte', SUP: 'pas_restriction', zones: [1] },
        }),
      );
      expect(brevoService.sendMail).toHaveBeenCalledWith(
        29,
        'test@test.com',
        expect.objectContaining({
          city: 'Point sur la carte (48.8566, 2.3522)',
          address: 'Point sur la carte (48.8566, 2.3522)',
        }),
      );
    });

    it('should throw an error if commune is invalid', async () => {
      jest.spyOn(communesService, 'getCommune').mockReturnValue(null);

      await expect(
        service.create({ commune: 'invalid' } as any, '127.0.0.1'),
      ).rejects.toThrow(HttpException);
    });

    it.each([
      { lon: undefined, lat: 48 },
      { lon: 2, lat: NaN },
      { lon: Infinity, lat: 48 },
      { lon: 181, lat: 48 },
    ])(
      'should reject invalid address coordinates without external calls: %p',
      async (coordinates) => {
        await expect(
          service.create(
            { idAdresse: '75056_0001_00010', ...coordinates } as any,
            '127.0.0.1',
          ),
        ).rejects.toMatchObject({ status: HttpStatus.BAD_REQUEST });
        expect(httpService.get).not.toHaveBeenCalled();
      },
    );

    it('should accept zero coordinates for an address', async () => {
      jest.spyOn(service, 'resolveIdAdresse').mockResolvedValue({
        libelle: 'Address',
        commune: '12345',
        communeNom: 'City',
      });
      jest.spyOn(abonnementMailRepository, 'exists').mockResolvedValue(true);
      jest
        .spyOn(abonnementMailRepository, 'update')
        .mockResolvedValue(undefined);
      await service.create(
        {
          idAdresse: '12345_0001_00010',
          lon: 0,
          lat: 48,
          email: 'test@example.com',
          typesEau: ['AEP'],
        } as any,
        '127.0.0.1',
      );
      expect(service.resolveIdAdresse).toHaveBeenCalledWith(
        '12345_0001_00010',
        expect.objectContaining({ lon: 0, lat: 48 }),
      );
    });

    it('should not save or send mail when neither provider can verify the address', async () => {
      const exists = jest.spyOn(abonnementMailRepository, 'exists');
      const save = jest.spyOn(abonnementMailRepository, 'save');
      const update = jest.spyOn(abonnementMailRepository, 'update');
      jest
        .spyOn(httpService, 'get')
        .mockReturnValue(throwError(() => ({ response: { status: 503 } })));
      await expect(
        service.create(
          {
            idAdresse: '75056_0001_00010',
            lon: 2,
            lat: 48,
            email: 'test@example.com',
            typesEau: ['AEP'],
          } as any,
          '127.0.0.1',
        ),
      ).rejects.toMatchObject({ status: HttpStatus.SERVICE_UNAVAILABLE });
      expect(exists).not.toHaveBeenCalled();
      expect(save).not.toHaveBeenCalled();
      expect(update).not.toHaveBeenCalled();
      expect(brevoService.sendMail).not.toHaveBeenCalled();
    });
  });

  describe('subscription identity and confirmation retries', () => {
    let subscriptions: any[];
    const input = {
      email: 'alice@example.com',
      profil: 'particulier',
      typesEau: ['AEP'],
    };

    beforeEach(() => {
      subscriptions = [];
      jest
        .spyOn(communesService, 'getCommune')
        .mockReturnValue({ nom: 'Paris' } as any);
      const matches = (row: any, where: any) =>
        Object.entries(where).every(([key, value]) => {
          // TypeORM ignores undefined/null predicates unless IsNull is explicit.
          if (value == null) return true;
          if (value instanceof FindOperator)
            return value.type === 'isNull' && row[key] == null;
          return row[key] === value;
        });
      jest
        .spyOn(abonnementMailRepository, 'exists')
        .mockImplementation(async ({ where }: any) =>
          subscriptions.some((row) => matches(row, where)),
        );
      jest
        .spyOn(abonnementMailRepository, 'save')
        .mockImplementation(async (row: any) => {
          const saved = { ...row, id: subscriptions.length + 1 };
          subscriptions.push(saved);
          return saved;
        });
      jest
        .spyOn(abonnementMailRepository, 'update')
        .mockImplementation(async (where: any, patch: any) => {
          for (const row of subscriptions)
            if (matches(row, where)) Object.assign(row, patch);
          return { affected: 1, raw: [], generatedMaps: [] };
        });
    });

    it('keeps a commune subscription separate from an address in that commune', async () => {
      subscriptions.push({
        ...input,
        commune: '75056',
        idAdresse: '75056_0001_00010',
        lon: 2,
        lat: 48,
        typesEau: ['SOU'],
      });
      await service.create({ ...input, commune: '75056' } as any, '127.0.0.1');
      expect(subscriptions).toHaveLength(2);
      expect(subscriptions[0].typesEau).toEqual(['SOU']);
      expect(subscriptions[1]).toMatchObject({
        commune: '75056',
        typesEau: ['AEP'],
      });
    });

    it('keeps coordinate subscriptions separate between recipients', async () => {
      subscriptions.push({
        ...input,
        email: 'bob@example.com',
        lon: 0,
        lat: 48,
        typesEau: ['SOU'],
      });
      await service.create({ ...input, lon: 0, lat: 48 } as any, '127.0.0.1');
      expect(subscriptions).toHaveLength(2);
      expect(subscriptions[0]).toMatchObject({
        email: 'bob@example.com',
        typesEau: ['SOU'],
      });
      expect(subscriptions[1]).toMatchObject({
        email: input.email,
        lon: 0,
        lat: 48,
        libelleLocalisation: 'Point sur la carte (48, 0)',
      });
    });

    it('keeps two map points in one commune and a commune-only subscription distinct', async () => {
      subscriptions.push(
        { ...input, commune: '75056', typesEau: ['SOU'] },
        { ...input, commune: '75056', lon: 2, lat: 48, typesEau: ['SOU'] },
      );
      await service.create(
        { ...input, commune: '75056', lon: 2.1, lat: 48 } as any,
        '127.0.0.1',
      );
      expect(subscriptions).toHaveLength(3);
      expect(subscriptions.slice(0, 2).map((row) => row.typesEau)).toEqual([
        ['SOU'],
        ['SOU'],
      ]);
      expect(subscriptions[2].libelleLocalisation).toBe(
        'Paris — Point sur la carte (48, 2.1)',
      );
    });

    it('keeps a map point distinct from an address at the same coordinates', async () => {
      subscriptions.push({
        ...input,
        idAdresse: '75056_0001_00010',
        lon: 2,
        lat: 48,
        typesEau: ['SOU'],
      });
      await service.create({ ...input, lon: 2, lat: 48 } as any, '127.0.0.1');
      expect(subscriptions).toHaveLength(2);
      expect(subscriptions[0].typesEau).toEqual(['SOU']);
    });

    it('retries confirmation after provider failure without duplicating the saved subscription', async () => {
      jest
        .spyOn(brevoService, 'sendMail')
        .mockRejectedValueOnce(new Error('Private provider response'))
        .mockResolvedValueOnce(undefined);
      await expect(
        service.create({ ...input, commune: '75056' } as any, '127.0.0.1'),
      ).rejects.toMatchObject({
        status: 503,
        response: { code: 'SUBSCRIPTION_CONFIRMATION_UNAVAILABLE' },
      });
      expect(subscriptions).toHaveLength(1);
      await expect(
        service.create({ ...input, commune: '75056' } as any, '127.0.0.1'),
      ).resolves.toMatchObject(input);
      expect(subscriptions).toHaveLength(1);
      expect(brevoService.sendMail).toHaveBeenCalledTimes(2);
      expect(
        JSON.stringify((service as any).logger.warn.mock.calls),
      ).not.toContain('Private provider response');
    });

    it.each([
      {},
      { lon: 0 },
      { lat: 48 },
      { commune: '75056', lon: 2 },
      { lon: Infinity, lat: 48 },
      { lon: 2, lat: 91 },
    ])(
      'rejects a missing or incomplete location before persistence: %p',
      async (location) => {
        await expect(
          service.create({ ...input, ...location } as any, '127.0.0.1'),
        ).rejects.toMatchObject({ status: 400 });
        expect(abonnementMailRepository.exists).not.toHaveBeenCalled();
        expect(abonnementMailRepository.save).not.toHaveBeenCalled();
        expect(brevoService.sendMail).not.toHaveBeenCalled();
      },
    );
  });

  describe('requestManagementLink', () => {
    const email = 'alice@example.com';
    const response = {
      message:
        'Si des abonnements sont associés à cette adresse, un lien de gestion vous sera envoyé.',
    };

    it.each([true, false])(
      'returns the same response whether subscriptions exist: %s',
      async (exists) => {
        jest
          .spyOn(abonnementMailRepository, 'exists')
          .mockResolvedValue(exists);
        await expect(service.requestManagementLink(email)).resolves.toEqual(
          response,
        );
        expect(brevoService.sendManagementLink).toHaveBeenCalledTimes(
          exists ? 1 : 0,
        );
        if (exists)
          expect(brevoService.sendManagementLink).toHaveBeenCalledWith(email);
        expect(abonnementMailRepository.exists).toHaveBeenCalledWith({
          where: { email },
        });
      },
    );

    it('suppresses concurrent/repeated requests for one recipient', async () => {
      jest.spyOn(abonnementMailRepository, 'exists').mockResolvedValue(true);
      await Promise.all([
        service.requestManagementLink(email),
        service.requestManagementLink(email),
      ]);
      await service.requestManagementLink(email);
      expect(brevoService.sendManagementLink).toHaveBeenCalledTimes(1);
    });

    it('does not suppress a corrected email casing after a non-matching request', async () => {
      jest
        .spyOn(abonnementMailRepository, 'exists')
        .mockImplementation(
          async ({ where }: any) => where.email === 'Alice@example.com',
        );
      await service.requestManagementLink('alice@example.com');
      await service.requestManagementLink('Alice@example.com');
      expect(brevoService.sendManagementLink).toHaveBeenCalledTimes(1);
      expect(brevoService.sendManagementLink).toHaveBeenCalledWith(
        'Alice@example.com',
      );
    });

    it('propagates a failed delivery to all concurrent callers and allows retry', async () => {
      jest.spyOn(abonnementMailRepository, 'exists').mockResolvedValue(true);
      let failDelivery: (reason: Error) => void;
      const delivery = new Promise<never>((_, reject) => {
        failDelivery = reject;
      });
      jest
        .spyOn(brevoService, 'sendManagementLink')
        .mockReturnValueOnce(delivery)
        .mockResolvedValueOnce(undefined);
      const results = Promise.allSettled([
        service.requestManagementLink(email),
        service.requestManagementLink(email),
      ]);
      failDelivery(new Error('provider unavailable'));
      expect(await results).toEqual([
        {
          status: 'rejected',
          reason: expect.objectContaining({
            status: 503,
            response: expect.objectContaining({
              code: 'SUBSCRIPTION_MANAGEMENT_LINK_UNAVAILABLE',
            }),
          }),
        },
        {
          status: 'rejected',
          reason: expect.objectContaining({
            status: 503,
            response: expect.objectContaining({
              code: 'SUBSCRIPTION_MANAGEMENT_LINK_UNAVAILABLE',
            }),
          }),
        },
      ]);
      expect(brevoService.sendManagementLink).toHaveBeenCalledTimes(1);
      await expect(service.requestManagementLink(email)).resolves.toEqual(
        response,
      );
      expect(brevoService.sendManagementLink).toHaveBeenCalledTimes(2);
    });

    it('allows a new request after the cooldown expires', async () => {
      const now = jest.spyOn(Date, 'now').mockReturnValue(1_000);
      try {
        jest.spyOn(abonnementMailRepository, 'exists').mockResolvedValue(true);
        await service.requestManagementLink(email);
        now.mockReturnValue(61_000);
        await service.requestManagementLink(email);
        expect(brevoService.sendManagementLink).toHaveBeenCalledTimes(2);
      } finally {
        now.mockRestore();
      }
    });

    it('allows retry after send failure and does not expose provider details', async () => {
      jest.spyOn(abonnementMailRepository, 'exists').mockResolvedValue(true);
      jest
        .spyOn(brevoService, 'sendManagementLink')
        .mockRejectedValueOnce(new Error('private-token'))
        .mockResolvedValueOnce(undefined);
      await expect(service.requestManagementLink(email)).rejects.toMatchObject({
        status: 503,
        response: { code: 'SUBSCRIPTION_MANAGEMENT_LINK_UNAVAILABLE' },
      });
      await expect(service.requestManagementLink(email)).resolves.toEqual(
        response,
      );
      expect(brevoService.sendManagementLink).toHaveBeenCalledTimes(2);
      expect(
        JSON.stringify((service as any).logger.warn.mock.calls),
      ).not.toMatch(/private-token|alice@example/);
    });
  });

  describe('deleteSubscriptionById', () => {
    it.each([0, -1, 1.5, NaN, Infinity, 2_147_483_648])(
      'rejects invalid IDs before querying the database: %p',
      (id) => {
        const remove = jest.spyOn(abonnementMailRepository, 'delete');
        expect(() =>
          service.deleteSubscriptionById(id, 'alice@example.com'),
        ).toThrow(HttpException);
        expect(remove).not.toHaveBeenCalled();
      },
    );

    it('scopes a deletion to both the subscription ID and the authenticated email', async () => {
      jest
        .spyOn(abonnementMailRepository, 'delete')
        .mockResolvedValue({ affected: 1, raw: [] });
      await service.deleteSubscriptionById(42, 'alice@example.com');
      expect(abonnementMailRepository.delete).toHaveBeenCalledWith({
        id: 42,
        email: 'alice@example.com',
      });
    });
  });

  describe('resolveIdAdresse', () => {
    const id = '75056_0001_00010';
    const coordinates = { lon: 2.35, lat: 48.85 };
    const feature = () => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [2.35, 48.85] },
      properties: {
        id,
        type: 'housenumber',
        label: '10 Rue de Rivoli 75004 Paris',
        citycode: '75056',
        city: 'Paris',
      },
    });
    const collection = (features: any[] = [feature()]) => ({
      data: { type: 'FeatureCollection', features },
    });

    it('should resolve address ID successfully', async () => {
      const mockAddress = {
        data: {
          commune: { code: '12345', nom: 'City' },
          type: 'numero',
          numero: '10',
          voie: { nomVoie: 'Main St' },
        },
      };

      jest
        .spyOn(httpService, 'get')
        .mockReturnValue(of(mockAddress as AxiosResponse));

      const result = await service.resolveIdAdresse('123');
      expect(result).toEqual({
        libelle: '10, Main St, City',
        commune: '12345',
        communeNom: 'City',
      });
      expect(httpService.get).toHaveBeenCalledTimes(1);
      expect(httpService.get).toHaveBeenCalledWith(
        'https://plateforme.adresse.data.gouv.fr/lookup/123',
        { timeout: 3000 },
      );
    });

    it.each([400, 404])(
      'should return 400 for an invalid address ID (upstream %i)',
      async (status) => {
        jest
          .spyOn(httpService, 'get')
          .mockReturnValue(throwError(() => ({ response: { status } })));

        await expect(
          service.resolveIdAdresse('invalid', coordinates),
        ).rejects.toMatchObject({ status: HttpStatus.BAD_REQUEST });
        expect(httpService.get).toHaveBeenCalledTimes(1);
      },
    );

    it.each([
      { response: { status: 503 } },
      { response: { status: 429 } },
      { code: 'ECONNABORTED' },
      { code: 'ETIMEDOUT' },
      { code: 'ECONNRESET' },
    ])(
      'should resolve the exact address through the fallback after %p',
      async (error) => {
        jest
          .spyOn(httpService, 'get')
          .mockReturnValueOnce(throwError(() => error))
          .mockReturnValueOnce(of(collection()) as any);
        await expect(
          service.resolveIdAdresse(id, coordinates),
        ).resolves.toEqual({
          libelle: '10 Rue de Rivoli 75004 Paris',
          commune: '75056',
          communeNom: 'Paris',
        });
        expect(httpService.get).toHaveBeenLastCalledWith(
          'https://data.geopf.fr/geocodage/reverse',
          {
            timeout: 3000,
            params: {
              ...coordinates,
              index: 'address',
              limit: 50,
              type: 'housenumber',
            },
          },
        );
      },
    );

    it('should fall back for a malformed primary response', async () => {
      jest
        .spyOn(httpService, 'get')
        .mockReturnValueOnce(of({ data: '<html>maintenance</html>' }) as any)
        .mockReturnValueOnce(of(collection()) as any);
      await expect(
        service.resolveIdAdresse(id, coordinates),
      ).resolves.toMatchObject({ commune: '75056' });
    });

    it.each([
      { data: null },
      {
        data: {
          commune: { code: 'wrong', nom: 'Paris' },
          type: 'voie',
          nomVoie: 'Rue',
        },
      },
      {
        data: {
          commune: { code: '75056', nom: '' },
          type: 'voie',
          nomVoie: 'Rue',
        },
      },
      { data: { commune: { code: '75056', nom: 'Paris' }, type: 'numero' } },
      {
        data: {
          commune: { code: '75056', nom: 'Paris' },
          type: 'numero',
          numero: {},
          voie: { nomVoie: 'Rue' },
        },
      },
      { data: { commune: { code: '75056', nom: 'Paris' }, type: 'other' } },
    ])(
      'should return 503 for malformed primary data without coordinates: %p',
      async (result) => {
        jest.spyOn(httpService, 'get').mockReturnValue(of(result) as any);
        await expect(service.resolveIdAdresse(id)).rejects.toMatchObject({
          status: HttpStatus.SERVICE_UNAVAILABLE,
        });
        expect(httpService.get).toHaveBeenCalledTimes(1);
      },
    );

    it('should not accept the nearest address when its ID differs', async () => {
      const neighbor = feature();
      neighbor.properties.id = '75056_0001_00012';
      jest
        .spyOn(httpService, 'get')
        .mockReturnValueOnce(throwError(() => ({ response: { status: 503 } })))
        .mockReturnValueOnce(of(collection([neighbor])) as any);
      await expect(
        service.resolveIdAdresse(id, coordinates),
      ).rejects.toMatchObject({ status: HttpStatus.SERVICE_UNAVAILABLE });
    });

    it('should find the exact ID even when it is not the nearest result', async () => {
      const neighbor = feature();
      neighbor.properties.id = '75056_0001_00012';
      jest
        .spyOn(httpService, 'get')
        .mockReturnValueOnce(throwError(() => ({ response: { status: 503 } })))
        .mockReturnValueOnce(of(collection([neighbor, feature()])) as any);
      await expect(
        service.resolveIdAdresse(id, coordinates),
      ).resolves.toMatchObject({ commune: '75056' });
    });

    it.each([
      'geometry',
      'coordinates',
      'citycode',
      'city',
      'label',
      'type',
      'duplicate',
    ])('should reject malformed or ambiguous fallback %s', async (field) => {
      const invalid: any = feature();
      if (field === 'geometry') invalid.geometry.type = 'Polygon';
      else if (field === 'coordinates')
        invalid.geometry.coordinates = [Infinity, 48];
      else if (field !== 'duplicate')
        invalid.properties[field] = field === 'citycode' ? 'wrong' : '';
      jest
        .spyOn(httpService, 'get')
        .mockReturnValueOnce(throwError(() => ({ response: { status: 503 } })))
        .mockReturnValueOnce(
          of(
            collection(field === 'duplicate' ? [invalid, invalid] : [invalid]),
          ) as any,
        );
      await expect(
        service.resolveIdAdresse(id, coordinates),
      ).rejects.toMatchObject({ status: HttpStatus.SERVICE_UNAVAILABLE });
    });

    it('should support a locality with the exact selected ID', async () => {
      const locality = feature();
      locality.properties.id = '75056_0001';
      locality.properties.type = 'locality';
      jest
        .spyOn(httpService, 'get')
        .mockReturnValueOnce(throwError(() => ({ response: { status: 503 } })))
        .mockReturnValueOnce(of(collection([])) as any)
        .mockReturnValueOnce(of(collection([locality])) as any);
      await expect(
        service.resolveIdAdresse(locality.properties.id, coordinates),
      ).resolves.toMatchObject({ commune: '75056' });
      expect(httpService.get).toHaveBeenLastCalledWith(
        'https://data.geopf.fr/geocodage/reverse',
        expect.objectContaining({
          params: expect.objectContaining({ type: 'locality' }),
        }),
      );
    });

    it('should return an actionable 503 without leaking provider errors or user data', async () => {
      jest.spyOn(httpService, 'get').mockReturnValue(
        throwError(() => ({
          response: { status: 503 },
          message: 'private-address',
          config: { headers: { Authorization: 'secret' } },
        })),
      );
      await expect(
        service.resolveIdAdresse(id, coordinates),
      ).rejects.toMatchObject({
        status: HttpStatus.SERVICE_UNAVAILABLE,
        message: expect.stringContaining('sélectionnez un point sur la carte'),
      });
      const logs = JSON.stringify((service as any).logger.warn.mock.calls);
      expect(logs).not.toMatch(/private-address|secret|75056_0001_00010/);
      expect(logs).toContain('503');
    });

    it('should encode the ID as a single URL path component', async () => {
      jest
        .spyOn(httpService, 'get')
        .mockReturnValue(throwError(() => ({ response: { status: 404 } })));
      await expect(
        service.resolveIdAdresse('../other?token=value'),
      ).rejects.toMatchObject({ status: HttpStatus.BAD_REQUEST });
      expect(httpService.get).toHaveBeenCalledWith(
        'https://plateforme.adresse.data.gouv.fr/lookup/..%2Fother%3Ftoken%3Dvalue',
        expect.any(Object),
      );
    });
  });
});

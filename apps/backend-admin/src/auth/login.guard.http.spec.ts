import {
  Controller,
  Get,
  INestApplication,
  Logger,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import * as passport from 'passport';
import * as request from 'supertest';
import { LoginFailureFilter, LoginGuard } from './login.guard';

@Controller()
@UseFilters(LoginFailureFilter)
class TestLoginController {
  @Get('/login')
  @UseGuards(LoginGuard)
  login() {
    return 'connected';
  }
}

describe('ProConnect refusal over HTTP', () => {
  let app: INestApplication;
  let previous: any;
  beforeAll(async () => {
    previous = (passport as any)._strategy('oidc');
    class FailedLogin extends passport.Strategy {
      declare fail: (challenge: Error) => void;
      authenticate() {
        this.fail(new Error('authentication failed'));
      }
    }
    passport.use('oidc', new FailedLogin());
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          ignoreEnvFile: true,
          load: [() => ({ WEBSITE_URL: 'https://admin.example.test/' })],
        }),
      ],
      controllers: [TestLoginController],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });
  afterAll(async () => {
    passport.unuse('oidc');
    if (previous) passport.use('oidc', previous);
    jest.restoreAllMocks();
    await app?.close();
  });
  it('sends one redirect from the exception filter', () =>
    request(app.getHttpServer())
      .get('/login')
      .expect(303)
      .expect(
        'location',
        'https://admin.example.test/connexion?error=proconnect',
      ));
});

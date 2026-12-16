import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { NEVER, of, throwError } from 'rxjs';
import { MattermostError, MattermostService } from './mattermost.service';

describe('MattermostService', () => {
  const webhook = 'https://example.com/hooks/private-token';
  const post = jest.fn();
  const createService = (url = webhook) =>
    new MattermostService(
      { post } as unknown as HttpService,
      { get: () => url } as unknown as ConfigService,
    );
  const service = createService();
  const failure = (status: number, retryAfter?: string) =>
    throwError(() => ({
      message: `POST ${webhook} failed`,
      config: { url: webhook },
      response: { status, headers: { 'retry-after': retryAfter } },
    }));

  beforeEach(() => {
    jest.useFakeTimers();
    post.mockReset().mockReturnValue(of({ status: 200, data: 'ok' }));
  });

  afterEach(() => jest.useRealTimers());

  it('refuses to report success without a webhook', async () => {
    await expect(createService('').sendMessage('Bilan')).rejects.toMatchObject({
      kind: 'configuration',
    });
    expect(post).not.toHaveBeenCalled();
  });

  it('accepts a Mattermost acknowledgment and avoids following redirects', async () => {
    await service.sendMessage('Bilan');
    expect(post).toHaveBeenCalledWith(
      webhook,
      { text: 'Bilan' },
      { timeout: 5000, maxRedirects: 0 },
    );
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('retries a transient failure with the same payload', async () => {
    post.mockReturnValueOnce(failure(503));
    const sent = service.sendMessage('Bilan');
    await jest.advanceTimersByTimeAsync(999);
    expect(post).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);
    await sent;
    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[0]).toEqual(post.mock.calls[1]);
  });

  it('honours a short rate limit delay', async () => {
    post.mockReturnValueOnce(failure(429, '3'));
    const sent = service.sendMessage('Bilan');
    await jest.advanceTimersByTimeAsync(2999);
    expect(post).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);
    await sent;
    expect(post).toHaveBeenCalledTimes(2);
  });

  it('surfaces a persistent 503 after three attempts without leaking the webhook', async () => {
    post.mockReturnValue(failure(503));
    const result = service.sendMessage('Bilan').catch((e) => e);
    await jest.advanceTimersByTimeAsync(3000);
    const error = await result;
    expect(error).toBeInstanceOf(MattermostError);
    expect(error).toMatchObject({ kind: 'unconfirmed', statusCode: 503 });
    expect(String(error) + JSON.stringify(error)).not.toContain(
      'private-token',
    );
    expect(post).toHaveBeenCalledTimes(3);
  });

  it.each([
    failure(400),
    failure(403),
    failure(429, '120'),
    of({ status: 200, data: '<html>Login</html>' }),
    throwError(() => new Error(`connection lost: ${webhook}`)),
  ])(
    'stops on permanent errors, long delays and ambiguous acknowledgments (%#)',
    async (result) => {
      post.mockReturnValue(result);
      await expect(service.sendMessage('Bilan')).rejects.toBeInstanceOf(
        MattermostError,
      );
      expect(post).toHaveBeenCalledTimes(1);
    },
  );

  it('bounds a hanging request without replaying a potentially delivered message', async () => {
    post.mockReturnValue(NEVER);
    const failure = expect(service.sendMessage('Bilan')).rejects.toMatchObject({
      kind: 'unconfirmed',
    });
    await jest.advanceTimersByTimeAsync(5000);
    await failure;
    expect(post).toHaveBeenCalledTimes(1);
  });
});

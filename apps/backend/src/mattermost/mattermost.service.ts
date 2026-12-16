import { Injectable } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { firstValueFrom, timeout } from 'rxjs';

const ATTEMPT_TIMEOUT_MS = 5_000;
const RETRY_DELAYS_MS = [1_000, 2_000];

export class MattermostError extends Error {
  constructor(
    readonly kind: 'configuration' | 'unconfirmed',
    readonly statusCode?: number,
  ) {
    super(`Mattermost: ${kind}`);
    this.name = 'MattermostError';
  }
}

@Injectable()
export class MattermostService {
  private readonly webhookUrl: string;

  constructor(
    private readonly httpService: HttpService,
    configService: ConfigService,
  ) {
    this.webhookUrl = configService.get<string>('MATTERMOST_WEBHOOK_URL');
  }

  /** Le bilan ne doit jamais provoquer une nouvelle campagne d'e-mails. */
  async sendMessage(text: string): Promise<void> {
    if (!this.webhookUrl?.trim()) throw new MattermostError('configuration');

    for (let attempt = 0; ; attempt++) {
      try {
        const response = await firstValueFrom(
          this.httpService
            .post<string>(
              this.webhookUrl,
              { text },
              {
                timeout: ATTEMPT_TIMEOUT_MS,
                maxRedirects: 0,
              },
            )
            .pipe(timeout(ATTEMPT_TIMEOUT_MS)),
        );
        if (response.status === 200 && response.data?.trim() === 'ok') return;
        throw new MattermostError('unconfirmed', response.status);
      } catch (error) {
        if (error instanceof MattermostError) throw error;
        // Ne pas propager l'erreur Axios, qui contient l'URL secrète du webhook.
        const status = error?.response?.status;
        const failure = new MattermostError(
          'unconfirmed',
          Number.isInteger(status) && status >= 100 && status <= 599
            ? status
            : undefined,
        );
        // Un délai dépassé sans réponse laisse la publication incertaine.
        // Limiter les réessais aux refus temporaires et aux échecs de connexion.
        const retryable =
          [429, 500, 502, 503, 504].includes(status) ||
          ['EAI_AGAIN', 'ECONNREFUSED'].includes(error?.code);
        const delay = RETRY_DELAYS_MS[attempt];
        if (!retryable || delay === undefined) throw failure;

        const retryAfter = error?.response?.headers?.['retry-after'];
        const wait =
          retryAfter == null
            ? delay
            : Math.max(delay, Number(retryAfter) * 1000);
        if (!Number.isFinite(wait) || wait > ATTEMPT_TIMEOUT_MS) throw failure;
        await new Promise((resolve) => setTimeout(resolve, wait));
      }
    }
  }
}

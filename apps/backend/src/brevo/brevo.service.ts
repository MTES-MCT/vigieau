import { Injectable } from '@nestjs/common';
import { BrevoClient } from '@getbrevo/brevo';
import { JwtService } from '@nestjs/jwt';
import { CommunesService } from '../communes/communes.service';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';

export class SituationMailError extends Error {
  constructor(
    readonly kind:
      | 'disabled'
      | 'redirected'
      | 'configuration'
      | 'invalid'
      | 'rejected'
      | 'uncertain',
    readonly statusCode?: number,
  ) {
    super(`Situation email: ${kind}`);
    this.name = 'SituationMailError';
  }
}

@Injectable()
export class BrevoService {
  private readonly brevoClient?: BrevoClient;

  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly communesService: CommunesService,
  ) {
    const apiKey = this.configService.get<string>('BREVO_API_KEY');

    if (apiKey) {
      this.brevoClient = new BrevoClient({
        apiKey,
        maxRetries: 0,
      });
    }
  }

  /**
   * Envoie une mise à jour de situation par email via Brevo.
   * Seul un identifiant Brevo confirme l'acceptation pour l'abonné.
   *
   * @param email Adresse email du destinataire.
   * @param niveauGraviteAep Niveau de gravité pour l'eau potable.
   * @param changementAep Indique si le niveau AEP a changé.
   * @param niveauGraviteSup Niveau de gravité pour les eaux superficielles.
   * @param changementSup Indique si le niveau des eaux superficielles a changé.
   * @param niveauGraviteSou Niveau de gravité pour les eaux souterraines.
   * @param changementSou Indique si le niveau des eaux souterraines a changé.
   * @param codeCommune Code INSEE de la commune.
   * @param libelleLocalisation Libellé de localisation pour l'adresse.
   * @param profil Profil utilisateur pour personnaliser l'URL de restriction.
   * @param idempotencyKey UUID à conserver en cas de reprise du même envoi.
   */
  async sendSituationUpdate(
    email: string,
    niveauGraviteAep: string,
    changementAep: boolean,
    niveauGraviteSup: string,
    changementSup: boolean,
    niveauGraviteSou: string,
    changementSou: boolean,
    codeCommune: string,
    libelleLocalisation: string,
    profil: string,
    coordinates?: { lon: number | string; lat: number | string },
    idempotencyKey: string = randomUUID(),
  ): Promise<{ messageId: string }> {
    const isEmailEnabled =
      this.configService.get<string>('EMAIL_NOTIFICATIONS_ENABLED') === '1';
    if (!isEmailEnabled) {
      throw new SituationMailError('disabled');
    }
    // Une redirection ne doit ni exposer le lien personnel ni valider l'envoi.
    if (this.configService.get<string>('EMAIL_NOTIFICATIONS_DEV_RECIPIENT')) {
      throw new SituationMailError('redirected');
    }
    if (!this.brevoClient) throw new SituationMailError('configuration');

    let params: Record<string, unknown>;
    try {
      const restrictionUrl = new URL(
        '/situation',
        this.configService.get<string>('WEBSITE_URL'),
      );
      restrictionUrl.searchParams.set('profil', profil);
      restrictionUrl.searchParams.set('adresse', libelleLocalisation);
      if (coordinates) {
        const [lon, lat] = [coordinates.lon, coordinates.lat].map((value) =>
          typeof value === 'string' &&
          /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(value.trim())
            ? Number(value)
            : value,
        );
        if (
          typeof lon !== 'number' ||
          typeof lat !== 'number' ||
          !Number.isFinite(lon) ||
          !Number.isFinite(lat) ||
          Math.abs(lon) > 180 ||
          Math.abs(lat) > 90
        ) {
          throw new SituationMailError('invalid');
        }
        restrictionUrl.searchParams.set('lon', String(lon));
        restrictionUrl.searchParams.set('lat', String(lat));
        if (codeCommune)
          restrictionUrl.searchParams.set('commune', codeCommune);
      }

      params = {
        address: libelleLocalisation,
        city:
          this.communesService.getCommune(codeCommune)?.nom ||
          libelleLocalisation,
        unsubscribeUrl: this.computeUnsubscribeUrl(email),
        niveauGraviteAep: this.getniveauGraviteFr(niveauGraviteAep),
        changementAep: changementAep && niveauGraviteAep !== 'indisponible',
        niveauGraviteSup: this.getniveauGraviteFr(niveauGraviteSup),
        changementSup: changementSup && niveauGraviteSup !== 'indisponible',
        niveauGraviteSou: this.getniveauGraviteFr(niveauGraviteSou),
        changementSou: changementSou && niveauGraviteSou !== 'indisponible',
        restrictionUrl: restrictionUrl.toString(),
      };
    } catch (error) {
      if (error instanceof SituationMailError) throw error;
      throw new SituationMailError('configuration');
    }

    try {
      const response =
        await this.brevoClient.transactionalEmails.sendTransacEmail(
          {
            templateId: this.getTemplateId(
              niveauGraviteAep,
              niveauGraviteSup,
              niveauGraviteSou,
            ),
            to: [{ email }],
            headers: { idempotencyKey },
            params,
          },
          { timeoutInSeconds: 10 },
        );
      if (
        typeof response?.messageId === 'string' &&
        response.messageId.trim()
      ) {
        return { messageId: response.messageId };
      }
    } catch (error) {
      // Le corps des erreurs Brevo peut contenir des données personnelles.
      // Un doublon peut signifier que la première requête a déjà été acceptée.
      const status = error?.statusCode;
      if (Number.isInteger(status) && status >= 400 && status <= 599) {
        const rejected =
          status < 500 &&
          status !== 408 &&
          status !== 409 &&
          error?.body?.code !== 'duplicate_parameter';
        throw new SituationMailError(
          rejected ? 'rejected' : 'uncertain',
          status,
        );
      }
    }
    throw new SituationMailError('uncertain');
  }

  /**
   * Détermine l'ID du template à utiliser pour l'email en fonction des niveaux de gravité.
   *
   * @param niveauGraviteAep Niveau de gravité pour l'eau potable.
   * @param niveauGraviteSup Niveau de gravité pour les eaux superficielles.
   * @param niveauGraviteSou Niveau de gravité pour les eaux souterraines.
   * @returns ID du template à utiliser (32 pour "pas de restrictions", 65 sinon).
   */
  getTemplateId(niveauGraviteAep, niveauGraviteSup, niveauGraviteSou) {
    if (
      niveauGraviteAep === 'pas_restriction' &&
      niveauGraviteSup === 'pas_restriction' &&
      niveauGraviteSou === 'pas_restriction'
    ) {
      return 32;
    }

    return 65;
  }

  /**
   * Traduit un niveau de gravité en une description lisible en français.
   *
   * @param niveauGravite Niveau de gravité (ex: "vigilance", "alerte").
   * @returns Traduction française du niveau de gravité.
   */
  getniveauGraviteFr(niveauGravite: string): string {
    const graviteMapping = {
      pas_restriction: 'pas de restrictions',
      vigilance: 'vigilance',
      alerte: 'alerte',
      alerte_renforcee: 'alerte renforcée',
      crise: 'crise',
      // Le modèle 65 formule le niveau inchangé sous la forme « est en … ».
      indisponible: 'situation indéterminée (données indisponibles)',
    };

    if (!Object.prototype.hasOwnProperty.call(graviteMapping, niveauGravite)) {
      throw new SituationMailError('invalid');
    }
    return graviteMapping[niveauGravite];
  }

  /**
   * Génère un lien de désinscription contenant un token JWT sécurisé.
   *
   * @param email Adresse email pour laquelle le lien de désinscription est généré.
   * @returns URL de désinscription avec le token JWT.
   */
  computeUnsubscribeUrl(email: string): string {
    const token = this.jwtService.sign(
      { email },
      {
        secret: this.configService.get<string>('JWT_SECRET'),
        expiresIn: '7d',
      },
    );
    return `${this.configService.get<string>('WEBSITE_URL')}/abonnements?token=${token}`;
  }

  /** Sends a fresh management link without creating or changing subscriptions. */
  async sendManagementLink(email: string) {
    if (!this.brevoClient) {
      if (this.configService.get<string>('NODE_ENV') === 'production') {
        throw new Error('BREVO_API_KEY is required');
      }
      return;
    }

    // Reuse the verified sender of the subscription confirmation template.
    const template = await this.brevoClient.transactionalEmails.getSmtpTemplate(
      {
        templateId: 29,
      },
    );
    if (!template.sender?.email) {
      throw new Error('Subscription email sender is unavailable');
    }
    const url = this.computeUnsubscribeUrl(email);
    const escapedUrl = url.replace(
      /[&<>"']/g,
      (character) =>
        ({
          '&': '&amp;',
          '<': '&lt;',
          '>': '&gt;',
          '"': '&quot;',
          "'": '&#39;',
        })[character],
    );

    return this.brevoClient.transactionalEmails.sendTransacEmail({
      sender: { email: template.sender.email, name: template.sender.name },
      ...(template.replyTo ? { replyTo: { email: template.replyTo } } : {}),
      to: [{ email }],
      subject: 'Gérer vos abonnements aux alertes VigiEau',
      htmlContent: `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Vos abonnements VigiEau</title></head><body>
<h1>Gérer vos abonnements aux alertes VigiEau</h1>
<p>Vous avez demandé un nouveau lien pour consulter vos abonnements ou vous désabonner.</p>
<p><a href="${escapedUrl}">Gérer mes abonnements</a></p>
<p>Ce lien personnel est valable 7 jours. Ne le partagez pas.</p>
<p>Si vous n’êtes pas à l’origine de cette demande, vous pouvez ignorer ce message. Vos abonnements restent inchangés.</p>
</body></html>`,
      textContent: `Vous avez demandé un nouveau lien pour gérer vos abonnements aux alertes VigiEau.\n\nGérer mes abonnements : ${url}\n\nCe lien personnel est valable 7 jours. Ne le partagez pas.\n\nSi vous n’êtes pas à l’origine de cette demande, vous pouvez ignorer ce message. Vos abonnements restent inchangés.`,
    });
  }

  /**
   * Envoie un email transactionnel via Brevo.
   *
   * @param templateId ID du template à utiliser.
   * @param to Adresse email du destinataire.
   * @param params Paramètres dynamiques à injecter dans le template.
   */
  sendMail(templateId: number, to: string, params: Record<string, unknown>) {
    if (!this.brevoClient) {
      if (this.configService.get<string>('NODE_ENV') === 'production') {
        throw new Error('BREVO_API_KEY is required');
      } else {
        return;
      }
    }

    return this.brevoClient.transactionalEmails.sendTransacEmail({
      templateId,
      to: [{ email: to }],
      params,
    });
  }
}

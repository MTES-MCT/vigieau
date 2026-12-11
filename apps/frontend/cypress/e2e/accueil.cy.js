/* global beforeEach, cy, describe, expect, it */

function stubHomeMap() {
  cy.intercept('GET', '**/zones/publication', {
    statusCode: 503,
    body: { message: 'Publication indisponible pendant le test' },
  });
  cy.intercept(
    'GET',
    'https://openmaptiles.data.gouv.fr/styles/osm-bright/style.json',
    { statusCode: 200, body: { version: 8, sources: {}, layers: [] } },
  );
  cy.intercept('HEAD', '**/*.pmtiles*', { statusCode: 503, body: '' });
}

describe('Test de la home page', () => {
  beforeEach(() => {
    stubHomeMap();
    cy.visit('/');
  });

  it(`Nous devons bien arriver sur la page d'accueil`, () => {
    cy.visit('/');
    cy.location('pathname').should('equal', '/');
  });

  it(`La page doit s'afficher correctement`, () => {
    cy.get('body .fr-header').should('exist');
    cy.get('body .presentation').should('exist');
    cy.get('body .gestes').should('exist');
    cy.get('body .liens').should('exist');
    cy.get('body .faq').should('exist');
    cy.get('body .fr-footer').should('exist');
    cy.get('header .fr-logo, footer .fr-logo').should(($logos) => {
      expect($logos).to.have.length(2);
      for (const logo of $logos) {
        expect(Array.from(logo.childNodes, node => node.textContent.trim()).filter(Boolean)).to.deep.equal([
          'Ministère',
          'de la Transition',
          'écologique,',
          'de la Biodiversité',
          'et des Négociations',
          'internationales',
          'sur le climat et la nature',
        ]);
      }
    });
  });

  describe(`Header`, () => {
    it(`Le header doit s'afficher correctement`, () => {
      cy.get('body .fr-header').should('exist');
      cy.get('.fr-header__service-title').invoke('text').then(text => {
        expect(text.trim()).to.equal('VigiEau');
      });
      cy.get('.fr-header__operator').should('not.exist');
    });
  });

  describe(`Footer`, () => {
    it(`Le footer doit s'afficher correctement`, () => {
      cy.get('body .fr-footer').should('exist');
      cy.get('.fr-footer img[src="/logo_vigie_eau.svg"]').should('not.exist');
      cy.get('.fr-footer__content-list a').should(($links) => {
        expect([...$links].map(link => link.getAttribute('href'))).to.deep.equal([
          'https://legifrance.gouv.fr',
          'https://info.gouv.fr',
          'https://service-public.gouv.fr',
          'https://data.gouv.fr',
        ]);
      });
      cy.get('body .fr-footer .fr-footer__bottom-list')
        .find('li')
        .should('have.length', 4);
    });

    it(`On doit pouvoir accéder aux pages légales depuis le footer`, () => {
      const legalRoutes = [
        '/accessibilite',
        '/mentions-legales',
        '/donnees-personnelles',
        '/cookies',
      ];

      for (const route of legalRoutes) {
        cy.get(`body .fr-footer a[href="${route}"]`).click();
        cy.location('pathname').should('equal', route);
      }
    });
  });

  describe(`Bloc présentation`, () => {
    it(`Le bloc présentation doit s'afficher correctement`, () => {
      cy.get('body .presentation #main-search-profile').should('exist');
      cy.get('body .presentation #main-search-water-type').should('exist');
      cy.get('body .presentation #main-search-address').should('exist');
      cy.get('body .presentation [data-cy=MainRestrictionSearchSubmit]')
        .should('exist');
    });
  });
});

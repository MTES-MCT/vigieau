/* global cy, describe, it, expect */

const informationPages = [
  ['/mentions-legales', 'Mentions légales'],
  ['/donnees-personnelles', 'Politique de confidentialité'],
  ['/cookies', 'Cookies et stockage local'],
  ['/accessibilite', 'Déclaration d’accessibilité'],
];
const institutionalDomains = ['legifrance.gouv.fr', 'info.gouv.fr', 'service-public.gouv.fr', 'data.gouv.fr'];

function mockUser(role) {
  cy.intercept('GET', '**/api/**', []);
  cy.intercept('GET', '**/api/zone-alerte/date', '2026-12-01');
  cy.intercept('GET', '**/api/user/me', role ? { role, email: 'agent@example.test', roleDepartements: ['33'] } : { statusCode: 401 });
  cy.intercept('GET', '**/api/user/dev', []);
}

describe('Identité et navigation de VigiEau Admin', () => {
  it('donne accès aux informations du pied de page depuis la connexion et en accès direct sans session', () => {
    mockUser();
    cy.visit('/connexion');
    cy.contains('h1', 'Connexion à VigiEau Admin').should('be.visible');
    cy.get('header .fr-header__service-title').invoke('text').then(text => {
      expect(text.trim()).to.equal('VigiEau Admin');
    });
    cy.get('header .fr-logo, footer .fr-logo').should(($logos) => {
      expect($logos).to.have.length(2);
      for (const logo of $logos) {
        expect(Array.from(logo.childNodes, (node) => node.textContent.trim()).filter(Boolean)).to.deep.equal([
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
    for (const domain of institutionalDomains) {
      cy.get(`footer a[href="https://${domain}"]`).should('be.visible');
    }
    for (const [path, heading] of informationPages) {
      cy.get(`footer a[href="${path}"]`).click();
      cy.location('pathname').should('equal', path);
      cy.contains('h1', heading).should('be.visible');
      cy.reload();
      cy.contains('h1', heading).should('be.visible');
      if (path === '/accessibilite') {
        cy.get('main a[href^="tel:"]').should('not.exist');
        cy.contains('h2', 'Amélioration et contact').nextUntil('h2').invoke('text')
          .should('contain', 'E-mail')
          .and('not.match', /téléphone|(?:0|\+33\s?)[1-9](?:[\s.-]?\d{2}){4}/i);
      }
      cy.get('header a[href="/arrete-restriction"]').should('not.exist');
    }
    cy.visit('/journal-activite');
    cy.location('pathname').should('equal', '/connexion');
  });

  for (const role of ['departement', 'mte']) {
    it(`conserve l’accès aux arrêtés, au compte et aux fonctions du rôle ${role} sur ordinateur et mobile`, () => {
      mockUser(role);
      cy.viewport(1280, 900);
      cy.visit('/cookies');
      cy.get('header .fr-header__tools-links').within(() => {
        cy.get('a[href="/arrete-cadre"]').should('be.visible');
        cy.get('a[href="/arrete-restriction"]').should('be.visible');
        cy.get('a[href="/journal-activite"]').should(role === 'mte' ? 'be.visible' : 'not.exist');
        cy.contains('Mon compte').click();
      });
      cy.get('#account-menu-list').contains('Mon département').should('be.visible');
      cy.get('body').type('{esc}');
      cy.viewport(375, 812);
      cy.get('#button-menu').click();
      cy.get('#header-navigation .fr-nav').within(() => {
        cy.get('a[href="/arrete-cadre"]').should('be.visible');
        cy.get('a[href="/journal-activite"]').should(role === 'mte' ? 'be.visible' : 'not.exist');
        cy.contains('button', 'Mon compte').click();
        cy.contains('a[href="/mon-departement"]', 'Mon département').should('be.visible');
        cy.contains('Déconnexion').should('be.visible');
      });
    });
  }
});

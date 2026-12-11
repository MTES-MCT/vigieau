/* global Cypress, cy, describe, it, expect */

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

function expectLabelsInsideControls($controls) {
  for (const control of $controls) {
    const doc = control.ownerDocument;
    const rect = control.getBoundingClientRect();
    const range = doc.createRange();
    range.selectNodeContents(control);
    const glyphs = range.getBoundingClientRect();
    const label = control.textContent.trim();
    expect(glyphs.width, label).to.be.greaterThan(0);
    expect(glyphs.left, label).to.be.at.least(Math.max(0, rect.left) - 1);
    expect(glyphs.right, label).to.be.at.most(Math.min(doc.documentElement.clientWidth, rect.right) + 1);
    expect(glyphs.top, label).to.be.at.least(rect.top - 1);
    expect(glyphs.bottom, label).to.be.at.most(rect.bottom + 1);
  }
}

function expectMinistryTextFits() {
  cy.get('header .fr-header__brand-top .fr-logo').should(($logo) => {
    const logo = $logo[0];
    const label = [...logo.childNodes].find(node => node.textContent.trim() === 'sur le climat et la nature');
    expect(label).to.be.instanceOf(logo.ownerDocument.defaultView.Text);
    const range = logo.ownerDocument.createRange();
    range.selectNodeContents(label);
    const glyphs = range.getBoundingClientRect();
    const box = logo.closest('.fr-header__brand-top').getBoundingClientRect();
    expect(glyphs.width).to.be.greaterThan(0);
    expect(glyphs.left).to.be.at.least(box.left - 1);
    expect(glyphs.right).to.be.at.most(box.right + 1);
    expect(glyphs.bottom).to.be.at.most(box.bottom + 1);
  });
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
    it(`affiche les liens du rôle ${role} sans tronquer les libellés, sur ordinateur et mobile`, () => {
      mockUser(role);
      cy.visit('/cookies');
      const nav = 'header nav[aria-label="Navigation principale"]';
      const account = `${nav} button[aria-controls="account-menu-list"]`;
      for (const width of [992, 1024, 1280, 1440]) {
        cy.viewport(width, 900);
        expectMinistryTextFits();
        cy.get(nav).should('be.visible').should(($nav) => {
          const brand = $nav[0].ownerDocument.querySelector('.fr-header__brand').getBoundingClientRect();
          expect($nav[0].getBoundingClientRect().top).to.be.at.least(brand.bottom - 1);
        });
        cy.get(`${nav} a[href="/arrete-cadre"]`).should('be.visible');
        cy.get(`${nav} a[href="/arrete-restriction"]`).should('be.visible');
        cy.get(`${nav} a[href="/journal-activite"]`).should(role === 'mte' ? 'be.visible' : 'not.exist');
        cy.get(`${nav} .fr-nav__item > .fr-nav__link, ${account}`).should(expectLabelsInsideControls);
        cy.get(account).should(($button) => {
          const right = $button[0].getBoundingClientRect().right;
          const navRight = $button[0].closest('nav').getBoundingClientRect().right;
          expect(right).to.be.closeTo(navRight, 1);
        });
      }

      cy.get(account).focus().should('be.focused').type('{enter}');
      cy.get(account).should('have.attr', 'aria-expanded', 'true');
      cy.press(Cypress.Keyboard.Keys.TAB);
      cy.focused().should('have.attr', 'href', '/arrete-municipal');
      cy.press(Cypress.Keyboard.Keys.ESC);
      cy.get(account).should('be.focused').and('have.attr', 'aria-expanded', 'false');

      for (const width of [320, 375]) {
        cy.viewport(width, 812);
        expectMinistryTextFits();
        cy.get('#button-menu').click();
        cy.get('#header-navigation .fr-nav').within(() => {
          cy.get('a[href="/arrete-cadre"]').should('be.visible');
          cy.get('a[href="/journal-activite"]').should(role === 'mte' ? 'be.visible' : 'not.exist');
          cy.contains('button', 'Mon compte').click();
          cy.contains('a[href="/mon-departement"]', 'Mon département').should('be.visible');
          cy.get('#account-menu-list .fr-nav__link').should(expectLabelsInsideControls);
        });
        cy.contains('#account-menu-list button', "Paramètres d'affichage").click();
        cy.contains('dialog h1, dialog h2', "Paramètres d'affichage").should('be.visible');
        cy.contains('dialog button', 'Annuler').click();
        cy.get('#header-navigation').should('not.be.visible');
      }

      cy.intercept('GET', '**/api/auth/logout', { statusCode: 200, body: 'Session fermée' }).as('logout');
      cy.get('#button-menu').click();
      cy.get(account).click();
      cy.contains('#account-menu-list button', 'Déconnexion').click();
      cy.wait('@logout');
    });
  }
});

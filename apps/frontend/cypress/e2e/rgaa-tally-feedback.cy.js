/* global cy, describe, it */

const addressFeature = {
  type: 'Feature',
  geometry: { coordinates: [2.308, 48.85] },
  properties: {
    id: '75107_8240_00020',
    type: 'housenumber',
    label: '20 Avenue de Ségur 75007 Paris',
    postcode: '75007',
    citycode: '75107',
    context: '75, Paris, Île-de-France',
  },
};

const validZonePublication = {
  id: '29959a00-0000-4000-8000-000000000000',
  revision: '42',
  pmtilesUrl: 'https://example.test/zones/42.pmtiles',
  pmtilesChecksum: 'a'.repeat(64),
};

function visitSituation() {
  cy.intercept({ method: 'GET', pathname: /\/search\/?$/, query: { q: '*' } }, {
    statusCode: 200,
    body: {
      type: 'FeatureCollection',
      features: [addressFeature],
    },
  });
  cy.intercept('GET', '**/zones/publication', {
    statusCode: 200,
    body: validZonePublication,
  });
  cy.intercept('GET', '**/zones?*', {
    statusCode: 200,
    body: [],
  });
  cy.visit(
    '/situation?adresse=20+Avenue+de+Segur+75007+Paris&profil=particulier',
  );
  cy.location('pathname').should('equal', '/situation');
}

describe('Formulaire Tally en contexte intégré', () => {
  // Cypress embeds the application in an iframe, exactly like a partner site.
  for (const width of [320, 1280]) {
    it(`garde le formulaire tiers inactif dans une iframe à ${width} px`, () => {
      cy.viewport(width, 800);
      cy.intercept('GET', 'https://tally.so/embed/*', { body: '' }).as('form');
      visitSituation();
      if (width === 320) cy.get('#button-menu').click();
      cy.get('[data-cy="OpenFeedbackForm"]:visible').focus().type('{enter}');
      cy.get('iframe[src*="tally.so"],script[src*="tally.so"],dialog#feedback-form-dialog[open]').should('not.exist');
      cy.get('@form.all').should('have.length', 0);
    });
  }
});

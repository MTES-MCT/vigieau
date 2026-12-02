Cypress.Commands.add('searchAddress', () => {
  cy.intercept({
    method: 'GET',
    pathname: '**/search',
    query: { index: 'address' },
  }).as('addressSearch');
  cy.get('[data-cy=AddressSearchInput]').should('exist');
  cy.get('[data-cy=AddressSearchInput] input').clear();
  cy.get('[data-cy=AddressSearchInput] input').type('13012');
  cy.wait('@addressSearch').its('response.statusCode').should('equal', 200);
  cy.get('[data-cy=AddressSearchInput] ul').find('li').first().click();
  cy.wait(200);
});
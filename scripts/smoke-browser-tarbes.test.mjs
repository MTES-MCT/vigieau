import assert from "node:assert/strict";
import test from "node:test";
import {
  buildTarbesSituationExpectations,
  isTarbesZoneLookupUrl,
  parseTarbesCheckMode,
  resolveTarbesLookupOutcome,
} from "./smoke-browser-tarbes.mjs";

const v1Url = "https://example.test/api/zones?commune=65440";
const v2Url = "https://example.test/api/zones/v2/?commune=65440";
const availability = {
  AEP: { status: "confirmed_none" },
  SUP: { status: "available" },
  SOU: { status: "unavailable" },
};

test("Tarbes browser smoke defaults to adaptive mode", () => {
  assert.equal(parseTarbesCheckMode(undefined), "adaptive");
  assert.equal(parseTarbesCheckMode(""), "adaptive");
  assert.equal(parseTarbesCheckMode(" adaptive "), "adaptive");
});

test("Tarbes browser smoke preserves strict and skip modes", () => {
  assert.equal(parseTarbesCheckMode("strict"), "strict");
  assert.equal(parseTarbesCheckMode("skip"), "skip");
  assert.throws(
    () => parseTarbesCheckMode("permissive"),
    /must be adaptive, strict, or skip/,
  );
});

test("adaptive mode accepts precision and situation responses", () => {
  assert.equal(resolveTarbesLookupOutcome("adaptive", 409), "precision");
  assert.equal(resolveTarbesLookupOutcome("adaptive", 200), "situation");
  assert.throws(
    () => resolveTarbesLookupOutcome("adaptive", 500),
    /lookup returned 500/,
  );
});

test("strict mode still requires a precision response", () => {
  assert.equal(resolveTarbesLookupOutcome("strict", 409), "precision");
  assert.throws(
    () => resolveTarbesLookupOutcome("strict", 200),
    /lookup returned 200/,
  );
});

test("skip mode cannot execute the Tarbes lookup", () => {
  assert.throws(
    () => resolveTarbesLookupOutcome("skip", 409),
    /cannot run in skip mode/,
  );
});

test("recognizes legacy and versioned Tarbes zone lookup URLs", () => {
  for (const path of [
    "/zones?commune=65440",
    "/api/zones?commune=65440",
    "/zones/v2?commune=65440&publicationId=publication-id",
    "/api/zones/v2/?publicationId=publication-id&commune=65440",
  ]) {
    assert.equal(isTarbesZoneLookupUrl(`https://example.test${path}`), true);
  }
  assert.equal(
    isTarbesZoneLookupUrl("https://example.test/api/zones/v2?commune=75056"),
    false,
  );
  assert.equal(
    isTarbesZoneLookupUrl(
      "https://example.test/api/zones/departement/65?commune=65440",
    ),
    false,
  );
});

test("builds dynamic render expectations for every water type", () => {
  assert.deepEqual(
    buildTarbesSituationExpectations(
      [
        {
          id: 3,
          nom: "Zone AEP vigilance",
          type: "AEP",
          niveauGravite: "vigilance",
        },
        {
          id: "2",
          nom: "  Zone AEP crise  ",
          type: "AEP",
          niveauGravite: "crise",
        },
        {
          id: 4,
          nom: "Zone SUP",
          type: "SUP",
          niveauGravite: null,
        },
      ],
      v1Url,
    ),
    [
      {
        type: "AEP",
        heading: "restricted",
        zones: [
          {
            id: "2",
            name: "Zone AEP crise",
            type: "AEP",
            severityRank: 4,
          },
          {
            id: "3",
            name: "Zone AEP vigilance",
            type: "AEP",
            severityRank: 1,
          },
        ],
      },
      {
        type: "SUP",
        heading: "restricted",
        zones: [
          {
            id: "4",
            name: "Zone SUP",
            type: "SUP",
            severityRank: 0,
          },
        ],
      },
      { type: "SOU", zones: [], heading: "unavailable" },
    ],
  );
});

test("v2 distinguishes confirmed absence, active restrictions and missing data by resource", () => {
  const zones = [{ id: 1, type: "SUP", niveauGravite: "vigilance" }];
  const expectations = buildTarbesSituationExpectations(
    { zones, availability },
    v2Url,
  );
  assert.deepEqual(
    expectations.map(({ heading }) => heading),
    ["confirmed_none", "restricted", "unavailable"],
  );
  assert.equal(expectations[1].zones[0].severityRank, 1);
});

test("v2 handles the live empty result and a municipal-only order", () => {
  const allClear = Object.fromEntries(
    ["AEP", "SUP", "SOU"].map((type) => [type, { status: "confirmed_none" }]),
  );
  const empty = buildTarbesSituationExpectations(
    { zones: [], availability: allClear },
    v2Url,
  );
  assert.deepEqual(
    empty.map(({ heading }) => heading),
    Array(3).fill("confirmed_none"),
  );
  const zones = [
    {
      id: null,
      type: "SUP",
      arreteMunicipalCheminFichier: "https://example.test/arrete.pdf",
    },
  ];
  assert.equal(
    buildTarbesSituationExpectations({ zones, availability }, v2Url)[1].heading,
    "municipal",
  );
});

test("rejects incomplete or invalid v2 envelopes", () => {
  for (const payload of [
    [],
    { zones: null, availability },
    { zones: [] },
    {
      zones: [],
      availability: { ...availability, SOU: { status: "unexpected" } },
    },
  ]) {
    assert.throws(
      () => buildTarbesSituationExpectations(payload, v2Url),
      /list of zones|availability/,
    );
  }
});

test("rejects malformed Tarbes situation payloads", () => {
  assert.throws(
    () => buildTarbesSituationExpectations({ zones: [] }, v1Url),
    /list of zones/,
  );
  assert.throws(
    () =>
      buildTarbesSituationExpectations(
        [{ id: 1, type: "UNKNOWN", niveauGravite: null }],
        v1Url,
      ),
    /unsupported water type/,
  );
  assert.throws(
    () =>
      buildTarbesSituationExpectations(
        [{ id: 1, type: "AEP", niveauGravite: "catastrophe" }],
        v1Url,
      ),
    /unsupported severity/,
  );
});

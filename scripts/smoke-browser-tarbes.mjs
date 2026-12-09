import assert from "node:assert/strict";

const tarbesCheckModes = ["adaptive", "strict", "skip"];
const tarbesWaterTypes = ["AEP", "SUP", "SOU"];
const tarbesSeverityRanks = new Map([
  [null, 0],
  [undefined, 0],
  ["vigilance", 1],
  ["alerte", 2],
  ["alerte_renforcee", 3],
  ["crise", 4],
]);

export function parseTarbesCheckMode(value) {
  const mode = value?.trim() || "adaptive";
  assert.ok(
    tarbesCheckModes.includes(mode),
    "VIGIEAU_BROWSER_TARBES_MODE must be adaptive, strict, or skip",
  );
  return mode;
}

export function resolveTarbesLookupOutcome(mode, status) {
  assert.notEqual(mode, "skip", "Tarbes lookup cannot run in skip mode");
  if (mode === "strict") {
    assert.equal(status, 409, `Tarbes municipality lookup returned ${status}`);
    return "precision";
  }

  assert.equal(mode, "adaptive", `Unsupported Tarbes check mode: ${mode}`);
  assert.ok(
    [200, 409].includes(status),
    `Tarbes municipality lookup returned ${status}`,
  );
  return status === 409 ? "precision" : "situation";
}

export function isTarbesZoneLookupUrl(value) {
  const url = new URL(value);
  return (
    /^\/(?:api\/)?zones(?:\/v2)?\/?$/.test(url.pathname) &&
    url.searchParams.get("commune") === "65440"
  );
}

export function buildTarbesSituationExpectations(payload, lookupUrl) {
  const versioned = new URL(lookupUrl).pathname
    .replace(/\/$/, "")
    .endsWith("/v2");
  const rawZones = versioned ? payload?.zones : payload;
  assert.ok(
    Array.isArray(rawZones),
    "The Tarbes response must contain a list of zones",
  );

  const zones = rawZones.map((zone) => {
    assert.ok(
      zone && typeof zone === "object",
      "Tarbes returned an invalid zone",
    );
    assert.ok(
      tarbesWaterTypes.includes(zone.type),
      `Tarbes returned an unsupported water type: ${zone.type}`,
    );
    const municipalOrder =
      typeof zone.arreteMunicipalCheminFichier === "string" &&
      zone.arreteMunicipalCheminFichier.length > 0;
    assert.ok(
      typeof zone.id === "string" ||
        Number.isInteger(zone.id) ||
        (zone.id === null && municipalOrder),
      "Tarbes returned a zone without an identifier",
    );
    assert.ok(
      tarbesSeverityRanks.has(zone.niveauGravite),
      `Tarbes returned an unsupported severity: ${zone.niveauGravite}`,
    );
    return {
      id: zone.id === null ? null : String(zone.id),
      ...(municipalOrder ? { municipalOrder } : {}),
      name:
        typeof zone.nom === "string"
          ? zone.nom.replace(/\s+/g, " ").trim()
          : "",
      type: zone.type,
      severityRank: tarbesSeverityRanks.get(zone.niveauGravite),
    };
  });

  return tarbesWaterTypes.map((type) => {
    const matches = zones
      .filter((zone) => zone.type === type)
      .sort((left, right) => right.severityRank - left.severityRank);
    const selected = matches[0];
    const status = versioned
      ? payload.availability?.[type]?.status
      : selected
        ? "available"
        : "unavailable";
    assert.ok(
      ["available", "confirmed_none", "unavailable"].includes(status),
      `Missing or invalid Tarbes availability for ${type}: ${status}`,
    );

    let heading = "unavailable";
    if (selected?.municipalOrder && selected.id === null) {
      heading = "municipal";
    } else if (
      selected &&
      (status !== "unavailable" || selected.municipalOrder)
    ) {
      heading = "restricted";
    } else if (status === "confirmed_none") {
      heading = "confirmed_none";
    }
    return { type, zones: matches, heading };
  });
}

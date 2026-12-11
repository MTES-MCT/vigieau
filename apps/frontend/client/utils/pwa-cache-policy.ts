export const pwaNetworkOnlyPattern =
  /(?:^https?:\/\/api\.|\/api(?:\/|$)|\/zones\/publication(?:\/|$|\?)|\/manifest\.webmanifest(?:$|\?)|\/historic-backfill-manifest\.json(?:$|\?)|\.pmtiles(?:$|\?))/;

export const pwaNavigationFallbackDenylist = [
  /^\/(?:emails(?:\/smgc)?(?:\/index\.html|\/)?|emails_popcorn\.png|logo_grand_chambery\.svg|logo_smgc_veolia\.png)(?:\?|$)/,
  /^\/api(?:\/|$)/,
  /^\/zones\/publication(?:\/|$)/,
  /\/historic-backfill-manifest\.json(?:$|\?)/,
  /\.pmtiles(?:$|\?)/,
  /\.[^/]+$/,
];

export function isPwaNetworkOnlyUrl(url: string | URL): boolean {
  return pwaNetworkOnlyPattern.test(String(url));
}

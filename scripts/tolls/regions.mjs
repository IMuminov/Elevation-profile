// Output regions (plan §1 item 8). Each adapter names one; a route downloads only the region files its bounding
// box overlaps. Keep every file under about 300 KiB gzipped (the build warns above that).
export const REGIONS = {
  northeast: ['NY', 'CT', 'RI', 'MA', 'VT', 'NH', 'ME'],
  midatlantic: ['NJ', 'PA', 'DE', 'MD', 'DC', 'VA', 'WV'],
  midwest: ['OH', 'IN', 'IL', 'MI', 'WI', 'MN', 'IA', 'MO', 'KY'],
  southeast: ['NC', 'SC', 'GA', 'AL', 'MS', 'TN', 'LA', 'AR'],
  florida: ['FL'],
  texas: ['TX'],
  plains: ['KS', 'OK', 'NE', 'SD', 'ND', 'CO'],
  west: ['CA', 'OR', 'WA', 'ID', 'NV', 'UT', 'AZ', 'NM', 'MT', 'WY'],
};

export const MAX_GZIP_KIB = 300;

/**
 * Margin added around each region's facilities (degrees, ≈ 10 km). A route that stops within the matcher's
 * tolerances of a charge point (up to 3 km) must still load that region, and the regions' union must keep covering
 * the area between neighbouring regions for the toll-free check.
 */
export const REGION_PAD_DEG = 0.1;
